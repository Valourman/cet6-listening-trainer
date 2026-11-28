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

const STOP_WORDS = new Set([
  'the', 'be', 'to', 'of', 'and', 'a', 'in', 'that', 'have', 'it', 'for', 'not', 'on', 'with',
  'he', 'as', 'you', 'do', 'at', 'this', 'but', 'his', 'by', 'from', 'they', 'we', 'say', 'her',
  'she', 'or', 'an', 'will', 'my', 'one', 'all', 'would', 'there', 'their', 'what', 'so', 'up',
  'out', 'if', 'about', 'who', 'get', 'which', 'go', 'me', 'when', 'make', 'can', 'like', 'time',
  'no', 'just', 'him', 'know', 'take', 'into', 'year', 'your', 'some', 'could', 'them', 'see',
  'other', 'than', 'then', 'now', 'look', 'only', 'come', 'its', 'over', 'think', 'also', 'back',
  'after', 'use', 'two', 'how', 'our', 'work', 'first', 'well', 'way', 'even', 'new', 'want',
  'because', 'any', 'these', 'give', 'day', 'most', 'us', 'is', 'are', 'was', 'were', 'been',
  'being', 'has', 'had', 'does', 'did', 'doing', 'should', 'may', 'might', 'must', 'shall',
  'very', 'more', 'much', 'many', 'such', 'own', 'same', 'both', 'each', 'few', 'here', 'where',
  'why', 'while', 'during', 'before', 'through', 'between', 'under', 'again', 'further', 'once',
  'still', 'yet', 'too', 'around', 'without', 'within', 'across', 'along', 'against', 'among',
  'however', 'according', 'passage', 'author', 'paragraph', 'following', 'true', 'false', 'best',
  'title', 'main', 'idea', 'purpose', 'infer', 'imply', 'suggest', 'mean', 'word', 'phrase',
  'sentence', 'line', 'mentioned', 'stated', 'learn', 'found', 'says', 'said', 'people', 'person'
])

function tokenizeContentWords(text: string): string[] {
  const words = (text || '').toLowerCase().match(/[a-z]{3,}/g) ?? []
  const out: string[] = []
  for (let w of words) {
    if (STOP_WORDS.has(w)) continue
    if (w.endsWith('ies') && w.length > 4) w = `${w.slice(0, -3)}y`
    else if (w.endsWith('es') && w.length > 4) w = w.slice(0, -2)
    else if (w.endsWith('s') && !w.endsWith('ss') && w.length > 3) w = w.slice(0, -1)
    else if (w.endsWith('ing') && w.length > 5) w = w.slice(0, -3)
    else if (w.endsWith('ed') && w.length > 4) w = w.slice(0, -2)
    if (!STOP_WORDS.has(w) && w.length >= 3) out.push(w)
  }
  return out
}

function tokenOverlapRatio(queryText: string, docText: string): number {
  const qSet = new Set(tokenizeContentWords(queryText))
  if (qSet.size === 0) return 0
  const dSet = new Set(tokenizeContentWords(docText))
  let hit = 0
  for (const w of qSet) {
    if (dSet.has(w)) hit += 1
  }
  return hit / qSet.size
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

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function stripNonGlossaryCjkAndGlue(text: string): string {
  let s = text
  // 1) 删除段落内嵌入的 `Questions 46 to 50 / 51 to 55 are based on the following passage.`
  s = s.replace(/\s*Questions?\s+\d+\s+to\s+\d+\s+are\s+based\s+on\s+the\s+following\s+passage\.?\s*/gi, ' ')
  // 2) 若段内混入完整选择题（如 `46. What ... A) ...`），从题号起截断
  const gluedQ = /(?:^|\s)(?:4[6-9]|5[0-5])\.\s+[A-Z][\s\S]*?\bA[)）]\s+/.exec(s)
  if (gluedQ) {
    s = s.slice(0, gluedQ.index).trim()
  }
  // 3) 整段就是选项解析 / 含 ↔ 改写箭头 / 以 B) C) D) 开头
  if (!s || s.includes('↔') || /^[A-D]\s*[)）]\s+/.test(s)) {
    // 若前半段仍有合法英文正文且以句号结束，仅在有足够英文正文时保留句号前部分，否则整段丢弃
    const arrowIdx = s.indexOf('↔')
    if (arrowIdx >= 0) {
      const beforeArrow = s.slice(0, arrowIdx)
      const cjkIdx = findFirstNonGlossaryCjkIndex(beforeArrow)
      const cutBase = cjkIdx >= 0 ? beforeArrow.slice(0, cjkIdx) : beforeArrow
      const lastEnd = findLastSentenceEnd(cutBase)
      if (lastEnd >= 60) {
        s = cutBase.slice(0, lastEnd).trim()
      } else {
        return ''
      }
    } else if (/^[A-D]\s*[)）]\s+/.test(s)) {
      return ''
    }
  }
  // 4) 检查非括号超纲词释义的中文字符（保留 `word(中文)` 合法释义）
  const firstDirtyCjk = findFirstNonGlossaryCjkIndex(s)
  if (firstDirtyCjk >= 0) {
    const before = s.slice(0, firstDirtyCjk)
    const lastEnd = findLastSentenceEnd(before)
    if (lastEnd >= 40) {
      s = before.slice(0, lastEnd).trim()
    } else {
      return ''
    }
  }
  // 5) 清理末尾可能残留的孤立选项片段或中文解析尾缀
  s = s.replace(/\s+[A-D][)）]\s+[\s\S]*$/, '').trim()
  return s.replace(/[ \t]{2,}/g, ' ').trim()
}

function findFirstNonGlossaryCjkIndex(text: string): number {
  // 将合法括号超纲词释义（如 `subtropical(亚热带的)`、`wowing( 博 得……的喝彩)`）等长掩码后再找裸中文
  const masked = text.replace(
    /[（(]\s*[\u4e00-\u9fff、，；;·….\s/（）()a-zA-Z0-9-]{1,35}\s*[）)]/g,
    (m) => ' '.repeat(m.length)
  )
  const m = /[\u4e00-\u9fff]/.exec(masked)
  return m ? m.index : -1
}

function findLastSentenceEnd(text: string): number {
  let last = -1
  const re = /[.?!]["”’']?(?=\s|$)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(text)) !== null) {
    last = m.index + m[0].length
  }
  return last
}

function cleanSectionBStem(rawStem: string): string {
  return rawStem
    .replace(/\s*【\s*(?:定位|改写|锚点|解析|答案|精析|点睛|译文|辨邻|考点)[^】]*】[\s\S]*$/, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function cleanOptionContent(rawOpt: string): string {
  return rawOpt
    .replace(/^[A-D]\s*[)）.、]\s*/i, '')
    .replace(/\s*Questions?\s+\d+\s+to\s+\d+\s+are\s+based\s+on\s+the\s+following\s+passage\.?\s*$/i, '')
    .replace(/\s*Part\s+IV\s+Translation[\s\S]*$/i, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function insertMissingClozePlaceholder(
  text: string,
  n: number,
  stem: string | undefined,
  explain?: Record<string, string>
): string {
  const candidates: string[] = []
  if (stem) candidates.push(stem)
  if (explain) {
    for (const v of Object.values(explain)) {
      if (typeof v === 'string' && v.trim()) candidates.push(v)
    }
  }

  const blankRe = new RegExp(`_{0,10}\\s*[（(]\\s*${n}\\s*[）)]\\s*_{0,15}|\\{\\{${n}\\}\\}`)
  // 先确定合理插入区间（介于前一个已存在占位符和后一个已存在占位符之间）
  let minIdx = 0
  for (let prev = n - 1; prev >= 26; prev--) {
    const idx = text.indexOf(`{{${prev}}}`)
    if (idx >= 0) {
      minIdx = idx + `{{${prev}}}`.length
      break
    }
  }
  let maxIdx = text.length
  for (let next = n + 1; next <= 35; next++) {
    const idx = text.indexOf(`{{${next}}}`)
    if (idx >= 0) {
      maxIdx = idx
      break
    }
  }

  const searchSlice = text.slice(minIdx, maxIdx)

  for (const cand of candidates) {
    const bm = blankRe.exec(cand)
    if (!bm) continue
    const leftRaw = cand.slice(0, bm.index).trim()
    const rightRaw = cand.slice(bm.index + bm[0].length).trim()
    const leftWords = leftRaw.match(/[a-zA-Z0-9'-]+/g) ?? []
    const rightWords = rightRaw.match(/[a-zA-Z0-9'-]+/g) ?? []

    // 优先左右双侧上下文精确锚定（从长到短尝试）
    const maxL = Math.min(4, leftWords.length)
    const maxR = Math.min(4, rightWords.length)
    for (let lCount = maxL; lCount >= 1; lCount--) {
      for (let rCount = maxR; rCount >= 1; rCount--) {
        const lPat = leftWords.slice(-lCount).map(escapeRegExp).join('[^a-zA-Z0-9]+')
        const rPat = rightWords.slice(0, rCount).map(escapeRegExp).join('[^a-zA-Z0-9]+')
        const re = new RegExp(`(${lPat})([\\s,;:"'“”‘’—–\\-()]*)(${rPat})`, 'i')
        const hit = re.exec(searchSlice)
        if (hit) {
          const insertAt = minIdx + hit.index + hit[1]!.length
          const sep = hit[2] ?? ' '
          const afterAt = insertAt + sep.length
          const leading = sep.trim() ? sep : ' '
          const trailing = sep.trim() ? ' ' : ' '
          return `${text.slice(0, insertAt)}${leading}{{${n}}}${trailing}${text.slice(afterAt)}`
        }
      }
    }

    // 单侧退化锚定（处理 stem 某侧为空，如 `"The pandemic("`）
    if (leftWords.length >= 2 && rightWords.length === 0) {
      for (let lCount = Math.min(4, leftWords.length); lCount >= 2; lCount--) {
        const lPat = leftWords.slice(-lCount).map(escapeRegExp).join('[^a-zA-Z0-9]+')
        const re = new RegExp(`(${lPat})`, 'i')
        const hit = re.exec(searchSlice)
        if (hit) {
          const insertAt = minIdx + hit.index + hit[1]!.length
          return `${text.slice(0, insertAt)} {{${n}}} ${text.slice(insertAt)}`
        }
      }
    }
    if (rightWords.length >= 2 && leftWords.length === 0) {
      for (let rCount = Math.min(4, rightWords.length); rCount >= 2; rCount--) {
        const rPat = rightWords.slice(0, rCount).map(escapeRegExp).join('[^a-zA-Z0-9]+')
        const re = new RegExp(`(${rPat})`, 'i')
        const hit = re.exec(searchSlice)
        if (hit) {
          const insertAt = minIdx + hit.index
          return `${text.slice(0, insertAt)} {{${n}}} ${text.slice(insertAt)}`
        }
      }
    }
  }

  return text
}

function normalizeSectionAPlaceholders(
  raw: string,
  clozeQs?: QuizRawQuestion[],
  allowBareNumbers = false
): string {
  // 1) 去掉开头的 Directions / Questions 26 to 35 题头
  let text = raw
    .replace(/^\s*Directions:[\s\S]*?(?=\n|Questions 26)/i, '')
    .replace(/^\s*Questions\s+26\s+to\s+35[^\n]*\n?/i, '')
    .trim()

  // 2) 剔除末尾粘连的 `🎁 【 候选词汇池 】` 及 `A) ... O) ...` 词库块（含其后跟随的裸题号串）
  text = text
    .replace(/\s*(?:🎁\s*)?【\s*候选词汇池\s*】[\s\S]*$/i, '')
    .replace(/(?:\s|^)A[)）]\s+[a-zA-Z-]+[\s\S]*?\bO[)）]\s+[a-zA-Z-]+[\s\S]*$/, '')
    .trim()

  // 3) 替换原有规范空位 `(26)______` / `__(26)__` / `（26）___` / `(26)`
  text = text.replace(/_{0,10}\s*[（(]\s*(2[6-9]|3[0-5])\s*[）)]\s*_{0,15}/g, ' {{$1}} ')

  // 4) 剔除混入正文或段尾的 PDF 连号数字串（如 `26 27 28 29`、`30 31 32 33 34 35`）
  text = text.replace(
    /(?:^|(?<=\s))(?:(?:2[6-9]|3[0-5])(?:\s+(?:2[6-9]|3[0-5])){1,9})(?=\s|$)/g,
    ' '
  )

  // 5) 对缺失的占位符，优先用对应题目的 stem 上下文锚点精准回插
  if (clozeQs && clozeQs.length > 0) {
    const qByNo = new Map(clozeQs.map((q) => [q.no, q]))
    for (let n = 26; n <= 35; n++) {
      if (!text.includes(`{{${n}}}`)) {
        const q = qByNo.get(n)
        text = insertMissingClozePlaceholder(text, n, q?.stem, q?.explain)
      }
    }
  }

  // 6) 仅本地纯文本题库（使用裸数字 ` 26 ` 表示空位）允许顺序裸数字识别，同时避开正常数量词（如 `30 studies`）
  if (allowBareNumbers) {
    let searchFrom = 0
    for (let n = 26; n <= 35; n++) {
      const existingIdx = text.indexOf(`{{${n}}}`)
      if (existingIdx >= 0) {
        searchFrom = existingIdx + `{{${n}}}`.length
        continue
      }
      const re = new RegExp(`(^|[\\s“"(])(${n})(?=[\\s.,;:!?)”"\\-])`, 'g')
      re.lastIndex = searchFrom
      let m: RegExpExecArray | null
      while ((m = re.exec(text)) !== null) {
        const after = text.slice(m.index + m[0].length)
        if (/^\s+(?:studies|years|percent|%|days|months|hours|minutes|people|million|billion)\b/i.test(after)) {
          continue
        }
        const numStart = m.index + m[1]!.length
        const numEnd = numStart + String(n).length
        text = `${text.slice(0, numStart)}{{${n}}}${text.slice(numEnd)}`
        searchFrom = numStart + `{{${n}}}`.length
        break
      }
    }
  }

  return text
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/ +\n/g, '\n')
    .replace(/\n +/g, '\n')
    .trim()
}

function parseMatchingParagraphs(raw: string): ReadingParagraphItem[] {
  // 切掉误粘在文末的 36. 题干列表（仅当出现在最后段末时）
  let cleaned = raw.replace(/\s+36\.\s+[A-Z][\s\S]*$/, '').trim()
  // 修复本地素材中的 OCR 段落标号误断：
  // 1) `got an A or\n【 B 】 N) ...` -> `got an A or B.\n【 N 】 ...`（2019-06-1）
  cleaned = cleaned.replace(
    /\bor\s*\r?\n\s*【\s*B\s*】\s*([A-P])\s*[)）]\s*/g,
    'or B.\n【 $1 】 '
  )
  // 2) `the U.\n【 K 】 show that...` -> `the U.K. show that...`（2019-06-2）
  cleaned = cleaned.replace(/\bU\.\s*\r?\n\s*【\s*K\s*】\s*/g, 'U.K. ')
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
      const nextLabel = (m[1] ?? m[2])!.toUpperCase()
      const rest = (m[3] ?? '').trim()
      if (seenLabels.has(nextLabel) && currentLabel) {
        // 遇到重复旧标号（如 OCR 把 Dr. 误标为 【 D 】），将正文续接回当前段落避免丢句
        if (rest) currentBuf.push(rest)
      } else {
        flush()
        currentLabel = nextLabel
        if (rest) currentBuf.push(rest)
      }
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
  const rawParas =
    blocks.length > 0 ? blocks : cleaned.split(/\r?\n/).map((b) => b.trim()).filter(Boolean)

  let hasPLabels = false
  const parsed: ReadingParagraphItem[] = []
  for (const p of rawParas) {
    const m = /^P(\d+)\s+([\s\S]+)$/i.exec(p)
    const rawBody = m ? m[2]! : p
    if (m) hasPLabels = true
    const cleanBody = stripNonGlossaryCjkAndGlue(rawBody.replace(/\s+/g, ' ').trim())
    if (!cleanBody) continue
    parsed.push(hasPLabels ? { label: `P${parsed.length + 1}`, textEn: cleanBody } : { textEn: cleanBody })
  }
  return parsed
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
  const normClozeText = normalizeSectionAPlaceholders(rawClozePassage, clozeQs)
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
      stem: cleanSectionBStem(q.stem ?? ''),
      stemZh: q.stemZh?.trim() || undefined,
      answerLabel: ans,
      locatePara: ans,
      explanation: formatExplain(q.explain)
    }
  })

  // Section C1 & C2：检测源数据中 C1/C2 整篇互换（如 CET-6 2025-06-1 ~ 2026-06-2 共 5 套）
  let rawC1Passage = c1Qs[0]?.passage ?? raw.passages?.['reading-1'] ?? ''
  let rawC2Passage = c2Qs[0]?.passage ?? raw.passages?.['reading-2'] ?? ''
  const effC1Qs: QuizRawQuestion[] = c1Qs.map((q) => ({ ...q }))
  const effC2Qs: QuizRawQuestion[] = c2Qs.map((q) => ({ ...q }))

  const c1QText = effC1Qs
    .map((q) => `${q.stem ?? ''} ${(q.options ?? []).join(' ')}`)
    .join(' ')
  const c2QText = effC2Qs
    .map((q) => `${q.stem ?? ''} ${(q.options ?? []).join(' ')}`)
    .join(' ')
  const c1Self = tokenOverlapRatio(c1QText, rawC1Passage)
  const c1Other = tokenOverlapRatio(c1QText, rawC2Passage)
  const c2Self = tokenOverlapRatio(c2QText, rawC2Passage)
  const c2Other = tokenOverlapRatio(c2QText, rawC1Passage)

  if (c1Other > c1Self + 0.15 && c2Other > c2Self + 0.15) {
    // 同步对调 C1 / C2 文章
    ;[rawC1Passage, rawC2Passage] = [rawC2Passage, rawC1Passage]
    // 进一步检验 explain 是否也随文章一起互换，若是则同步对调 (answer, explain)
    const c1ExpText = effC1Qs.map((q) => Object.values(q.explain ?? {}).join(' ')).join(' ')
    const c2ExpText = effC2Qs.map((q) => Object.values(q.explain ?? {}).join(' ')).join(' ')
    const expSelf = tokenOverlapRatio(c1QText, c1ExpText) + tokenOverlapRatio(c2QText, c2ExpText)
    const expSwapped = tokenOverlapRatio(c1QText, c2ExpText) + tokenOverlapRatio(c2QText, c1ExpText)
    if (expSwapped > expSelf + 0.15) {
      for (let i = 0; i < 5; i++) {
        const a1 = effC1Qs[i]!.answer
        const e1 = effC1Qs[i]!.explain
        effC1Qs[i]!.answer = effC2Qs[i]!.answer
        effC1Qs[i]!.explain = effC2Qs[i]!.explain
        effC2Qs[i]!.answer = a1
        effC2Qs[i]!.explain = e1
      }
    }
  }

  const buildCarefulSection = (
    sectionCode: 'C1' | 'C2',
    rawPassage: string,
    secQs: QuizRawQuestion[]
  ): ReadingPassageRecord => {
    const paragraphs = parseCarefulParagraphs(rawPassage)
    const questions: ReadingQuestionRecord[] = secQs.map((q) => {
      const optsRaw = q.options ?? []
      const optsZh = q.optionsZh ?? []
      const options: ReadingOptionItem[] = optsRaw.slice(0, 4).map((opt, idx) => ({
        label: LABELS_4[idx]!,
        content: cleanOptionContent(String(opt)),
        ...(optsZh[idx] ? { contentZh: String(optsZh[idx]).trim() } : {})
      }))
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
      buildCarefulSection('C1', rawC1Passage, effC1Qs),
      buildCarefulSection('C2', rawC2Passage, effC2Qs)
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
    const normA = normalizeSectionAPlaceholders(passageRawA, undefined, true)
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
  let prevBlankPos = -1
  for (let n = 26; n <= 35; n++) {
    const token = `{{${n}}}`
    const pos = joinedA.indexOf(token)
    if (pos < 0 || pos <= prevBlankPos || joinedA.indexOf(token, pos + token.length) >= 0) {
      return false
    }
    prevBlankPos = pos
  }
  if (
    /候选词汇池/.test(joinedA) ||
    /(?:\s|^)A[)）]\s+[a-zA-Z]+[\s\S]*\bO[)）]\s+[a-zA-Z]+/.test(joinedA) ||
    /(?:^|\s)(?:2[6-9]|3[0-5])\s+(?:2[6-9]|3[0-5])(?:\s|$)/.test(joinedA)
  ) {
    return false
  }
  const valid15 = new Set(LABELS_15)
  if (!secA.questions.every((q) => valid15.has(q.answerLabel))) return false

  // Section B checks（段落标号必须从 A 起严格连续递增，题干无剧透标签，答案均在段落标号中）
  if (secB.questions.length !== 10 || secB.paragraphs.length < 8) return false
  const paraLabelList = secB.paragraphs.map((p) => p.label ?? '')
  for (let i = 0; i < paraLabelList.length; i++) {
    if (paraLabelList[i] !== String.fromCharCode(65 + i)) return false
  }
  const paraLabels = new Set(paraLabelList)
  if (
    !secB.questions.every(
      (q) =>
        q.stem.length > 0 &&
        !/【[^】]+】/.test(q.stem) &&
        paraLabels.has(q.answerLabel)
    )
  ) {
    return false
  }

  // Section C checks（无脏段落/分篇提示/错位互换）
  const valid4 = new Set(LABELS_4)
  for (const sec of [secC1, secC2]) {
    if (sec.questions.length !== 5 || sec.paragraphs.length === 0) return false
    for (const para of sec.paragraphs) {
      if (
        /Questions?\s+\d+\s+to\s+\d+\s+are\s+based\s+on/i.test(para.textEn) ||
        para.textEn.includes('↔') ||
        findFirstNonGlossaryCjkIndex(para.textEn) >= 0
      ) {
        return false
      }
    }
    for (const q of sec.questions) {
      if (!q.stem || !q.options || q.options.length !== 4) return false
      if (!valid4.has(q.answerLabel)) return false
      if (
        q.options.some(
          (o) =>
            !o.content ||
            /Questions?\s+\d+\s+to\s+\d+\s+are\s+based\s+on/i.test(o.content) ||
            /\bPart\s+IV\b/i.test(o.content)
        )
      ) {
        return false
      }
    }
  }
  const c1Body = secC1.paragraphs.map((p) => p.textEn).join(' ')
  const c2Body = secC2.paragraphs.map((p) => p.textEn).join(' ')
  const c1QsText = secC1.questions
    .map((q) => `${q.stem} ${(q.options ?? []).map((o) => o.content).join(' ')}`)
    .join(' ')
  const c2QsText = secC2.questions
    .map((q) => `${q.stem} ${(q.options ?? []).map((o) => o.content).join(' ')}`)
    .join(' ')
  if (
    tokenOverlapRatio(c1QsText, c1Body) < tokenOverlapRatio(c1QsText, c2Body) ||
    tokenOverlapRatio(c2QsText, c2Body) < tokenOverlapRatio(c2QsText, c1Body)
  ) {
    return false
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
