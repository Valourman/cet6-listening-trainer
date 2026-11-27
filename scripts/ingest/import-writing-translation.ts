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

function main() {
  const { sourceDir, outPath } = parseArgs()
  const datasetFile = join(sourceDir, 'cet6_dataset.json')
  const readmeFile = join(sourceDir, 'README.md')
  const vocabFile = join(sourceDir, 'cet6_vocabulary', 'writing_translation_vocab.md')

  if (!existsSync(datasetFile)) {
    throw new Error(`找不到源数据文件：${datasetFile}`)
  }

  const rawDataset = JSON.parse(readFileSync(datasetFile, 'utf-8')) as Record<string, RawEntry>
  const readmeText = existsSync(readmeFile) ? readFileSync(readmeFile, 'utf-8') : ''
  const vocabText = existsSync(vocabFile) ? readFileSync(vocabFile, 'utf-8') : ''

  const matrixMap = parseReadmeMatrix(readmeText)
  const strategyGuide = parseStrategyGuide(readmeText)
  const vocabGuide = parseVocabGuide(vocabText)

  const sets = Object.entries(rawDataset)
    .map(([key, entry]) => {
      const parts = key.split('-')
      const year = Number(parts[0])
      const month = Number(parts[1])
      const setNo = Number(parts[2])
      const meta = matrixMap.get(key)
      const sessionLabel =
        meta?.sessionText ?? (month === 3 ? '3月延考' : `${month}月`)

      const w = entry.writing ?? {}
      const directions = (w.directions ?? '').trim()
      const rawPguides = Array.isArray(w.pguides) ? w.pguides : []
      const paragraphGuides = rawPguides.length > 1 ? rawPguides.slice(1) : rawPguides

      const t = entry.translation ?? {}
      const parsedTrans = parseTranslationSource(t.source_cn ?? '')
      const rawUnits = Array.isArray(t.units) ? t.units : []

      return {
        id: key,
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
    .sort((a, b) => {
      if (b.year !== a.year) return b.year - a.year
      if (b.month !== a.month) return b.month - a.month
      return a.setNo - b.setNo
    })

  const output = {
    version: '1.0.0',
    generatedAt: new Date().toISOString(),
    totalSets: sets.length,
    sets,
    strategyGuide,
    vocabGuide
  }

  mkdirSync(dirname(outPath), { recursive: true })
  writeFileSync(outPath, JSON.stringify(output, null, 2), 'utf-8')

  console.log(
    `[ingest:wt] 成功导出 ${sets.length} 套写作与翻译真题至 ${outPath}（词库替换：动词 ${vocabGuide.writingReplacements.verbs.length} / 形容词 ${vocabGuide.writingReplacements.adjectives.length} / 名词 ${vocabGuide.writingReplacements.nouns.length}；主题词库 ${vocabGuide.translationThemes.length} 类）`
  )
}

main()
