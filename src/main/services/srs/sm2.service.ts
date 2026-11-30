import { clampFinite, clampInt } from '../../utils/numbers'

export interface Sm2Params {
  reps: number
  intervalDays: number
  easeFactor: number
}

export interface Sm2Result {
  reps: number
  intervalDays: number
  easeFactor: number
  dueAt: string
}

/** 单次间隔上限 10 年（3650 天），防止多次高分迭代导致 Date 时间戳溢出 */
const MAX_INTERVAL_DAYS = 3650
const DAY_MS = 24 * 60 * 60 * 1000

/**
 * SuperMemo SM-2 间隔重复核心算法。
 *
 * @param params 当前记忆状态（reps: 连续答对次数, intervalDays: 当前间隔天数, easeFactor: 难度因子）
 * @param rating 用户自评（0~5 分：0 完全无印象，3 勉强回忆，5 秒答）
 */
export function calculateSm2(params: Sm2Params, rating: number, now: Date = new Date()): Sm2Result {
  let newReps = clampInt(params.reps, 0, 10_000, 0)
  let newInterval = clampInt(params.intervalDays, 0, MAX_INTERVAL_DAYS, 0)
  let newEase = clampFinite(params.easeFactor, 1.3, 3.0, 2.5)

  const clampedRating = clampInt(rating, 0, 5, 0)

  // 评分 >= 3 为回忆成功，递增间隔；< 3 归零重学
  if (clampedRating >= 3) {
    if (newReps === 0) {
      newInterval = 1
    } else if (newReps === 1) {
      newInterval = 6
    } else {
      newInterval = clampInt(newInterval * newEase, 1, MAX_INTERVAL_DAYS, 1)
    }
    newReps += 1
  } else {
    newReps = 0
    newInterval = 1
  }

  newInterval = clampInt(newInterval, 1, MAX_INTERVAL_DAYS, 1)

  // 经典 SM-2 难度因子迭代公式
  const delta = 0.1 - (5 - clampedRating) * (0.08 + (5 - clampedRating) * 0.02)
  newEase = clampFinite(newEase + delta, 1.3, 3.0, 2.5)

  // 计算到期时间 ISO
  const nowMs = now.getTime()
  const baseMs = Number.isFinite(nowMs) ? nowMs : Date.now()
  const dueAt = new Date(baseMs + newInterval * DAY_MS).toISOString()

  return {
    reps: newReps,
    intervalDays: newInterval,
    easeFactor: Math.round(newEase * 100) / 100,
    dueAt
  }
}
