/**
 * questions.txt 解析（docs/06 §5）
 *
 * 素材事实：CET-6 听力题干由音频朗读，试卷只印 A–D 选项，因此题库文件里题号后面
 * 要么为空、要么是 `[听力原题]` 之类占位符。**没有题干不是解析失败**，stem 恒为 null。
 */
import type { QuestionType, SectionCode } from '../../src/shared/types/domain'

export type OptionLabel = 'A' | 'B' | 'C' | 'D'

export interface ParsedOption {
  label: OptionLabel
  content: string
}

export interface ParsedQuestion {
  qNo: number
  section: SectionCode
  type: QuestionType
  /** 素材不含题干，恒为 null */
  stem: string | null
  stemSource: string | null
  options: ParsedOption[]
  /** 题号所在行号（1 起），用于定位解析错误 */
  lineNo: number
}

/** `## Section A (长对话)` / `Section B` / `### section c` 都认 */
const SECTION_HEADER = /^\s*#*\s*Section\s+([ABC])\b/i
/** 题号行：`1.` / `12、` / `3．`，第二组允许为空 */
const QUESTION_LINE = /^\s*(\d{1,2})\s*[.、．]\s*(.*)$/
/** 选项行：`A)` / `B.` / `C）` / `D、` */
const OPTION_LINE = /^\s*([A-D])\s*[)）.、]\s*(.+)$/
const COMMENT_LINE = /^\s*#/
/** `## Answer Key` 之后是答案区，不属于题目区 */
const ANSWER_KEY_HEADER = /^\s*#*\s*Answer\s+Key\b/i

/**
 * 匹配试卷排版误粘在选项末尾的题干引导语、分大题指令或答题卡提示。
 *
 * CET6 听力试卷各节之间会印有题干引导语，如：
 *   "Questions 5 to 8 are based on the conversation you have just heard."
 *   "Passage Two Questions 12 to 15 are based on the passage you have just heard."
 *   "Section B Directions: In this section..."
 *   "Part II Reading Comprehension (40 minutes)..."
 * OCR 扫描转录时常直接拼在上一题 D 选项的同一行。
 */
const STEM_OR_DIRECTION_TAIL = new RegExp(
  '\\s*(?:' +
    '(?:(?:Passage|Recording|Conversation)\\s+(?:One|Two|Three|Four|\\d+)\\s+)?[\'"`‘“]?\\s*Questions?\\s+\\d+(?:\\s*(?:to|and|-)\\s*\\d+)?\\s+(?:are|is)\\s+based\\s+on\\b.*' +
    '|' +
    '(?:Section\\s+[ABC]|Part\\s+[IVXLCDM\\d]+)\\s+(?:Directions|Reading\\s+Comprehension)\\b.*' +
    '|' +
    'Part\\s+[IVXLCDM\\d]+\\s+Reading\\s+Comprehension\\b.*' +
    '|' +
    '\\.?\\s*Then\\s+mark\\s+the\\s+corresponding\\s+letter\\s+on\\s+Answer\\s+Sheet\\b.*' +
    ')',
  'i'
)

/**
 * 清洗选项内容，去除混入其中的题干导语或分卷指令。
 */
export function cleanOptionContent(content: string): string {
  let cleaned = content.replace(STEM_OR_DIRECTION_TAIL, '').trimEnd()
  // 截断误粘连的听力原文/题序正文（如 `...charity. 1 In less than a month...`）
  const tailLeak = /^(.{2,160}?[.?!])\s+1\s+[A-Z]/.exec(cleaned)
  if (tailLeak) {
    cleaned = tailLeak[1].trim()
  }
  return cleaned
}

const TYPE_BY_SECTION: Record<SectionCode, QuestionType> = {
  A: 'long_conversation',
  B: 'passage',
  C: 'lecture'
}

export const TOTAL_QUESTIONS = 25

/** 按题号推断 Section 归属：
 * CET6: 1–8 = A，9–15 = B，16–25 = C
 * CET4: 1–7 = A，8–15 = B，16–25 = C
 */
export function sectionOf(qNo: number, level: 'CET4' | 'CET6' = 'CET6'): SectionCode {
  if (level === 'CET4') {
    if (qNo <= 7) return 'A'
    if (qNo <= 15) return 'B'
    return 'C'
  }
  if (qNo <= 8) return 'A'
  if (qNo <= 15) return 'B'
  return 'C'
}

export function typeOf(section: SectionCode, level: 'CET4' | 'CET6' = 'CET6'): QuestionType {
  if (level === 'CET4') {
    if (section === 'A') return 'news'
    if (section === 'B') return 'long_conversation'
    return 'passage'
  }
  return TYPE_BY_SECTION[section]
}

function fail(sourcePath: string, lineNo: number, message: string): never {
  throw new Error(`${sourcePath}:${lineNo} ${message}`)
}

export function parseQuestions(
  text: string,
  sourcePath: string,
  level: 'CET4' | 'CET6' = 'CET6'
): ParsedQuestion[] {
  const lines = text.split(/\r?\n/)
  const byNo = new Map<number, ParsedQuestion>()
  /** 文件里显式声明的 Section，以其为准，但要与题号推断结果交叉校验 */
  let explicitSection: SectionCode | null = null
  let current: ParsedQuestion | null = null

  for (let i = 0; i < lines.length; i++) {
    const lineNo = i + 1
    const line = lines[i].trimEnd()

    if (ANSWER_KEY_HEADER.test(line)) break

    const sectionMatch = SECTION_HEADER.exec(line)
    if (sectionMatch) {
      explicitSection = sectionMatch[1].toUpperCase() as SectionCode
      current = null
      continue
    }

    if (line.trim() === '' || COMMENT_LINE.test(line)) continue

    const qMatch = QUESTION_LINE.exec(line)
    if (qMatch) {
      const qNo = Number(qMatch[1])
      if (qNo > TOTAL_QUESTIONS) {
        fail(sourcePath, lineNo, `题号 ${qNo} 超出 1–${TOTAL_QUESTIONS} 范围`)
      }

      const section = sectionOf(qNo, level)
      if (explicitSection !== null && explicitSection !== section) {
        fail(
          sourcePath,
          lineNo,
          `Section 归属冲突：第 ${qNo} 题按题号属 Section ${section}，但当前显式 Section 为 ${explicitSection}`
        )
      }

      const previous = byNo.get(qNo)
      if (previous !== undefined) {
        fail(sourcePath, lineNo, `题号 ${qNo} 重复出现（首次出现在第 ${previous.lineNo} 行）`)
      }

      const rawStem = qMatch[2].trim()
      const stem = rawStem && !rawStem.includes('听力原题') ? rawStem : null
      const stemSource = stem ? ('printed' as const) : null

      current = {
        qNo,
        section,
        type: typeOf(section, level),
        stem,
        stemSource,
        options: [],
        lineNo
      }
      byNo.set(qNo, current)
      continue
    }

    const oMatch = OPTION_LINE.exec(line)
    if (oMatch) {
      if (current === null) {
        fail(sourcePath, lineNo, '选项行出现在任何题号之前')
      }
      const label = oMatch[1] as OptionLabel
      if (current.options.some((o) => o.label === label)) {
        fail(sourcePath, lineNo, `第 ${current.qNo} 题选项 ${label} 重复出现`)
      }
      current.options.push({ label, content: cleanOptionContent(oMatch[2].trim()) })
      continue
    }

    // 其余为结构行（Conversation One / Questions 1 to 4 are based on ... 等），忽略
  }

  if (byNo.size === 0) {
    fail(sourcePath, 1, '未解析到任何题目')
  }

  // 题号必须构成 1..N 的连续序列。个别题库里题块顺序被打乱（2020-12 set1 的第 2 题
  // 就排在第 6 题之后），内容完整，按题号重排即可，不影响答案对齐；缺号才是真错误。
  const questions = [...byNo.values()].sort((a, b) => a.qNo - b.qNo)
  const missing: number[] = []
  for (let qNo = 1; qNo <= questions.length; qNo++) {
    if (!byNo.has(qNo)) missing.push(qNo)
  }
  if (missing.length > 0) {
    fail(sourcePath, questions[0].lineNo, `题号不连续，缺少 ${missing.join(',')}`)
  }

  for (const q of questions) {
    if (q.options.length !== 4) {
      fail(sourcePath, q.lineNo, `第 ${q.qNo} 题只有 ${q.options.length} 个选项（应为 4 个）`)
    }
    const labels = q.options.map((o) => o.label).join('')
    if (labels !== 'ABCD') {
      fail(sourcePath, q.lineNo, `第 ${q.qNo} 题选项标签异常：${labels}（应为 ABCD）`)
    }
  }

  return questions
}
