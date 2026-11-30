/**
 * 评分引擎：纯函数，无副作用，不读写数据库、不依赖 Electron，可直接单测。
 *
 * 转换分口径（见 docs/01 技术架构 §5）：
 *   scaledScore = round(correctCount / 25 * 248.5, 1)
 *
 * ⚠️ 诚实说明：CET-6 官方报道分采用**常模正态转换**，公式未公开且依赖当年考生分布；
 * 本模块使用的是**线性近似**，只能用于观察自身趋势与同卷横向对比，
 * 不等同于真实考试成绩。UI 呈现时必须标注「估算分」。
 */

import type { AttemptResultItem, SectionCode, SubmitAnswer } from '@shared/types/domain'

/** 听力全卷题量 */
const FULL_QUESTION_COUNT = 25
/** 听力全卷满分（占全卷 35%） */
const FULL_SCORE = 248.5
/** 分项统计固定输出顺序 */
const SECTION_CODES: readonly SectionCode[] = ['A', 'B', 'C'] as const

export interface ScoringInput {
  questions: { id: number; qNo: number; section: SectionCode; answerLabel: string }[]
  answers: SubmitAnswer[]
}

export interface ScoringOutput {
  totalCount: number
  correctCount: number
  scaledScore: number
  sectionStats: { code: SectionCode; total: number; correct: number }[]
  items: AttemptResultItem[]
}

/**
 * 判分。
 *
 * - `totalCount` 取题目数而非作答数，未作答的题同样计入总题数
 * - 未作答（`selectedLabel === null`）一律计错
 * - `answers` 中不存在的 questionId 直接忽略（脏数据容错，不抛错）
 * - `questions` 中缺失作答的题补一条 `selectedLabel = null` 的结果项
 * - `items` 按 qNo 升序；`sectionStats` 恒为 A/B/C 三项
 */
export function scoreAttempt(input: ScoringInput): ScoringOutput {
  const answerMap = new Map<number, SubmitAnswer>()
  for (const answer of input.answers) {
    answerMap.set(answer.questionId, answer)
  }

  const sectionStats = SECTION_CODES.map((code) => ({ code, total: 0, correct: 0 }))
  const items: AttemptResultItem[] = []
  let correctCount = 0

  const ordered = [...input.questions].sort((a, b) => a.qNo - b.qNo)

  for (const question of ordered) {
    const answered = answerMap.get(question.id)
    const rawSelected = answered?.selectedLabel ?? null
    const trimmedSelected = rawSelected !== null ? rawSelected.trim().toUpperCase() : null
    const selectedLabel = trimmedSelected && trimmedSelected.length > 0 ? trimmedSelected : null
    const normalizedAnswer = question.answerLabel.trim().toUpperCase()
    const isCorrect = selectedLabel !== null && selectedLabel === normalizedAnswer

    if (isCorrect) correctCount += 1

    const stat = sectionStats.find((s) => s.code === question.section)
    if (stat) {
      stat.total += 1
      if (isCorrect) stat.correct += 1
    }

    items.push({
      questionId: question.id,
      qNo: question.qNo,
      selectedLabel,
      answerLabel: normalizedAnswer,
      isCorrect,
      explanation: null
    })
  }

  const totalCount = input.questions.length
  return {
    totalCount,
    correctCount,
    scaledScore: toScaledScore(correctCount, totalCount),
    sectionStats,
    items
  }
}

/** 线性近似换算，保留 1 位小数（不用 toFixed，避免返回字符串）；按实际题数/25 题防超 248.5 溢出 */
function toScaledScore(correctCount: number, totalCount: number): number {
  if (totalCount <= 0 || correctCount <= 0) return 0
  const denominator = Math.max(FULL_QUESTION_COUNT, totalCount)
  const raw = (correctCount / denominator) * FULL_SCORE
  return Math.min(FULL_SCORE, Math.max(0, Math.round(raw * 10) / 10))
}
