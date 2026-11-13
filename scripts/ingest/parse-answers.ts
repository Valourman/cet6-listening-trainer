/**
 * answers.txt 解析
 *
 * 素材里的答案写法五花八门，实测出现过：
 *   `1C 2A 3B ...`（最紧凑，无分隔符）
 *   `1. B` / `1、B` / `1．B` / `1-B` / `1 B` / `01. B`
 *   `1-5 BCDAB`（区间 + 连写）
 *   `1. A) He has distinguished himself in foreign service.`（带选项文本）
 */

export type AnswerLabel = 'A' | 'B' | 'C' | 'D'

export const ANSWER_LABELS: readonly AnswerLabel[] = ['A', 'B', 'C', 'D']
export const TOTAL_ANSWERS = 25

interface AnswerEntry {
  qNo: number
  label: string
}

/** 区间连写：`1-5 BCDAB` / `9～15 DCBADCB` */
const RANGE_ENTRY = /(\d{1,2})\s*[-–—－~～]\s*(\d{1,2})\s*[:：.、]?\s*([A-Z]{2,})\b/g
/** 单题：`1C` / `1. C` / `01、C` / `1-C` / `1．C` */
const SINGLE_ENTRY = /(\d{1,2})\s*[.、．)）:：\-–—－]?\s*([A-Z])(?![A-Za-z])/g
/** 注释与元信息行，不参与解析 */
const IGNORED_LINE = /^\s*(?:#|>|Source:|Collected:|Note:)/i

function isAnswerLabel(value: string): value is AnswerLabel {
  return value === 'A' || value === 'B' || value === 'C' || value === 'D'
}

function collect(text: string): AnswerEntry[] {
  const entries: AnswerEntry[] = []
  const lines = text.split(/\r?\n/)
  // 注释/元信息行先抹掉，避免 `# source: ...` 里的数字被误当成题号
  const body = lines.map((line) => (IGNORED_LINE.test(line) ? '' : line)).join('\n')

  // 先吃掉区间连写，再用空格替换，防止 `1-5 BCDAB` 被单题规则重复解析
  const rest = body.replace(
    RANGE_ENTRY,
    (whole, fromRaw: string, toRaw: string, letters: string) => {
      const from = Number(fromRaw)
      const to = Number(toRaw)
      if (to < from || letters.length !== to - from + 1) return whole
      for (let i = 0; i < letters.length; i++) {
        entries.push({ qNo: from + i, label: letters[i] })
      }
      return ' '.repeat(whole.length)
    }
  )

  for (const match of rest.matchAll(SINGLE_ENTRY)) {
    entries.push({ qNo: Number(match[1]), label: match[2] })
  }

  return entries
}

export function parseAnswers(text: string): Map<number, AnswerLabel> {
  const entries = collect(text)
  const answers = new Map<number, AnswerLabel>()
  const conflicts: string[] = []

  for (const entry of entries) {
    if (!isAnswerLabel(entry.label)) {
      conflicts.push(`第 ${entry.qNo} 题 = ${entry.label}`)
      continue
    }
    const seen = answers.get(entry.qNo)
    if (seen !== undefined && seen !== entry.label) {
      conflicts.push(`第 ${entry.qNo} 题重复且不一致（${seen} / ${entry.label}）`)
      continue
    }
    answers.set(entry.qNo, entry.label)
  }

  if (conflicts.length > 0) {
    throw new Error(`答案标签非法：${conflicts.join('；')}（只允许 A/B/C/D）`)
  }

  const missing: number[] = []
  for (let qNo = 1; qNo <= TOTAL_ANSWERS; qNo++) {
    if (!answers.has(qNo)) missing.push(qNo)
  }
  const extra = [...answers.keys()].filter((qNo) => qNo < 1 || qNo > TOTAL_ANSWERS)

  if (missing.length > 0 || extra.length > 0) {
    const parts: string[] = []
    if (missing.length > 0) parts.push(`缺少题号 ${missing.join(',')}`)
    if (extra.length > 0) parts.push(`题号越界 ${extra.join(',')}`)
    throw new Error(
      `答案数量不是 ${TOTAL_ANSWERS} 条（解析到 ${answers.size} 条）：${parts.join('；')}`
    )
  }

  return answers
}
