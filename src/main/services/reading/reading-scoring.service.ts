import type { ReadingSectionCode } from '../../../shared/types/domain'

/** 四六级官方阅读单题分值权重：Section A = 3.55, Section B = 7.1, Section C = 14.2（满分 248.5） */
export const READING_SECTION_WEIGHTS: Record<ReadingSectionCode, number> = {
  A: 3.55,
  B: 7.1,
  C1: 14.2,
  C2: 14.2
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

function round1(val: number): number {
  return Math.round(val * 10) / 10
}

export function calculateReadingScore(items: ReadingScoreItemInput[]): ReadingScoreBreakdown {
  const buckets: Record<
    ReadingSectionCode,
    { total: number; correct: number; earned: number; max: number }
  > = {
    A: { total: 0, correct: 0, earned: 0, max: 0 },
    B: { total: 0, correct: 0, earned: 0, max: 0 },
    C1: { total: 0, correct: 0, earned: 0, max: 0 },
    C2: { total: 0, correct: 0, earned: 0, max: 0 }
  }

  let totalCount = 0
  let correctCount = 0
  let totalEarned = 0
  let totalMax = 0

  for (const item of items) {
    const w = READING_SECTION_WEIGHTS[item.sectionCode]
    const b = buckets[item.sectionCode]
    b.total += 1
    b.max += w
    totalCount += 1
    totalMax += w
    if (item.isCorrect) {
      b.correct += 1
      b.earned += w
      correctCount += 1
      totalEarned += w
    }
  }

  const order: ReadingSectionCode[] = ['A', 'B', 'C1', 'C2']
  const sectionStats = order
    .filter((code) => buckets[code].total > 0)
    .map((code) => ({
      code,
      total: buckets[code].total,
      correct: buckets[code].correct,
      earnedScore: round1(buckets[code].earned),
      maxScore: round1(buckets[code].max)
    }))

  return {
    totalCount,
    correctCount,
    scaledScore: round1(totalEarned),
    maxScaledScore: round1(totalMax),
    sectionStats
  }
}
