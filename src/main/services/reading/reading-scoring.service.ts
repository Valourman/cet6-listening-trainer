import type { ReadingSectionCode } from '../../../shared/types/domain'

/** 四六级官方阅读单题分值权重：Section A = 3.55, Section B = 7.1, Section C = 14.2（满分 248.5） */
export const READING_SECTION_WEIGHTS: Record<ReadingSectionCode, number> = {
  A: 3.55,
  B: 7.1,
  C1: 14.2,
  C2: 14.2
}

/** 整型百分分值（单位：0.01 分），避免 3.55 * 3 = 10.649999999999999 浮点舍入偏差 */
const READING_SECTION_WEIGHT_CENTIS: Record<ReadingSectionCode, number> = {
  A: 355,
  B: 710,
  C1: 1420,
  C2: 1420
}

export function getReadingQuestionWeight(sectionCode: ReadingSectionCode): number {
  return READING_SECTION_WEIGHTS[sectionCode]
}

export function sectionCodeFromQNo(qNo: number): ReadingSectionCode {
  if (qNo >= 26 && qNo <= 35) return 'A'
  if (qNo >= 36 && qNo <= 45) return 'B'
  if (qNo >= 46 && qNo <= 50) return 'C1'
  return 'C2'
}

export interface ReadingScoreItemInput {
  sectionCode: ReadingSectionCode
  isCorrect: boolean
}

export interface ReadingScoreBreakdown {
  totalCount: number
  correctCount: number
  scaledScore: number
  maxScaledScore: number
  sectionStats: {
    code: ReadingSectionCode
    total: number
    correct: number
    earnedScore: number
    maxScore: number
  }[]
}

/** 将整型百分分值（0.01 分）精确四舍五入到 1 位小数（例：1065 -> 10.7，24850 -> 248.5） */
function centisToRound1(centis: number): number {
  return Math.floor((centis + 5) / 10) / 10
}

export function calculateReadingScore(items: ReadingScoreItemInput[]): ReadingScoreBreakdown {
  const buckets: Record<
    ReadingSectionCode,
    { total: number; correct: number; earnedCentis: number; maxCentis: number }
  > = {
    A: { total: 0, correct: 0, earnedCentis: 0, maxCentis: 0 },
    B: { total: 0, correct: 0, earnedCentis: 0, maxCentis: 0 },
    C1: { total: 0, correct: 0, earnedCentis: 0, maxCentis: 0 },
    C2: { total: 0, correct: 0, earnedCentis: 0, maxCentis: 0 }
  }

  let totalCount = 0
  let correctCount = 0
  let totalEarnedCentis = 0
  let totalMaxCentis = 0

  for (const item of items) {
    const wCentis = READING_SECTION_WEIGHT_CENTIS[item.sectionCode]
    const b = buckets[item.sectionCode]
    b.total += 1
    b.maxCentis += wCentis
    totalCount += 1
    totalMaxCentis += wCentis
    if (item.isCorrect) {
      b.correct += 1
      b.earnedCentis += wCentis
      correctCount += 1
      totalEarnedCentis += wCentis
    }
  }

  const order: ReadingSectionCode[] = ['A', 'B', 'C1', 'C2']
  const sectionStats = order
    .filter((code) => buckets[code].total > 0)
    .map((code) => ({
      code,
      total: buckets[code].total,
      correct: buckets[code].correct,
      earnedScore: centisToRound1(buckets[code].earnedCentis),
      maxScore: centisToRound1(buckets[code].maxCentis)
    }))

  return {
    totalCount,
    correctCount,
    scaledScore: centisToRound1(totalEarnedCentis),
    maxScaledScore: centisToRound1(totalMaxCentis),
    sectionStats
  }
}
