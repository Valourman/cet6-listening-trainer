/**
 * transcript.txt 解析（docs/06 §4 分句规则）
 *
 * 职责边界：只做「说话人提取 + 分句 + 重复块去重」。时间戳由 `scripts/audio/*` 的比对任务负责，
 * 这里 startMs / endMs 恒为 null。
 *
 * 不做的事：不转小写、不删标点、不纠正 OCR 拼写错误。
 * 归一化只用于「判断是不是重复块」，入库的 textEn 始终是原文。
 *
 * 为什么要去重：公众号转来的原文常把整段对话复制两遍（OCR 变体略有差异，
 * 如 `Wel`/`Well`、`its`/`it's`），精确匹配抓不全。重复块在下游单调 LCS 里
 * 找不到对应的音频时间，会把整段尾块拖成「锚定失败」，必须在这里剔掉。
 */
import type { SectionCode } from '../../src/shared/types/domain'

export interface ParsedTranscriptLine {
  seq: number
  section: SectionCode | null
  /** M / W / Man / Woman / Narrator / A / B；无标记时为 null */
  speaker: string | null
  textEn: string
  /** 由时间轴对齐任务回填 */
  startMs: null
  endMs: null
  /** 由时间轴对齐任务回填 */
  questionId: null
}

/** 单句字符上限，超过按 , / ; 二次切分（只针对缺少句末标点的超长连续文本，避免误切正常复合长句） */
export const MAX_SENTENCE_CHARS = 400
/** 少于该词数的句子与相邻句合并 */
export const MIN_SENTENCE_WORDS = 3
/** 重复块最少句数。低于 3 句的重合（两段对话都说 "Yes, I agree."）不算重复块 */
export const DUPLICATE_MIN_BLOCK = 3
/** 块级词级相似度阈值：2*LCS/(lenA+lenB)，0.85 意味着几乎逐词一致 */
export const DUPLICATE_SIMILARITY = 0.85
/**
 * 重复块的词数下限。三句 "Yes, I agree." / "That's right." / "Absolutely."
 * 在任意两段对话里都可能同时出现，句数够了但信息量太低，不能算重复块。
 */
export const DUPLICATE_MIN_BLOCK_WORDS = 15
/** 单次比对的最大块长，避免在超长 Section 上做无谓的全量 DP */
const DUPLICATE_MAX_BLOCK = 40

const SENTENCE_END = /(?<=[.!?]|[.!?]["'”’)\]])\s+(?=[A-Z"'“‘(\[])/
/** 缩写里的点先用占位符挡住，避免被当句末 */
const ABBREVIATION =
  /\b(?:Mr|Mrs|Ms|Dr|Prof|St|Jr|Sr|etc|vs|No|e\.g|i\.e|a\.m|p\.m|U\.S|U\.K|U\.N|Jan|Feb|Mar|Apr|Aug|Sept|Oct|Nov|Dec)\./g
const DOT_PLACEHOLDER = '\u0000'

const SECTION_HEADER = /^\s*#*\s*Section\s+([ABC])\b/i
/** 小标题前缀，可能和正文同行（`Conversation One M: Hi Lily, ...`），也可能带中文前缀（`听力演讲1 ...`） */
const SUBSECTION_HEADER =
  /^[\u4e00-\u9fff\s]*?(长对话|短文|讲座|演讲|短新闻|新闻)\s*\d*\s*|^[\u4e00-\u9fff\s]*?(Conversation|Passage|Recording|Lecture|News\s*Report)\b\s*(?:One|Two|Three|Four|Five|\d)?\s*/i
const META_LINE = /^\s*(?:Source:|Collected:|Note:|▌|#|>|\|)/
/** 整段都是题干/答案（`Question 1: ...` / `Q1 What ...` / `A1 ...` / `A 1: ...`），注意不误伤 `A 9-year-old...` */
const QUESTION_TEXT = /^(?:Questions?\s*\d+|Q\s*\d+|A\d+\b|A\s+\d+\s*[:：.)）])/i
/** 题干标记与正文粘连：`Q8,But the arts have value.` → 去掉标记保留正文 */
const GLUED_QUESTION_MARK = /^Q\s*\d+\s*[,.]\s*/i
/** 正文里夹带题干标记（`... a bit later Q1: What did Sara think ...`），其后内容不是原文 */
const INLINE_QUESTION = /\s(?:Questions?\s*\d+|Q\s*\d+)\s*[:：.]/i
/** 微信文章残留的 JS 对象行（仅匹配 JS 字面量值，避免误删 `negotiation: get to know...` 等英语正文） */
const JS_OBJECT_LINE = /^\s*[a-z_][a-z0-9_]*\s*:\s*(?:['"`{[\]]|(?:true|false|null|\d+)\s*,?\s*$)/
const PUNCT_ONLY_LINE = /^[\s{}()[\];,.'"*+=:<>|\\/&%@#~`^-]*$/

const SPEAKER_WORD = /(?:^|(?<=\s))(M|W|Man|Woman|Narrator)\s*[:：]/g
const SPEAKER_LETTER = /(?:^|(?<=\s))(A|B)\s*[:：]/g
const LEADING_SPEAKER_WORD = /^\s*(?:M|W|Man|Woman|Narrator)\s*[:：]/
const LEADING_SPEAKER_LETTER = /^\s*(?:A|B)\s*[:：]/

interface Segment {
  speaker: string | null
  text: string
}

/** 缩写保护 → 按 `.?!` + 空格 + 大写切分 → 还原缩写 */
export function splitSentences(text: string): string[] {
  const guarded = text.replace(ABBREVIATION, (whole) => `${whole.slice(0, -1)}${DOT_PLACEHOLDER}`)
  return guarded
    .split(SENTENCE_END)
    .map((part) => part.split(DOT_PLACEHOLDER).join('.').trim())
    .filter((part) => part !== '')
}

function isShort(sentence: string): boolean {
  return wordCount(sentence) < MIN_SENTENCE_WORDS
}

/**
 * 超长句按 `,` / `;` 二次切分，切不动就原样保留（不硬截断）。
 * OCR 原文常见 `story,I'm afraid` 这种标点后不带空格的写法，所以切点按字符找，
 * 同时跳过 `3,000` 这类千分位逗号。
 */
function splitLong(sentence: string): string[] {
  if (sentence.length <= MAX_SENTENCE_CHARS) return [sentence]

  const isDigit = (char: string): boolean => char >= '0' && char <= '9'
  /** 切点太靠前会产生过碎的片段，留一个下限 */
  const minCut = 40
  const pieces: string[] = []
  let rest = sentence

  while (rest.length > MAX_SENTENCE_CHARS) {
    const window = rest.slice(0, MAX_SENTENCE_CHARS + 1)
    let cut = -1
    for (let i = window.length - 1; i > minCut; i--) {
      const char = window[i]
      if (char !== ',' && char !== ';') continue
      if (char === ',' && isDigit(window[i - 1] ?? '') && isDigit(window[i + 1] ?? '')) continue
      cut = i + 1
      break
    }
    if (cut <= 0) break
    pieces.push(rest.slice(0, cut).trimEnd())
    rest = rest.slice(cut).trimStart()
  }

  if (rest !== '') pieces.push(rest)
  return pieces.length > 1 ? pieces : [sentence]
}

function mergeShort(sentences: string[]): string[] {
  const out: string[] = []
  const fits = (base: string, extra: string): boolean =>
    base.length + 1 + extra.length <= MAX_SENTENCE_CHARS
  for (const sentence of sentences) {
    if (out.length > 0 && isShort(sentence) && fits(out[out.length - 1], sentence)) {
      out[out.length - 1] = `${out[out.length - 1]} ${sentence}`
      continue
    }
    out.push(sentence)
  }
  // 首句过短时并入下一句
  if (out.length > 1 && isShort(out[0]) && fits(out[0], out[1])) {
    out[1] = `${out[0]} ${out[1]}`
    out.shift()
  }
  return out
}

function normalizeSentences(text: string): string[] {
  return mergeShort(splitSentences(text).flatMap((part) => splitLong(part)))
}

/** 把一行拆成若干「说话人 + 正文」片段 */
function splitSpeakers(line: string, useLetterSpeakers: boolean): Segment[] {
  const pattern = useLetterSpeakers
    ? new RegExp(`${SPEAKER_WORD.source}|${SPEAKER_LETTER.source}`, 'g')
    : SPEAKER_WORD
  const matches = [...line.matchAll(pattern)]
  if (matches.length === 0) {
    const text = line.trim()
    return text === '' ? [] : [{ speaker: null, text }]
  }

  const segments: Segment[] = []
  const firstStart = matches[0].index
  const head = line.slice(0, firstStart).trim()
  if (head !== '') segments.push({ speaker: null, text: head })

  matches.forEach((match, index) => {
    const speaker = match[1] ?? match[2]
    const bodyStart = match.index + match[0].length
    const bodyEnd = index + 1 < matches.length ? matches[index + 1].index : line.length
    const body = line.slice(bodyStart, bodyEnd).trim()
    if (body !== '') segments.push({ speaker, text: body })
  })

  return segments
}

function sectionOfSubsection(keyword: string): SectionCode {
  const lower = keyword.toLowerCase()
  if (lower.startsWith('长对话') || lower.startsWith('conversation')) return 'A'
  if (lower.startsWith('短文') || lower.startsWith('passage')) return 'B'
  return 'C'
}
function wordCount(text: string): number {
  return text.split(/\s+/).filter((word) => /[A-Za-z]/.test(word)).length
}

function cutAtInlineQuestion(text: string): string {
  const match = INLINE_QUESTION.exec(text)
  return match === null ? text : text.slice(0, match.index)
}

// ---------------------------------------------------------------------------
// 重复块去重
// ---------------------------------------------------------------------------

export interface DuplicateBlock {
  /** 被丢弃块的首句在原编号里的 seq */
  startSeq: number
  /** 丢弃的句数 */
  length: number
  /** 与之重复的那份更早的块，首句 seq */
  similarToSeq: number
}

export interface DedupeReport {
  /** 一共去掉多少句 */
  removed: number
  blocks: DuplicateBlock[]
}

/**
 * 只用于比较的归一化：小写、去撇号、剥句首序号标记、标点一律当分隔、合并空格。
 *
 * 撇号直接删掉而不是换成空格，这样 OCR 常见的 `its` / `it's` 会归一成同一个词。
 * 序号标记 `(1)`、`[2]` 是题干编号，重复块里常常一处带空格一处不带，必须剥掉。
 */
export function normalizeForCompare(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\u2018\u2019\u02bc\u0060\u00b4]/g, '')
    .replace(/[\u201c\u201d]/g, '')
    .replace(/^\s*[([]?\s*\d{1,2}\s*[)\]]?\s*/, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function lcsLength(a: string[], b: string[]): number {
  const m = b.length
  if (a.length === 0 || m === 0) return 0
  let prev = new Uint16Array(m + 1)
  let cur = new Uint16Array(m + 1)
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= m; j++) {
      cur[j] =
        a[i - 1] === b[j - 1] ? prev[j - 1] + 1 : prev[j] >= cur[j - 1] ? prev[j] : cur[j - 1]
    }
    const swap = prev
    prev = cur
    cur = swap
    cur.fill(0)
  }
  return prev[m]
}

/** 词级相似度：2*LCS/(lenA+lenB)，0 表示完全不同，1 表示逐词一致 */
function similarity(a: string[], b: string[]): number {
  if (a.length === 0 || b.length === 0) return 0
  return (2 * lcsLength(a, b)) / (a.length + b.length)
}

/**
 * 从 `later` 起、与 `earlier` 起逐句比对，返回「累积相似度始终达标」的最大句数。
 *
 * 用一块完整的 LCS 矩阵 + 读对角线（`dp[aEnd][bEnd]`）来避免为每个 k 重算一遍 DP。
 * 逐句累积而不是只比单句，是因为 OCR 变体常常把相邻两句的断句挪位置，
 * 单句相似度会忽高忽低，累积到整块才稳。
 */
function duplicateLength(
  words: string[][],
  later: number,
  earlier: number,
  maxBlock: number
): number {
  const limit = Math.min(maxBlock, words.length - later, words.length - earlier)
  if (limit < DUPLICATE_MIN_BLOCK) return 0

  const aWords: string[] = []
  const bWords: string[] = []
  const aEnd: number[] = []
  const bEnd: number[] = []
  for (let k = 0; k < limit; k++) {
    aWords.push(...words[later + k])
    aEnd.push(aWords.length)
    bWords.push(...words[earlier + k])
    bEnd.push(bWords.length)
  }

  const width = bWords.length + 1
  const dp = new Uint16Array((aWords.length + 1) * width)
  for (let i = 1; i <= aWords.length; i++) {
    const base = i * width
    const prevBase = base - width
    for (let j = 1; j <= bWords.length; j++) {
      dp[base + j] =
        aWords[i - 1] === bWords[j - 1]
          ? dp[prevBase + j - 1] + 1
          : dp[prevBase + j] >= dp[base + j - 1]
            ? dp[prevBase + j]
            : dp[base + j - 1]
    }
  }

  // 取达标的最长 k：中间个别 k 掉到阈值以下（断句挪位）不影响整体判定，
  // 但一旦后面真的不是重复内容，相似度会立刻塌下来，所以不会无限延伸。
  let best = 0
  for (let k = DUPLICATE_MIN_BLOCK; k <= limit; k++) {
    const na = aEnd[k - 1]
    const nb = bEnd[k - 1]
    // 词数太少（几句 "Yes." "OK." 撞车）不算重复块
    if (na < DUPLICATE_MIN_BLOCK_WORDS || nb < DUPLICATE_MIN_BLOCK_WORDS) continue
    if ((2 * dp[na * width + nb]) / (na + nb) >= DUPLICATE_SIMILARITY) best = k
  }
  return best
}

/** 在同一 Section 内找重复块，丢弃靠后的那一份 */
function dedupeSection(
  lines: ParsedTranscriptLine[],
  indices: number[],
  dropped: boolean[],
  report: DedupeReport
): void {
  const words = indices.map((idx) => {
    const normalized = normalizeForCompare(lines[idx].textEn)
    return normalized === '' ? [] : normalized.split(' ')
  })
  const n = indices.length

  for (let i = 0; i < n; i++) {
    if (dropped[indices[i]]) continue
    let bestLength = 0
    let bestEarlier = -1
    for (let j = 0; j < i; j++) {
      if (dropped[indices[j]]) continue
      // 便宜的预筛：首句都不像就不必做块级 DP
      if (similarity(words[j], words[i]) < DUPLICATE_SIMILARITY) continue
      // i - j 保证较早的块不会和自己重叠
      const length = duplicateLength(words, i, j, Math.min(DUPLICATE_MAX_BLOCK, i - j))
      if (length > bestLength) {
        bestLength = length
        bestEarlier = j
      }
    }
    if (bestLength < DUPLICATE_MIN_BLOCK) continue
    for (let k = 0; k < bestLength; k++) dropped[indices[i + k]] = true
    report.blocks.push({
      startSeq: lines[indices[i]].seq,
      length: bestLength,
      similarToSeq: lines[indices[bestEarlier]].seq
    })
    i += bestLength - 1
  }
}

/** 丢弃重复块并重新连续编号 seq（transcripts 表有 UNIQUE(paper_id, seq)） */
export function dedupeTranscript(lines: ParsedTranscriptLine[]): {
  lines: ParsedTranscriptLine[]
  report: DedupeReport
} {
  const report: DedupeReport = { removed: 0, blocks: [] }
  const dropped = new Array<boolean>(lines.length).fill(false)

  // 只在同一 Section 内比对：不同 Section 的短句重合（"Yes." "Thank you."）不算重复
  const bySection = new Map<string, number[]>()
  lines.forEach((line, index) => {
    const key = line.section ?? '-'
    const bucket = bySection.get(key)
    if (bucket === undefined) bySection.set(key, [index])
    else bucket.push(index)
  })
  for (const indices of bySection.values()) dedupeSection(lines, indices, dropped, report)

  const kept = lines
    .filter((_, index) => !dropped[index])
    .map((line, index) => ({ ...line, seq: index + 1 }))
  report.removed = lines.length - kept.length
  return { lines: kept, report }
}

export interface ParsedTranscript {
  lines: ParsedTranscriptLine[]
  dedupe: DedupeReport
}

function joinParagraphLines(parts: string[]): string {
  let out = ''
  for (const raw of parts) {
    const part = raw.trim()
    if (part === '') continue
    if (out === '') {
      out = part
      continue
    }
    // PDF 折行时复合词连字符在行尾（如 `part-\ntime` / `4-foot-\nlong`），直接拼接不插空格
    if (/[A-Za-z0-9]-$/.test(out) && /^[A-Za-z0-9]/.test(part)) {
      out += part
    } else {
      out += ` ${part}`
    }
  }
  return out
}

export function parseTranscript(text: string): ParsedTranscript {
  const lines = text.split(/\r?\n/)
  const useLetterSpeakers = /^(?:A|B)\s*[:：]/m.test(text)
  const leadingSpeakerPattern = useLetterSpeakers
    ? new RegExp(`${LEADING_SPEAKER_WORD.source}|${LEADING_SPEAKER_LETTER.source}`)
    : LEADING_SPEAKER_WORD
  const result: ParsedTranscriptLine[] = []
  let section: SectionCode | null = null
  let paragraphLines: string[] = []

  const flushParagraph = (): void => {
    if (paragraphLines.length === 0) return
    const joined = cutAtInlineQuestion(joinParagraphLines(paragraphLines)).trim()
    paragraphLines = []
    if (joined === '') return

    for (const segment of splitSpeakers(joined, useLetterSpeakers)) {
      const glued = GLUED_QUESTION_MARK.exec(segment.text)
      const clean = glued === null ? segment.text : segment.text.slice(glued[0].length)
      if (clean === '' || QUESTION_TEXT.test(clean)) continue
      for (const sentence of normalizeSentences(clean)) {
        result.push({
          seq: result.length + 1,
          section,
          speaker: segment.speaker,
          textEn: sentence,
          startMs: null,
          endMs: null,
          questionId: null
        })
      }
    }
  }

  for (const raw of lines) {
    const line = raw.trimEnd()
    if (line.trim() === '') {
      flushParagraph()
      continue
    }

    // Section 头要先于注释行判断，`## Section A` 既是标题也是注释
    let body = line
    const sectionMatch = SECTION_HEADER.exec(body)
    if (sectionMatch) {
      flushParagraph()
      section = sectionMatch[1].toUpperCase() as SectionCode
      body = body.slice(sectionMatch[0].length)
      if (body.trim() === '') continue
    }

    if (META_LINE.test(body) || JS_OBJECT_LINE.test(body) || PUNCT_ONLY_LINE.test(body)) {
      flushParagraph()
      continue
    }

    const latinChars = (body.match(/[A-Za-z]/g) ?? []).length
    const cjkChars = (body.match(/[\u4e00-\u9fff]/g) ?? []).length
    // 中文占主导的行是页面标题/公众号文案，不是听力正文
    if (latinChars < 2 || (cjkChars > 0 && cjkChars * 2 > latinChars)) {
      flushParagraph()
      continue
    }

    if (QUESTION_TEXT.test(body)) {
      flushParagraph()
      continue
    }

    const subMatch = SUBSECTION_HEADER.exec(body)
    if (subMatch) {
      flushParagraph()
      section = sectionOfSubsection(subMatch[1] ?? subMatch[2] ?? '')
      body = body.slice(subMatch[0].length)
      // 只剩标题残留（`(mjch)` 之类）则整行丢弃
      if (wordCount(body) < 3) continue
    }

    const trimmed = body.trim()
    if (leadingSpeakerPattern.test(trimmed)) {
      flushParagraph()
    }
    paragraphLines.push(trimmed)
  }

  flushParagraph()

  const deduped = dedupeTranscript(result)
  return { lines: deduped.lines, dedupe: deduped.report }
}
