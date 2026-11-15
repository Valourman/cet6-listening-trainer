import { describe, expect, it } from 'vitest'
import { calculateSm2 } from '../src/main/services/srs/sm2.service'

describe('SM-2 记忆算法单元测试', () => {
  it('首次记忆评分为 4：间隔为 1 天，reps 变为 1', () => {
    const res = calculateSm2({ reps: 0, intervalDays: 0, easeFactor: 2.5 }, 4)
    expect(res.reps).toBe(1)
    expect(res.intervalDays).toBe(1)
    expect(res.easeFactor).toBe(2.5) // 5-4 = 1, delta = 0.1 - (0.08+0.02) = 0
  })

  it('连续第二次评分为 5：间隔为 6 天，reps 变为 2，easeFactor 增加', () => {
    const res = calculateSm2({ reps: 1, intervalDays: 1, easeFactor: 2.5 }, 5)
    expect(res.reps).toBe(2)
    expect(res.intervalDays).toBe(6)
    expect(res.easeFactor).toBeGreaterThan(2.5)
  })

  it('第三次评分为 4：间隔按 interval * easeFactor 递增', () => {
    const res = calculateSm2({ reps: 2, intervalDays: 6, easeFactor: 2.6 }, 4)
    expect(res.reps).toBe(3)
    expect(res.intervalDays).toBe(16) // 6 * 2.6 = 15.6 -> 16
  })

  it('若评分为 1（遗忘）：reps 归零，间隔重置为 1 天，easeFactor 扣减', () => {
    const res = calculateSm2({ reps: 3, intervalDays: 16, easeFactor: 2.6 }, 1)
    expect(res.reps).toBe(0)
    expect(res.intervalDays).toBe(1)
    expect(res.easeFactor).toBeLessThan(2.6)
  })

  it('easeFactor 下限不低于 1.3，上限不超过 3.0', () => {
    let state = { reps: 0, intervalDays: 1, easeFactor: 1.35 }
    for (let i = 0; i < 5; i++) {
      state = calculateSm2(state, 0)
    }
    expect(state.easeFactor).toBe(1.3)

    let highState = { reps: 0, intervalDays: 1, easeFactor: 2.95 }
    for (let i = 0; i < 5; i++) {
      highState = calculateSm2(highState, 5)
    }
    expect(highState.easeFactor).toBe(3.0)
  })
})
