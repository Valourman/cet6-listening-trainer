#!/usr/bin/env tsx
/**
 * 将 D:\MCLDownload\cet6_writing_translation_guide（或通过 --source 指定路径）
 * 清洗并结构化导出为 resources/cet6-writing-translation.json，供主进程与打包分发使用。
 *
 * 用法：
 *   npm run ingest:wt
 *   npx tsx scripts/ingest/import-writing-translation.ts --source D:\MCLDownload\cet6_writing_translation_guide
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

interface RawEntry {
  writing?: {
    status?: string
    directions?: string
    essay?: string
    essay_cn?: string
    breakdowns?: string[]
    pguides?: string[]
  }
  translation?: {
    status?: string
    topic?: string
    source_cn?: string
    trans_en?: string
    units?: string[]
  }
}

interface MatrixMeta {
  writingTopicSummary: string
  translationCategory: string
  translationTopicSummary: string
  sessionText: string
}

function parseArgs(): { sourceDir: string; outPath: string } {
  const args = process.argv.slice(2)
  let sourceDir = 'D:\\MCLDownload\\cet6_writing_translation_guide'
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--source' && args[i + 1]) {
      sourceDir = args[i + 1]!
      i++
    }
  }
  const projectRoot = resolve(__dirname, '../..')
  const outPath = join(projectRoot, 'resources', 'cet6-writing-translation.json')
  return { sourceDir, outPath }
}

function stripMarkTags(text: string): string {
  return text.replace(/<\/?mark>/gi, '').replace(/\s+([,.;:!?])/g, '$1').trim()
}

function extractOpeningSentence(directions: string): string {
  // 常见格式：begins with the sentence " ... " 或 “ ... ”
  const quoted =
    directions.match(/sentence\s*["“]([^"”]+)["”]/i) ??
    directions.match(/["“]([^"”]{20,})["”]/)
  if (!quoted?.[1]) return ''
  return quoted[1].replace(/\s+/g, ' ').trim()
}

function parseReadmeMatrix(readmeText: string): Map<string, MatrixMeta> {
  const map = new Map<string, MatrixMeta>()
  const lines = readmeText.split(/\r?\n/)
  for (const line of lines) {
    if (!line.startsWith('|')) continue
    const cols = line
      .split('|')
      .map((c) => c.trim())
      .filter((_, idx, arr) => idx > 0 && idx < arr.length - 1)
    if (cols.length < 5) continue
    const yearStr = cols[0]!
    if (!/^\d{4}$/.test(yearStr)) continue
    const sessionStr = cols[1]!
    const setStr = cols[2]!
    const writingSummary = cols[3]!
    const translationFull = cols[4]!

    const monthMatch = sessionStr.match(/(\d{1,2})月/)
    const setMatch = setStr.match(/(\d+)/)
    if (!monthMatch || !setMatch) continue

    const month = monthMatch[1]!.padStart(2, '0')
    const setNo = setMatch[1]!
    const key = `${yearStr}-${month}-${setNo}`

    const colonIdx = translationFull.search(/[：:]/)
    const translationCategory =
      colonIdx > 0 ? translationFull.slice(0, colonIdx).trim() : '综合专题'
    const translationTopicSummary =
      colonIdx > 0 ? translationFull.slice(colonIdx + 1).trim() : translationFull.trim()

    map.set(key, {
      writingTopicSummary: writingSummary,
      translationCategory,
      translationTopicSummary,
      sessionText: sessionStr
    })
  }
  return map
}

function parseStrategyGuide(readmeText: string) {
  const writingRules: string[] = []
  const translationSteps: string[] = []

  const wSection = readmeText.match(/##\s*💡[\s\S]*?(?=---)/)?.[0] ?? ''
  for (const line of wSection.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (/^\d+\.\s+/.test(trimmed) || /^-\s+\*\*/.test(trimmed)) {
      writingRules.push(trimmed.replace(/^\d+\.\s+|-\s+/, '').replace(/\*\*/g, ''))
    }
  }

  const tSection = readmeText.match(/##\s*🏮[\s\S]*?(?=---)/)?.[0] ?? ''
  for (const line of tSection.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (/^\d+\.\s+/.test(trimmed) || /^-\s+/.test(trimmed)) {
      translationSteps.push(trimmed.replace(/^\d+\.\s+|-\s+/, '').replace(/\*\*/g, ''))
    }
  }

  return { writingRules, translationSteps }
}

function parseTranslationSource(rawSource: string): {
  sourceCn: string
  cohesion: string
  overview: {
    mainIdea: string
    tense: string
    glossary: string
  }
} {
  const refIdx = rawSource.indexOf('参考译文')
  const sourceCn = (refIdx > 0 ? rawSource.slice(0, refIdx) : rawSource).trim()

  let cohesion = ''
  let overviewBlock = ''
  if (refIdx >= 0) {
    const afterRef = rawSource.slice(refIdx + '参考译文'.length)
    const zjIdx = afterRef.indexOf('逐句解析')
    if (zjIdx >= 0) {
      cohesion = afterRef.slice(0, zjIdx).replace(/^【衔接】/, '').trim()
      const afterZj = afterRef.slice(zjIdx + '逐句解析'.length)
      const firstUnitIdx = afterZj.search(/\n?1\.\s+/)
      overviewBlock = (firstUnitIdx >= 0 ? afterZj.slice(0, firstUnitIdx) : afterZj).trim()
    }
  }

  const extractTag = (block: string, tag: string, nextTags: string[]): string => {
    const marker = `【${tag}】`
    const start = block.indexOf(marker)
    if (start < 0) return ''
    const rest = block.slice(start + marker.length)
    let end = rest.length
    for (const nt of nextTags) {
      const idx = rest.indexOf(`【${nt}】`)
      if (idx >= 0 && idx < end) end = idx
    }
    return rest.slice(0, end).trim()
  }

  return {
    sourceCn,
    cohesion,
    overview: {
      mainIdea: extractTag(overviewBlock, '主旨', ['时态', '译法']),
      tense: extractTag(overviewBlock, '时态', ['译法', '主旨']),
      glossary: extractTag(overviewBlock, '译法', [])
    }
  }
}

function parseTranslationUnit(rawUnit: string, fallbackSeq: number) {
  const trimmed = rawUnit.trim()
  const seqMatch = trimmed.match(/^(\d+)\.\s*([^\n]+)/)
  const seq = seqMatch ? Number(seqMatch[1]) : fallbackSeq
  const sentenceCn = seqMatch ? seqMatch[2]!.trim() : trimmed.split('\n')[0]!.trim()

  const extractSection = (label: string, stopLabels: string[]): string => {
    const marker = `【${label}】`
    const idx = trimmed.indexOf(marker)
    if (idx < 0) return ''
    const rest = trimmed.slice(idx + marker.length)
    let end = rest.length
    for (const sl of stopLabels) {
      const sIdx = rest.indexOf(`【${sl}】`)
      if (sIdx >= 0 && sIdx < end) end = sIdx
    }
    return rest.slice(0, end).trim()
  }

  return {
    seq,
    sentenceCn,
    skeleton: extractSection('主干', ['降级', '语法', '译文']),
    subordination: extractSection('降级', ['语法', '译文']),
    grammar: extractSection('语法', ['译文']),
    translationEn: stripMarkTags(extractSection('译文', []))
  }
}

function cleanCell(cell: string): string {
  return cell.replace(/\*\*/g, '').replace(/`/g, '').trim()
}

function parseMarkdownTable(sectionText: string): string[][] {
  const rows: string[][] = []
  for (const line of sectionText.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed.startsWith('|')) continue
    if (/^\|\s*:?-+:?\s*\|/.test(trimmed)) continue
    const cols = trimmed
      .split('|')
      .slice(1, -1)
      .map((c) => cleanCell(c))
    if (cols.length > 0 && !cols[0]!.includes('平庸基础词') && !cols[0]!.includes('中文词条')) {
      rows.push(cols)
    }
  }
  return rows
}

function parseVocabGuide(vocabMd: string) {
  const getBetween = (startHeader: string, endHeader?: string): string => {
    const sIdx = vocabMd.indexOf(startHeader)
    if (sIdx < 0) return ''
    const rest = vocabMd.slice(sIdx + startHeader.length)
    if (!endHeader) return rest
    const eIdx = rest.indexOf(endHeader)
    return eIdx >= 0 ? rest.slice(0, eIdx) : rest
  }

  const sec1 = getBetween('## 一、写作高分替换词矩阵', '## 二、六级写作高频逻辑连接与承上启下句架')
  const verbBlock = sec1.slice(
    sec1.indexOf('### 1. 动词替换'),
    sec1.indexOf('### 2. 形容词替换')
  )
  const adjBlock = sec1.slice(
    sec1.indexOf('### 2. 形容词替换'),
    sec1.indexOf('### 3. 名词替换')
  )
  const nounBlock = sec1.slice(sec1.indexOf('### 3. 名词替换'))

  const toReplacements = (block: string) =>
    parseMarkdownTable(block).map((cols) => ({
      basic: cols[0] ?? '',
      advanced: cols[1] ?? '',
      collocation: cols[2] ?? '',
      meaning: cols[3] ?? ''
    }))

  const sec2 = getBetween(
    '## 二、六级写作高频逻辑连接与承上启下句架',
    '## 三、翻译真题核心主题词库'
  )

  const connectorGroups: { group: string; items: { en: string; zh: string }[] }[] = []
  const groupHeaders = [
    { key: '### 1. 递进与补充', label: '递进与补充', next: '### 2. 转折与让步' },
    { key: '### 2. 转折与让步', label: '转折与让步', next: '### 3. 因果与推导' },
    { key: '### 3. 因果与推导', label: '因果与推导', next: '### 4. 黄金结构框架模板' }
  ]

  for (const gh of groupHeaders) {
    const start = sec2.indexOf(gh.key)
    const end = sec2.indexOf(gh.next)
    if (start < 0) continue
    const slice = sec2.slice(start + gh.key.length, end >= 0 ? end : undefined)
    const items: { en: string; zh: string }[] = []
    for (const line of slice.split(/\r?\n/)) {
      const m = line.trim().match(/^-\s*`([^`]+)`（([^）]+)）/)
      if (m) {
        items.push({ en: m[1]!.trim(), zh: m[2]!.trim() })
      }
    }
    connectorGroups.push({ group: gh.label, items })
  }

  const tplStart = sec2.indexOf('### 4. 黄金结构框架模板')
  const tplBlock = tplStart >= 0 ? sec2.slice(tplStart) : ''
  const templates: { title: string; en: string; zh: string }[] = []
  for (const line of tplBlock.split(/\r?\n/)) {
    const m = line.trim().match(/^-\s*\*\*([^*]+)\*\*：`([^`]+)`（([^）]+)）/)
    if (m) {
      templates.push({
        title: m[1]!.trim(),
        en: m[2]!.trim(),
        zh: m[3]!.trim()
      })
    }
  }

  const themeHeaders = [
    { marker: '## 三、翻译真题核心主题词库 · 中国传统文化与非遗', theme: '中国传统文化与非遗' },
    { marker: '## 四、翻译真题核心主题词库 · 现代科技前沿与大国工程', theme: '现代科技前沿与大国工程' },
    { marker: '## 五、翻译真题核心主题词库 · 生态环保与人居发展', theme: '生态环保与人居发展' },
    { marker: '## 六、翻译真题核心主题词库 · 社会民生与老龄化发展', theme: '社会民生与老龄化发展' }
  ]

  const translationThemes = themeHeaders.map((th, idx) => {
    const nextMarker = themeHeaders[idx + 1]?.marker
    const block = getBetween(th.marker, nextMarker)
    const items = parseMarkdownTable(block).map((cols) => ({
      zh: cols[0] ?? '',
      en: cols[1] ?? '',
      extension: cols[2] ?? ''
    }))
    return { theme: th.theme, items }
  })

  return {
    writingReplacements: {
      verbs: toReplacements(verbBlock),
      adjectives: toReplacements(adjBlock),
      nouns: toReplacements(nounBlock)
    },
    connectors: connectorGroups,
    templates,
    translationThemes
  }
}

const CET4_PRACTICAL_TEMPLATES = [
  {
    title: '通知/告示（Notice / Announcement）标准框架',
    level: 'CET4',
    genre: '通知告示',
    en: 'Notice\nJune 15, 2026\nTo enrich students\' campus life and promote ..., our Students\' Union will organize ... at [Location] from [Time] to [Time] on [Date]. All students who are interested in ... are warmly welcome to participate. Those who intend to attend are requested to sign up at ... before [Deadline]. Come and join us for an unforgettable experience!\nThe Students\' Union',
    zh: '四级高频应用文「通知/告示」完整结构：居中标题 + 日期 + 目的/时间/地点 + 报名要求 + 呼吁 + 落款'
  },
  {
    title: '邀请信（Invitation Letter）黄金模板',
    level: 'CET4',
    genre: '书信应用',
    en: 'Dear [Name],\nI am writing to cordially invite you to attend ... scheduled to take place at [Location] on [Date]. The event will feature ..., which will surely offer a great opportunity for us to ... I would be more than delighted if you could accept my invitation. Please let me know your decision at your earliest convenience.\nYours sincerely,\nLi Ming',
    zh: '四级高频书信「邀请信」：直陈邀请目的 + 活动时间地点与亮点 + 礼貌期待回复'
  },
  {
    title: '建议信（Suggestion Letter）三段架',
    level: 'CET4',
    genre: '书信应用',
    en: 'Dear [Title/Name],\nI am writing to offer some constructive suggestions on how to improve ... First of all, it would be advisable to ... In addition, we might as well ..., which can help ... I sincerely hope these suggestions will be of some help to you.\nYours sincerely,\nLi Ming',
    zh: '四级高频书信「建议信」：礼貌说明写信意图 + First of all / In addition 分条建议 + 表达期许'
  },
  {
    title: '道歉信（Apology Letter）诚恳架',
    level: 'CET4',
    genre: '书信应用',
    en: 'Dear [Name],\nI am writing to express my sincere apology for failing to ... due to an unexpected ... I truly understand how much inconvenience this may have caused you. To make up for it, I would like to ... Once again, please accept my heartfelt apologies.\nYours sincerely,\nLi Ming',
    zh: '四级书信「道歉信」：直接致歉 + 简述客观原因（不推卸）+ 提出补救方案 + 再次致歉'
  },
  {
    title: '投诉/求助信（Complaint / Request Letter）',
    level: 'CET4',
    genre: '书信应用',
    en: 'Dear Sir or Madam,\nI am writing to bring to your attention a problem I recently encountered regarding ... To be specific, ... Therefore, I would appreciate it if you could look into this matter and arrange for ... Thank you for your prompt attention and assistance.\nYours faithfully,\nLi Ming',
    zh: '四级书信「投诉/求助信」：客气引出问题 + 具体说明细节 + 提出合理诉求（不失礼貌）'
  },
  {
    title: '申请信（Application Letter）',
    level: 'CET4',
    genre: '书信应用',
    en: 'Dear Sir or Madam,\nLearning from your advertisement that you are recruiting a volunteer/assistant for ..., I am writing to apply for this position. I believe I am well qualified for it because ... I would be grateful if you could grant me an interview.\nYours sincerely,\nLi Ming',
    zh: '四级书信「申请信」：信息来源 + 申请岗位 + 核心优势（语言/经验）+ 期待面试'
  },
  {
    title: '倡议书（Initiative Proposal）',
    level: 'CET4',
    genre: '倡议书',
    en: 'Dear fellow students,\nWith ..., it is high time that we took immediate action to ... To begin with, we are supposed to ... Moreover, we can encourage those around us to ... Let\'s join hands and make a joint effort to build a better ...!',
    zh: '四级高频「倡议书」：点明倡议背景 + It is high time that 呼吁行动 + 两条具体践行举措 + 号召共勉'
  },
  {
    title: '图表描述（Chart / Graph）四级数据破题架',
    level: 'CET4',
    genre: '图表作文',
    en: 'As is clearly illustrated in the bar/line chart, dramatic changes have taken place in ... over the past few years. Specifically, the percentage of ... rose sharply from ... to ..., whereas ... witnessed a noticeable decline. Several reasons can explain this phenomenon.',
    zh: '四级图表作文首段：客观转述上升/下降核心数据趋势 + 引出原因分析'
  },
  {
    title: '校园活动报道（Campus Report）',
    level: 'CET4',
    genre: '报道新闻',
    en: 'Last weekend witnessed a meaningful activity themed "..." organized by our university. Aimed at ..., the event attracted hundreds of participants and included ... Not only did it broaden our horizons, but it also strengthened our sense of ...',
    zh: '四级校园新闻/活动报道：时间地点事件 + 活动目的与亮点 + Not only 倒装句总结收获'
  }
]

const CET4_EXTRA_REPLACEMENTS = {
  verbs: [
    {
      basic: 'want to / hope to',
      advanced: 'be eager to / look forward to / strive to',
      collocation: 'strive to build a harmonious campus',
      meaning: '渴望，力求（四级书信/议论提分）',
      level: 'CET4'
    },
    {
      basic: 'help',
      advanced: 'assist / facilitate / contribute to',
      collocation: 'contribute to personal growth',
      meaning: '协助，促进，有助于（四级高频）',
      level: 'CET4'
    },
    {
      basic: 'solve',
      advanced: 'tackle / address / cope with',
      collocation: 'cope with daily pressure effectively',
      meaning: '应对，解决（四级议论常用）',
      level: 'CET4'
    }
  ],
  adjectives: [
    {
      basic: 'happy / glad',
      advanced: 'delighted / thrilled / grateful',
      collocation: 'be more than delighted to accept your invitation',
      meaning: '欣喜的，感激的（四级书信高频）',
      level: 'CET4'
    },
    {
      basic: 'helpful / useful',
      advanced: 'beneficial / rewarding / practical',
      collocation: 'a rewarding campus experience',
      meaning: '有益的，有收获的（四级作文常考）',
      level: 'CET4'
    }
  ],
  nouns: [
    {
      basic: 'chance',
      advanced: 'opportunity / platform / occasion',
      collocation: 'provide a valuable platform for communication',
      meaning: '机会，平台（四级应用文高频）',
      level: 'CET4'
    },
    {
      basic: 'way / method',
      advanced: 'approach / measure / strategy',
      collocation: 'take practical measures to reduce waste',
      meaning: '措施，方法，途径（四级对策段必背）',
      level: 'CET4'
    }
  ]
}

function main() {
  const { sourceDir, outPath } = parseArgs()
  const datasetFile = join(sourceDir, 'cet6_dataset.json')
  const readmeFile = join(sourceDir, 'README.md')
  const vocabFile = join(sourceDir, 'cet6_vocabulary', 'writing_translation_vocab.md')

  if (!existsSync(datasetFile)) {
    throw new Error(`找不到源数据文件：${datasetFile}`)
  }

  const existing = existsSync(outPath)
    ? (JSON.parse(readFileSync(outPath, 'utf-8')) as {
        sets?: Array<{ id: string; level?: string; year: number; month: number; setNo: number }>
        strategyGuide?: Record<string, unknown>
        vocabGuide?: {
          writingReplacements?: Record<
            string,
            Array<{
              basic: string
              advanced: string
              collocation: string
              meaning: string
              level?: string
            }>
          >
          connectors?: Array<{ group: string; level?: string; items: { en: string; zh: string }[] }>
          templates?: Array<{
            title: string
            en: string
            zh: string
            level?: string
            genre?: string
          }>
          translationThemes?: Array<{
            theme: string
            level?: string
            items: { zh: string; en: string; extension: string }[]
          }>
        }
      })
    : null

  const rawDataset = JSON.parse(readFileSync(datasetFile, 'utf-8')) as Record<string, RawEntry>
  const readmeText = existsSync(readmeFile) ? readFileSync(readmeFile, 'utf-8') : ''
  const vocabText = existsSync(vocabFile) ? readFileSync(vocabFile, 'utf-8') : ''

  const matrixMap = parseReadmeMatrix(readmeText)
  const parsedStrategyGuide = parseStrategyGuide(readmeText)
  const parsedVocabGuide = parseVocabGuide(vocabText)

  const cet6Sets = Object.entries(rawDataset).map(([key, entry]) => {
    const parts = key.split('-')
    const year = Number(parts[0])
    const month = Number(parts[1])
    const setNo = Number(parts[2])
    const meta = matrixMap.get(key)
    const sessionLabel = meta?.sessionText ?? (month === 3 ? '3月延考' : `${month}月`)

    const w = entry.writing ?? {}
    const directions = (w.directions ?? '').trim()
    const rawPguides = Array.isArray(w.pguides) ? w.pguides : []
    const paragraphGuides = rawPguides.length > 1 ? rawPguides.slice(1) : rawPguides

    const t = entry.translation ?? {}
    const parsedTrans = parseTranslationSource(t.source_cn ?? '')
    const rawUnits = Array.isArray(t.units) ? t.units : []

    return {
      id: key,
      level: 'CET6',
      year,
      month,
      setNo,
      sessionLabel,
      title: `${year}年${sessionLabel} CET-6 第${setNo}套`,
      writing: {
        topicSummary: meta?.writingTopicSummary ?? '',
        directions,
        openingSentence: extractOpeningSentence(directions),
        essay: stripMarkTags(w.essay ?? ''),
        essayCn: (w.essay_cn ?? '').trim(),
        breakdowns: Array.isArray(w.breakdowns) ? w.breakdowns : [],
        paragraphGuides
      },
      translation: {
        category: meta?.translationCategory ?? '综合专题',
        topicSummary: meta?.translationTopicSummary ?? '',
        topic: (t.topic ?? '').trim(),
        sourceCn: parsedTrans.sourceCn,
        transEn: stripMarkTags(t.trans_en ?? ''),
        cohesion: parsedTrans.cohesion,
        overview: parsedTrans.overview,
        units: rawUnits.map((u, idx) => parseTranslationUnit(u, idx + 1))
      }
    }
  })

  // 无损合并既有 CET-6 与 CET-4 套卷，避免重跑脚本冲掉已补全的历史套卷
  const setMap = new Map<string, { id: string; level?: string; year: number; month: number; setNo: number }>()
  for (const s of existing?.sets ?? []) {
    setMap.set(s.id, s)
  }
  for (const s of cet6Sets) {
    setMap.set(s.id, s)
  }

  const sets = Array.from(setMap.values()).sort((a, b) => {
    if (b.year !== a.year) return b.year - a.year
    if (b.month !== a.month) return b.month - a.month
    if (a.setNo !== b.setNo) return a.setNo - b.setNo
    return (a.level ?? 'CET6').localeCompare(b.level ?? 'CET6')
  })
  const finalCet4Count = sets.filter((s) => s.level === 'CET4' || s.id.startsWith('cet4-')).length
  const finalCet6Count = sets.length - finalCet4Count

  const strategyGuide = {
    writingRules:
      (existing?.strategyGuide?.writingRules as string[] | undefined)?.length
        ? existing!.strategyGuide!.writingRules
        : parsedStrategyGuide.writingRules,
    translationSteps:
      (existing?.strategyGuide?.translationSteps as string[] | undefined)?.length
        ? existing!.strategyGuide!.translationSteps
        : parsedStrategyGuide.translationSteps,
    cet4WritingRules: existing?.strategyGuide?.cet4WritingRules ?? [],
    cet4TranslationSteps: existing?.strategyGuide?.cet4TranslationSteps ?? []
  }

  // 合并基础词库 + CET-4 专属实用模板与高频替换词
  const baseVocabGuide = existing?.vocabGuide ?? parsedVocabGuide
  const mergeUniqueBy = <T>(base: T[], extra: T[], keyFn: (x: T) => string): T[] => {
    const map = new Map<string, T>()
    for (const item of base) map.set(keyFn(item), item)
    for (const item of extra) {
      if (!map.has(keyFn(item))) map.set(keyFn(item), item)
    }
    return Array.from(map.values())
  }

  const taggedTemplates = mergeUniqueBy(
    (baseVocabGuide.templates ?? parsedVocabGuide.templates).map(
      (t: { title: string; en: string; zh: string; level?: string; genre?: string }) => ({
        ...t,
        level: t.level ?? (t.title.includes('书信') ? 'all' : 'CET6')
      })
    ),
    CET4_PRACTICAL_TEMPLATES,
    (t) => t.title
  )

  type ReplacementRow = {
    basic: string
    advanced: string
    collocation: string
    meaning: string
    level?: string
  }

  const vocabGuide = {
    writingReplacements: {
      verbs: mergeUniqueBy(
        (
          (baseVocabGuide.writingReplacements?.verbs as ReplacementRow[] | undefined) ??
          parsedVocabGuide.writingReplacements.verbs
        ).map((x: ReplacementRow) => ({ ...x, level: x.level ?? 'CET6' })),
        CET4_EXTRA_REPLACEMENTS.verbs,
        (x) => x.basic
      ),
      adjectives: mergeUniqueBy(
        (
          (baseVocabGuide.writingReplacements?.adjectives as ReplacementRow[] | undefined) ??
          parsedVocabGuide.writingReplacements.adjectives
        ).map((x: ReplacementRow) => ({ ...x, level: x.level ?? 'CET6' })),
        CET4_EXTRA_REPLACEMENTS.adjectives,
        (x) => x.basic
      ),
      nouns: mergeUniqueBy(
        (
          (baseVocabGuide.writingReplacements?.nouns as ReplacementRow[] | undefined) ??
          parsedVocabGuide.writingReplacements.nouns
        ).map((x: ReplacementRow) => ({ ...x, level: x.level ?? 'CET6' })),
        CET4_EXTRA_REPLACEMENTS.nouns,
        (x) => x.basic
      )
    },
    connectors: (baseVocabGuide.connectors ?? parsedVocabGuide.connectors).map(
      (c: { group: string; level?: string; items: { en: string; zh: string }[] }) => ({
        ...c,
        level: c.level ?? 'all'
      })
    ),
    templates: taggedTemplates,
    translationThemes: (baseVocabGuide.translationThemes ?? parsedVocabGuide.translationThemes).map(
      (th: {
        theme: string
        level?: string
        items: { zh: string; en: string; extension: string }[]
      }) => ({
        ...th,
        level: th.level ?? 'all'
      })
    )
  }

  const output = {
    version: '1.1.0',
    generatedAt: new Date().toISOString(),
    totalSets: sets.length,
    sets,
    strategyGuide,
    vocabGuide
  }

  mkdirSync(dirname(outPath), { recursive: true })
  writeFileSync(outPath, JSON.stringify(output, null, 2), 'utf-8')

  console.log(
    `[ingest:wt] 成功导出 ${sets.length} 套写作与翻译真题（CET-6 ${finalCet6Count} 套 + CET-4 ${finalCet4Count} 套）至 ${outPath}（模板 ${vocabGuide.templates.length} 条；词库替换：动词 ${vocabGuide.writingReplacements.verbs.length} / 形容词 ${vocabGuide.writingReplacements.adjectives.length} / 名词 ${vocabGuide.writingReplacements.nouns.length}；主题词库 ${vocabGuide.translationThemes.length} 类）`
  )
}

main()
