/**
 * transcript.txt 解析（docs/06 §4 分句规则）
 *
 * 职责边界：只做「说话人提取 + 分句」。时间戳由 `scripts/audio/*` 的比对任务负责，
 * 这里 startMs / endMs 恒为 null。
 *
 * 不做的事：不转小写、不删标点、不纠正 OCR 拼写错误。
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

/** 单句字符上限，超过按 , / ; 二次切分 */
export const MAX_SENTENCE_CHARS = 200
/** 少于该词数的句子与相邻句合并 */
export const MIN_SENTENCE_WORDS = 3

const SENTENCE_END = /(?<=[.!?])\s+(?=[A-Z"'(])/
/** 缩写里的点先用占位符挡住，避免被当句末 */
const ABBREVIATION = /\b(?:Mr|Mrs|Ms|Dr|Prof|St|Jr|Sr|etc|vs|No|e\.g|i\.e|a\.m|p\.m|U\.S)\./g
const DOT_PLACEHOLDER = '\u0000'

const SECTION_HEADER = /^\s*#*\s*Section\s+([ABC])\b/i
/** 小标题前缀，可能和正文同行（`Conversation One M: Hi Lily, ...`），也可能带中文前缀（`听力演讲1 ...`） */
const SUBSECTION_HEADER =
  /^[\u4e00-\u9fff\s]*?(长对话|短文|讲座|演讲)\s*\d*\s*|^[\u4e00-\u9fff\s]*?(Conversation|Passage|Recording|Lecture)\b\s*(?:One|Two|Three|Four|Five|\d)?\s*/i
const META_LINE = /^\s*(?:Source:|Collected:|Note:|▌|#|>|\|)/
/** 整段都是题干/答案（`Question 1: ...` / `Q1 What ...` / `A1 ...`），不属于原文 */
const QUESTION_TEXT = /^(?:Questions?\s*\d+|Q\s*\d+|A\s*\d+)\b/i
/** 题干标记与正文粘连：`Q8,But the arts have value.` → 去掉标记保留正文 */
const GLUED_QUESTION_MARK = /^Q\s*\d+\s*[,.]\s*/i
/** 正文里夹带题干标记（`... a bit later Q1: What did Sara think ...`），其后内容不是原文 */
const INLINE_QUESTION = /\s(?:Questions?\s*\d+|Q\s*\d+)\s*[:：.]/i
/** 微信文章残留的 JS 对象行 */
const JS_OBJECT_LINE = /^\s*[a-z_][a-z0-9_]*\s*:\s/
const PUNCT_ONLY_LINE = /^[\s{}()[\];,.'"*+=:<>|\\/&%@#~`^-]*$/

const SPEAKER_WORD = /(?:^|(?<=\s))(M|W|Man|Woman|Narrator)\s*[:：]/g
const SPEAKER_LETTER = /(?:^|(?<=\s))(A|B)\s*[:：]/g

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
  const fits = (base: string, extra: string): boolean => base.length + 1 + extra.length <= MAX_SENTENCE_CHARS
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
  const pattern = useLetterSpeakers ? new RegExp(`${SPEAKER_WORD.source}|${SPEAKER_LETTER.source}`, 'g') : SPEAKER_WORD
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

export function parseTranscript(text: string): ParsedTranscriptLine[] {
  const lines = text.split(/\r?\n/)
  const useLetterSpeakers = /^(?:A|B)\s*[:：]/m.test(text)
  const result: ParsedTranscriptLine[] = []
  let section: SectionCode | null = null

  for (const raw of lines) {
    const line = raw.trimEnd()
    if (line.trim() === '') continue

    // Section 头要先于注释行判断，`## Section A` 既是标题也是注释
    let body = line
    const sectionMatch = SECTION_HEADER.exec(body)
    if (sectionMatch) {
      section = sectionMatch[1].toUpperCase() as SectionCode
      body = body.slice(sectionMatch[0].length)
      if (body.trim() === '') continue
    }

    if (META_LINE.test(body)) continue
    if (JS_OBJECT_LINE.test(body)) continue
    if (PUNCT_ONLY_LINE.test(body)) continue

    const latinChars = (body.match(/[A-Za-z]/g) ?? []).length
    const cjkChars = (body.match(/[\u4e00-\u9fff]/g) ?? []).length
    // 中文占主导的行是页面标题/公众号文案，不是听力正文
    if (latinChars < 2 || (cjkChars > 0 && cjkChars * 2 > latinChars)) continue

    if (QUESTION_TEXT.test(body)) continue

    const subMatch = SUBSECTION_HEADER.exec(body)
    if (subMatch) {
      section = sectionOfSubsection(subMatch[1] ?? subMatch[2] ?? '')
      body = body.slice(subMatch[0].length)
      // 只剩标题残留（`(mjch)` 之类）则整行丢弃
      if (wordCount(body) < 3) continue
    }

    body = cutAtInlineQuestion(body).trim()
    if (body === '') continue

    for (const segment of splitSpeakers(body, useLetterSpeakers)) {
      const glued = GLUED_QUESTION_MARK.exec(segment.text)
      const text = glued === null ? segment.text : segment.text.slice(glued[0].length)
      if (text === '' || QUESTION_TEXT.test(text)) continue
      for (const sentence of normalizeSentences(text)) {
        result.push({
          seq: result.length + 1,
          section,
          speaker: segment.speaker,
          textEn: sentence,
          startMs: null,
          endMs: null,
          questionId: null,
        })
      }
    }
  }

  return result
}
