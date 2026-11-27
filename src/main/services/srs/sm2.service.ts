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

/**
 * SuperMemo SM-2 间隔重复核心算法。
 *
 * @param params 当前记忆状态（reps: 连续答对次数, intervalDays: 当前间隔天数, easeFactor: 难度因子）
 * @param rating 用户自评（0~5 分：0 完全无印象，3 勉强回忆，5 秒答）
 */
export function calculateSm2(params: Sm2Params, rating: number, now: Date = new Date()): Sm2Result {
  const { reps, intervalDays, easeFactor } = params
  let newReps = reps
  let newInterval = intervalDays
  let newEase = easeFactor

  const clampedRating = Math.max(0, Math.min(5, Math.round(rating)))

  // 评分 >= 3 为回忆成功，递增间隔；< 3 归零重学
  if (clampedRating >= 3) {
    if (newReps === 0) {
      newInterval = 1
    } else if (newReps === 1) {
      newInterval = 6
    } else {
      newInterval = Math.max(1, Math.round(newInterval * newEase))
    }
    newReps += 1
  } else {
    newReps = 0
    newInterval = 1
  }

  // 经典 SM-2 难度因子迭代公式
  newEase = newEase + (0.1 - (5 - clampedRating) * (0.08 + (5 - clampedRating) * 0.02))
  if (newEase < 1.3) newEase = 1.3
  if (newEase > 3.0) newEase = 3.0

  // 计算到期时间 ISO
  const dueTime = now.getTime() + newInterval * 24 * 60 * 60 * 1000
  const dueAt = new Date(dueTime).toISOString()

  return {
    reps: newReps,
    intervalDays: newInterval,
    easeFactor: Math.round(newEase * 100) / 100,
    dueAt
  }
}
