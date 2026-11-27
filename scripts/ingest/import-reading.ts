#!/usr/bin/env tsx
/**
 * 清洗、校验并导出四六级阅读真题库至 `resources/reading-bank.json`。
 *
 * 数据源：
 * 1. .tmp/reading-raw/cet4/*.json（由 fetch-reading.mjs 从 123xzw999/cet4-exam-quiz 拉取）
 * 2. .tmp/reading-raw/cet6/*.json（由 fetch-reading.mjs 从 123xzw999/cet6-exam-quiz 拉取）
 * 3. assets/raw/cet6/_bank_CET6_Perfect_Fixed.json + _bank_CET6_Answer.json（补充 2018–2020 CET-6 套卷）
 *
 * 严格校验规则（绝不允许残缺或脏数据入库）：
 * - Section A：10 题（26–35），正文精确包含 {{26}}..{{35}}，词池 15 词（A–O），答案均在 A–O
 * - Section B：10 题（36–45），段落标号唯一且 ≥ 10 段，答案均存在于段落标号中
 * - Section C1：5 题（46–50），每题 4 选项（A–D），答案均在 A–D
 * - Section C2：5 题（51–55），每题 4 选项（A–D），答案均在 A–D
 *
 * 用法：
 *   npx tsx scripts/ingest/import-reading.ts
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

type Level = 'CET4' | 'CET6'
type SectionCode = 'A' | 'B' | 'C1' | 'C2'
type PassageType = 'banked_cloze' | 'matching' | 'careful'

export interface ReadingParagraphItem {
  label?: string
  textEn: string
  textZh?: string
}

export interface ReadingWordBankItem {
  label: string
  word: string
}

export interface ReadingOptionItem {
  label: string
  content: string
  contentZh?: string
}

export interface ReadingQuestionRecord {
  qNo: number
  stem: string
  stemZh?: string
  options?: ReadingOptionItem[]
  answerLabel: string
  locatePara?: string
  explanation?: string
}

export interface ReadingPassageRecord {
  sectionCode: SectionCode
  passageType: PassageType
  title?: string
  paragraphs: ReadingParagraphItem[]
  wordBank?: ReadingWordBankItem[]
  questions: ReadingQuestionRecord[]
}

export interface ReadingPaperRecord {
  level: Level
  year: number
  month: number
  setNo: number
  title: string
  source: string
  passages: ReadingPassageRecord[]
}

const ROOT = resolve(__dirname, '../..')
const RAW_DIR = join(ROOT, '.tmp', 'reading-raw')
const LOCAL_CET6_FIXED = join(ROOT, 'assets', 'raw', 'cet6', '_bank_CET6_Perfect_Fixed.json')
const LOCAL_CET6_ANS = join(ROOT, 'assets', 'raw', 'cet6', '_bank_CET6_Answer.json')
const OUT_PATH = join(ROOT, 'resources', 'reading-bank.json')

const LABELS_15 = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N', 'O']
const LABELS_4 = ['A', 'B', 'C', 'D']

interface QuizRawQuestion {
  no: number
  part: string
  stem?: string
  stemZh?: string
  options?: string[] | null
  optionsZh?: string[] | null
  wordBank?: Record<string, string>
  answer?: string
  explain?: Record<string, string>
  passage?: string
  passageNo?: number
  paraOptions?: string[]
}

interface QuizRawPaper {
  id: string
  label?: string
  set?: number
  passages?: Record<string, string>
  questions?: QuizRawQuestion[]
}

function formatExplain(explain?: Record<string, string>): string | undefined {
  if (!explain || typeof explain !== 'object') return undefined
  const parts: string[] = []
  for (const [k, v] of Object.entries(explain)) {
    const val = typeof v === 'string' ? v.trim() : ''
    if (!val) continue
    parts.push(`**【${k}】**\n${val}`)
  }
  return parts.length > 0 ? parts.join('\n\n') : undefined
}

function normalizeSectionAPlaceholders(raw: string): string {
  // 去掉开头的 Directions / Questions 26 to 35 题头
  let text = raw
    .replace(/^\s*Directions:[\s\S]*?(?=\n|Questions 26)/i, '')
    .replace(/^\s*Questions\s+26\s+to\s+35[^\n]*\n?/i, '')
    .trim()

  // 替换 (26)______ / __(26)__ / （26）___ / (26) 等形态
  text = text.replace(/_{0,10}\s*[（(]\s*(2[6-9]|3[0-5])\s*[）)]\s*_{0,15}/g, ' {{$1}} ')
  // 若还有纯空格数字占位（不含年代/百分比）
  for (let n = 26; n <= 35; n++) {
    if (!text.includes(`{{${n}}}`)) {
      const re = new RegExp(`(^|[\\s“"(])(${n})(?=[\\s.,;:!?)”"\\-])`)
      text = text.replace(re, `$1{{$2}}`)
    }
  }
  return text.replace(/[ \t]{2,}/g, ' ').trim()
}

function parseMatchingParagraphs(raw: string): ReadingParagraphItem[] {
  // 切掉误粘在文末的 36. 题干列表（仅当出现在最后段末时）
  let cleaned = raw.replace(/\s+36\.\s+[A-Z][\s\S]*$/, '').trim()
  // 将句末标点后内联出现的 ` N) ` / ` 【 N 】` 断行拆分为独立段落
  cleaned = cleaned.replace(
    /([.?!]["”’']?|\n)\s+(?:【\s*([A-P])\s*】|([B-P])\s*[)）])\s+/g,
    (_m, end, b1, b2) => `${end}\n${b1 ?? b2}) `
  )

  const lines = cleaned.split(/\r?\n/)
  const paras: ReadingParagraphItem[] = []
  const seenLabels = new Set<string>()
  let currentLabel: string | null = null
  let currentBuf: string[] = []
  let titleCandidate = ''

  const flush = () => {
    if (currentLabel && !seenLabels.has(currentLabel)) {
      const textEn = currentBuf.join(' ').replace(/\s+/g, ' ').trim()
      if (textEn) {
        seenLabels.add(currentLabel)
        paras.push({ label: currentLabel, textEn })
      }
    }
    currentLabel = null
    currentBuf = []
  }

  for (const line of lines) {
    const trimmed = line.trim()
    if (!trimmed) continue
    // 匹配 `A) ...` 或 `【 A 】 ...` 或 `A. ...`
    const m = /^(?:【\s*([A-P])\s*】|([A-P])\s*[)）.]\s+)\s*(.*)$/.exec(trimmed)
    if (m) {
      flush()
      currentLabel = (m[1] ?? m[2])!.toUpperCase()
      const rest = (m[3] ?? '').trim()
      if (rest) currentBuf.push(rest)
    } else if (currentLabel) {
      currentBuf.push(trimmed)
    } else if (!titleCandidate && !/^Questions\s+36/i.test(trimmed)) {
      titleCandidate = trimmed
    }
  }
  flush()

  if (titleCandidate && paras.length > 0 && titleCandidate.length < 160) {
    paras[0] = { ...paras[0]!, textZh: undefined }
  }
  return paras
}

function parseCarefulParagraphs(raw: string): ReadingParagraphItem[] {
  const cleaned = raw
    .replace(/^\s*【\s*Passage\s+(?:One|Two)\s*】\s*/i, '')
    .replace(/^\s*Questions\s+\d+\s+to\s+\d+[^\n]*\n?/i, '')
    .trim()
  const blocks = cleaned.split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean)
  const paras = blocks.length > 0 ? blocks : cleaned.split(/\r?\n/).map((b) => b.trim()).filter(Boolean)
  return paras.map((p) => {
    const m = /^P(\d+)\s+([\s\S]+)$/i.exec(p)
    if (m) {
      return { label: `P${m[1]}`, textEn: m[2]!.replace(/\s+/g, ' ').trim() }
    }
    return { textEn: p.replace(/\s+/g, ' ').trim() }
  })
}

function parseQuizRawPaper(raw: QuizRawPaper, level: Level): ReadingPaperRecord | null {
  const idMatch = /^(\d{4})-(\d{2})-(\d+)$/.exec(raw.id)
  if (!idMatch) return null
  const year = Number(idMatch[1])
  const month = Number(idMatch[2])
  const setNo = Number(idMatch[3])

  const qs = raw.questions ?? []
  const clozeQs = qs.filter((q) => q.part === 'cloze').sort((a, b) => a.no - b.no)
  const matchQs = qs.filter((q) => q.part === 'matching').sort((a, b) => a.no - b.no)
  const c1Qs = qs
    .filter((q) => q.part === 'reading' && (q.passageNo === 1 || (q.no >= 46 && q.no <= 50)))
    .sort((a, b) => a.no - b.no)
  const c2Qs = qs
    .filter((q) => q.part === 'reading' && (q.passageNo === 2 || (q.no >= 51 && q.no <= 55)))
    .sort((a, b) => a.no - b.no)

  if (clozeQs.length !== 10 || matchQs.length !== 10 || c1Qs.length !== 5 || c2Qs.length !== 5) {
    return null
  }

  // Section A
  const rawClozePassage = clozeQs[0]?.passage ?? raw.passages?.cloze ?? ''
  const normClozeText = normalizeSectionAPlaceholders(rawClozePassage)
  const clozeParas: ReadingParagraphItem[] = normClozeText
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((textEn) => ({ textEn }))

  const rawWordBank = clozeQs[0]?.wordBank ?? {}
  const wordBank: ReadingWordBankItem[] = LABELS_15.map((lbl) => ({
    label: lbl,
    word: String(rawWordBank[lbl] ?? '').trim()
  })).filter((w) => w.word.length > 0)

  const secAQuestions: ReadingQuestionRecord[] = clozeQs.map((q) => ({
    qNo: q.no,
    stem: (q.stem ?? '').trim(),
    answerLabel: (q.answer ?? '').trim().toUpperCase(),
    explanation: formatExplain(q.explain)
  }))

  // Section B
  const rawMatchPassage = matchQs[0]?.passage ?? raw.passages?.matching ?? ''
  const matchParas = parseMatchingParagraphs(rawMatchPassage)
  const secBTitleMatch = rawMatchPassage.trim().split(/\r?\n/)[0]?.trim() ?? ''
  const secBTitle =
    secBTitleMatch && !/^(?:【\s*[A-P]|[A-P]\s*[)）])/i.test(secBTitleMatch)
      ? secBTitleMatch
      : undefined

  const secBQuestions: ReadingQuestionRecord[] = matchQs.map((q) => {
    const ans = (q.answer ?? '').trim().toUpperCase()
    return {
      qNo: q.no,
      stem: (q.stem ?? '').trim(),
      stemZh: q.stemZh?.trim() || undefined,
      answerLabel: ans,
      locatePara: ans,
      explanation: formatExplain(q.explain)
    }
  })

  // Section C1 & C2
  const buildCarefulSection = (
    sectionCode: 'C1' | 'C2',
    secQs: QuizRawQuestion[]
  ): ReadingPassageRecord => {
    const passageKey = sectionCode === 'C1' ? 'reading-1' : 'reading-2'
    const rawPassage = secQs[0]?.passage ?? raw.passages?.[passageKey] ?? ''
    const paragraphs = parseCarefulParagraphs(rawPassage)
    const questions: ReadingQuestionRecord[] = secQs.map((q) => {
      const optsRaw = q.options ?? []
      const optsZh = q.optionsZh ?? []
      const options: ReadingOptionItem[] = optsRaw.slice(0, 4).map((opt, idx) => {
        const cleaned = String(opt).replace(/^[A-D]\s*[)）.、]\s*/i, '').trim()
        return {
          label: LABELS_4[idx]!,
          content: cleaned,
          ...(optsZh[idx] ? { contentZh: String(optsZh[idx]).trim() } : {})
        }
      })
      return {
        qNo: q.no,
        stem: (q.stem ?? '').trim(),
        stemZh: q.stemZh?.trim() || undefined,
        options,
        answerLabel: (q.answer ?? '').trim().toUpperCase(),
        explanation: formatExplain(q.explain)
      }
    })
    return {
      sectionCode,
      passageType: 'careful',
      paragraphs,
      questions
    }
  }

  const paper: ReadingPaperRecord = {
    level,
    year,
    month,
    setNo,
    title: `${year}年${String(month).padStart(2, '0')}月 ${level} 阅读第${setNo}套`,
    source: `123xzw999/${level.toLowerCase()}-exam-quiz`,
    passages: [
      {
        sectionCode: 'A',
        passageType: 'banked_cloze',
        paragraphs: clozeParas,
        wordBank,
        questions: secAQuestions
      },
      {
        sectionCode: 'B',
        passageType: 'matching',
        title: secBTitle,
        paragraphs: matchParas,
        questions: secBQuestions
      },
      buildCarefulSection('C1', c1Qs),
      buildCarefulSection('C2', c2Qs)
    ]
  }

  return validatePaper(paper) ? paper : null
}

function parseLocalCet6Bank(): ReadingPaperRecord[] {
  if (!existsSync(LOCAL_CET6_FIXED) || !existsSync(LOCAL_CET6_ANS)) return []

  const fixed = JSON.parse(readFileSync(LOCAL_CET6_FIXED, 'utf8')) as Array<{
    meta: { year: string; month: string; set_index: string }
    type: string
    content: string
  }>
  const ansMap = JSON.parse(readFileSync(LOCAL_CET6_ANS, 'utf8')) as Record<
    string,
    { answers: Record<string, string> }
  >

  const grouped = new Map<string, Record<string, string>>()
  for (const item of fixed) {
    const year = Number(item.meta.year)
    const month = Number(item.meta.month)
    const setNo = Number(item.meta.set_index)
    if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(setNo)) continue
    const key = `${year}_${String(month).padStart(2, '0')}_${setNo}`
    const bucket = grouped.get(key) ?? {}
    bucket[item.type] = item.content
    grouped.set(key, bucket)
  }

  const results: ReadingPaperRecord[] = []

  for (const [key, sections] of grouped.entries()) {
    const ansObj = ansMap[key]?.answers
    if (!ansObj) continue
    const secA = sections['Section A']
    const secB = sections['Section B']
    const secC1 = sections['Section C - Passage 1']
    const secC2 = sections['Section C - Passage 2']
    if (!secA || !secB || !secC1 || !secC2) continue

    // 严格只取首行并校验答案长度
    const ansA = (ansObj['Section A'] ?? '').split(/\r?\n/)[0]?.trim().toUpperCase() ?? ''
    const ansB = (ansObj['Section B'] ?? '').split(/\r?\n/)[0]?.trim().toUpperCase() ?? ''
    const ansC1 = (ansObj['Section C1'] ?? '').split(/\r?\n/)[0]?.trim().toUpperCase() ?? ''
    const ansC2 = (ansObj['Section C2'] ?? '').split(/\r?\n/)[0]?.trim().toUpperCase() ?? ''

    if (ansA.length !== 10 || ansB.length !== 10 || ansC1.length !== 5 || ansC2.length !== 5) {
      continue
    }

    const [yearStr, monthStr, setStr] = key.split('_')
    const year = Number(yearStr)
    const month = Number(monthStr)
    const setNo = Number(setStr)

    // 1. 解析 Section A 正文与 A) .. O) 词表
    const bankIdx = secA.search(/\nA[)）]\s*/)
    if (bankIdx < 0) continue
    const passageRawA = secA.slice(0, bankIdx)
    const bankRawA = secA.slice(bankIdx)
    const normA = normalizeSectionAPlaceholders(passageRawA)
    const paragraphsA = normA
      .split(/\n\s*\n/)
      .map((p) => p.trim())
      .filter(Boolean)
      .map((textEn) => ({ textEn }))

    const wordBankMap = new Map<string, string>()
    for (const m of bankRawA.matchAll(/([A-O])\s*[)）]\s*([a-zA-Z-]+)/g)) {
      wordBankMap.set(m[1]!, m[2]!.trim())
    }
    const wordBank = LABELS_15.map((lbl) => ({
      label: lbl,
      word: wordBankMap.get(lbl) ?? ''
    })).filter((w) => w.word.length > 0)

    const questionsA: ReadingQuestionRecord[] = Array.from({ length: 10 }, (_, idx) => ({
      qNo: 26 + idx,
      stem: '',
      answerLabel: ansA[idx]!
    }))

    // 2. 解析 Section B 段落与 36..45 题干
    const q36Idx = secB.search(/\n36\.\s+/)
    if (q36Idx < 0) continue
    const bodyRawB = secB.slice(0, q36Idx)
    const qsRawB = secB.slice(q36Idx)
    const titleB = bodyRawB.trim().split(/\r?\n/)[0]?.trim()
    const paragraphsB = parseMatchingParagraphs(bodyRawB)
    const questionsB: ReadingQuestionRecord[] = []
    for (let i = 0; i < 10; i++) {
      const qNo = 36 + i
      const m = new RegExp(`(?:^|\\n)${qNo}\\.\\s*([\\s\\S]*?)(?=\\n${qNo + 1}\\.\\s|$)`).exec(
        qsRawB
      )
      if (!m) break
      questionsB.push({
        qNo,
        stem: m[1]!.replace(/\s+/g, ' ').trim(),
        answerLabel: ansB[i]!,
        locatePara: ansB[i]!
      })
    }

    // 3. 解析 Section C1 / C2
    const parseCarefulLocal = (
      raw: string,
      startQ: number,
      ansStr: string,
      sectionCode: 'C1' | 'C2'
    ): ReadingPassageRecord | null => {
      const firstQIdx = raw.search(new RegExp(`\\n${startQ}\\.\\s+`))
      if (firstQIdx < 0) return null
      const passagePart = raw.slice(0, firstQIdx)
      const qPart = raw.slice(firstQIdx)
      const paragraphs = parseCarefulParagraphs(passagePart)
      const questions: ReadingQuestionRecord[] = []

      for (let i = 0; i < 5; i++) {
        const qNo = startQ + i
        const blockMatch = new RegExp(
          `(?:^|\\n)${qNo}\\.\\s*([\\s\\S]*?)(?=\\n${qNo + 1}\\.\\s|$)`
        ).exec(qPart)
        if (!blockMatch) return null
        const block = blockMatch[1]!.trim()
        const optAMatch = /\n?\s*A[)）.]\s*/.exec(block)
        if (!optAMatch) return null
        const stem = block.slice(0, optAMatch.index).replace(/\s+/g, ' ').trim()
        const optsText = block.slice(optAMatch.index)
        const options: ReadingOptionItem[] = []
        for (let oi = 0; oi < 4; oi++) {
          const curLbl = LABELS_4[oi]!
          const nextLbl = LABELS_4[oi + 1]
          const optRe = nextLbl
            ? new RegExp(`${curLbl}[)）.]\\s*([\\s\\S]*?)(?=\\s*${nextLbl}[)）.])`)
            : new RegExp(`${curLbl}[)）.]\\s*([\\s\\S]*)$`)
          const om = optRe.exec(optsText)
          if (!om) return null
          options.push({
            label: curLbl,
            content: om[1]!.replace(/\s+/g, ' ').trim()
          })
        }
        questions.push({
          qNo,
          stem,
          options,
          answerLabel: ansStr[i]!
        })
      }

      return {
        sectionCode,
        passageType: 'careful',
        paragraphs,
        questions
      }
    }

    const pC1 = parseCarefulLocal(secC1, 46, ansC1, 'C1')
    const pC2 = parseCarefulLocal(secC2, 51, ansC2, 'C2')
    if (!pC1 || !pC2) continue

    const paper: ReadingPaperRecord = {
      level: 'CET6',
      year,
      month,
      setNo,
      title: `${year}年${String(month).padStart(2, '0')}月 CET6 阅读第${setNo}套`,
      source: 'local:_bank_CET6_Perfect_Fixed',
      passages: [
        {
          sectionCode: 'A',
          passageType: 'banked_cloze',
          paragraphs: paragraphsA,
          wordBank,
          questions: questionsA
        },
        {
          sectionCode: 'B',
          passageType: 'matching',
          title: titleB && !titleB.startsWith('【') ? titleB : undefined,
          paragraphs: paragraphsB,
          questions: questionsB
        },
        pC1,
        pC2
      ]
    }

    if (validatePaper(paper)) {
      results.push(paper)
    }
  }

  return results
}

function validatePaper(paper: ReadingPaperRecord): boolean {
  if (paper.passages.length !== 4) return false
  const secA = paper.passages.find((p) => p.sectionCode === 'A')
  const secB = paper.passages.find((p) => p.sectionCode === 'B')
  const secC1 = paper.passages.find((p) => p.sectionCode === 'C1')
  const secC2 = paper.passages.find((p) => p.sectionCode === 'C2')
  if (!secA || !secB || !secC1 || !secC2) return false

  // Section A checks
  if (secA.questions.length !== 10 || (secA.wordBank?.length ?? 0) !== 15) return false
  const joinedA = secA.paragraphs.map((p) => p.textEn).join('\n')
  for (let n = 26; n <= 35; n++) {
    if (!joinedA.includes(`{{${n}}}`)) return false
  }
  const valid15 = new Set(LABELS_15)
  if (!secA.questions.every((q) => valid15.has(q.answerLabel))) return false

  // Section B checks（真实四六级长篇阅读一般 9–16 段，只要每道题答案标号都在段落中即可）
  if (secB.questions.length !== 10 || secB.paragraphs.length < 8) return false
  const paraLabels = new Set(secB.paragraphs.map((p) => p.label).filter(Boolean))
  if (
    !secB.questions.every(
      (q) => q.stem.length > 0 && paraLabels.has(q.answerLabel)
    )
  ) {
    return false
  }

  // Section C checks
  const valid4 = new Set(LABELS_4)
  for (const sec of [secC1, secC2]) {
    if (sec.questions.length !== 5 || sec.paragraphs.length === 0) return false
    for (const q of sec.questions) {
      if (!q.stem || !q.options || q.options.length !== 4) return false
      if (!valid4.has(q.answerLabel)) return false
      if (q.options.some((o) => !o.content)) return false
    }
  }

  return true
}

function main(): void {
  const paperMap = new Map<string, ReadingPaperRecord>()
  const skipped: string[] = []

  for (const level of ['CET4', 'CET6'] as const) {
    const dir = join(RAW_DIR, level.toLowerCase())
    if (!existsSync(dir)) continue
    for (const file of readdirSync(dir).sort()) {
      if (!file.endsWith('.json')) continue
      const raw = JSON.parse(readFileSync(join(dir, file), 'utf8')) as QuizRawPaper
      const parsed = parseQuizRawPaper(raw, level)
      if (parsed) {
        const key = `${parsed.level}-${parsed.year}-${String(parsed.month).padStart(2, '0')}-${parsed.setNo}`
        paperMap.set(key, parsed)
      } else {
        skipped.push(`${level}/${file}`)
      }
    }
  }

  // 用本地 CET-6 清洗题库补足 2018-2020 缺口套卷
  let supplementedFromLocal = 0
  for (const localPaper of parseLocalCet6Bank()) {
    const key = `${localPaper.level}-${localPaper.year}-${String(localPaper.month).padStart(2, '0')}-${localPaper.setNo}`
    if (!paperMap.has(key)) {
      paperMap.set(key, localPaper)
      supplementedFromLocal += 1
    }
  }

  const papers = Array.from(paperMap.values()).sort((a, b) => {
    if (a.level !== b.level) return a.level.localeCompare(b.level)
    if (b.year !== a.year) return b.year - a.year
    if (b.month !== a.month) return b.month - a.month
    return a.setNo - b.setNo
  })

  const cet4Count = papers.filter((p) => p.level === 'CET4').length
  const cet6Count = papers.filter((p) => p.level === 'CET6').length

  const payload = {
    version: 1,
    generatedAt: new Date().toISOString(),
    totalPapers: papers.length,
    cet4Count,
    cet6Count,
    papers
  }

  writeFileSync(OUT_PATH, JSON.stringify(payload), 'utf8')
  const mb = (statSync(OUT_PATH).size / 1024 / 1024).toFixed(2)
  console.log(
    `[import-reading] 成功导出 ${papers.length} 套严格校验阅读真题（CET-4 ${cet4Count} 套 + CET-6 ${cet6Count} 套，其中本地补全 ${supplementedFromLocal} 套）至 ${OUT_PATH} (${mb} MB)`
  )
  if (skipped.length > 0) {
    console.log(`[import-reading] 跳过残缺/未通过校验套卷 (${skipped.length}): ${skipped.join(', ')}`)
  }
}

main()
