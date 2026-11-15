import { describe, expect, it } from 'vitest'
import {
  composeDrill,
  type CandidateItem,
  type DrillFilter
} from '../src/main/services/drill/compose.service'

describe('自适应组卷算法 composeDrill', () => {
  const baseCandidates: CandidateItem[] = [
    {
      questionId: 1,
      mastered: 0,
      wrongCount: 5,
      lastWrongAt: '2026-06-10T10:00:00.000Z',
      tags: ['长难句', '转折词'],
      section: 'A',
      type: 'long_conversation'
    },
    {
      questionId: 2,
      mastered: 0,
      wrongCount: 3,
      lastWrongAt: '2026-06-11T10:00:00.000Z',
      tags: ['数字信息'],
      section: 'A',
      type: 'long_conversation'
    },
    {
      questionId: 3,
      mastered: 0,
      wrongCount: 3,
      lastWrongAt: '2026-06-12T10:00:00.000Z', // 相同 wrongCount，时间更近，应排在 2 前面
      tags: ['长难句'],
      section: 'B',
      type: 'passage'
    },
    {
      questionId: 4,
      mastered: 1,
      wrongCount: 8,
      lastWrongAt: '2026-06-15T10:00:00.000Z',
      tags: ['同义替换'],
      section: 'C',
      type: 'lecture'
    },
    {
      questionId: 5,
      mastered: 2,
      wrongCount: 10,
      lastWrongAt: '2026-06-14T10:00:00.000Z',
      tags: ['转折词'],
      section: 'A',
      type: 'long_conversation'
    },
    {
      questionId: 6,
      mastered: 0,
      wrongCount: 1,
      lastWrongAt: '2026-06-01T10:00:00.000Z',
      tags: ['长难句'],
      section: 'B',
      type: 'passage'
    },
    {
      questionId: 7,
      mastered: 0,
      wrongCount: 1,
      lastWrongAt: '2026-06-02T10:00:00.000Z',
      tags: ['语气态度'],
      section: 'C',
      type: 'lecture'
    }
  ]

  it('标签过滤：命中任一标签即可，非目标标签排除', () => {
    const filter: DrillFilter = {
      tags: ['数字信息', '语气态度'],
      count: 5
    }
    const result = composeDrill(baseCandidates, filter, 'session_1')
    const ids = result.map((r) => r.questionId)
    // 只有 2 和 7 含有这两个标签之一
    expect(ids).toContain(2)
    expect(ids).toContain(7)
    expect(ids).not.toContain(1)
    expect(ids).not.toContain(3)
  })

  it('Section 与 Type 过滤有效', () => {
    const filter: DrillFilter = {
      sections: ['B'],
      types: ['passage'],
      count: 5
    }
    const result = composeDrill(baseCandidates, filter, 'session_1')
    expect(result.every((r) => r.section === 'B' && r.type === 'passage')).toBe(true)
  })

  it('基础排序优先级：mastered 升序优先，然后 wrongCount 降序，然后 lastWrongAt 降序', () => {
    // 选出前 3 名，前 3 名不参与洗牌
    const filter: DrillFilter = {
      count: 3
    }
    const result = composeDrill(baseCandidates, filter, 'session_1')
    expect(result).toHaveLength(3)
    // 1: mastered=0, wrongCount=5 (最高错次且未掌握)
    expect(result[0].questionId).toBe(1)
    // 3 和 2: 都是 mastered=0, wrongCount=3，但 3 的 lastWrongAt (06-12) 比 2 (06-11) 更近
    expect(result[1].questionId).toBe(3)
    expect(result[2].questionId).toBe(2)
  })

  it('确定性洗牌：前 3 名固定，第 4 名及以后在相同 sessionId 下顺序完全一致，不同 sessionId 打乱', () => {
    // 构造超过 6 题的候选
    const candidates: CandidateItem[] = Array.from({ length: 10 }, (_, i) => ({
      questionId: i + 1,
      mastered: 0,
      wrongCount: 10 - i, // 错次依次递减：1 错10，2 错9，3 错8，4 错7...
      lastWrongAt: '2026-06-01T10:00:00.000Z',
      tags: [],
      section: 'A',
      type: 'long_conversation'
    }))

    const filter: DrillFilter = { count: 8 }
    const resA1 = composeDrill(candidates, filter, 'fixed_session_xyz')
    const resA2 = composeDrill(candidates, filter, 'fixed_session_xyz')

    // 相同 session 完全幂等
    expect(resA1.map((r) => r.questionId)).toEqual(resA2.map((r) => r.questionId))

    // 前 3 名固定为 1, 2, 3
    expect(resA1.slice(0, 3).map((r) => r.questionId)).toEqual([1, 2, 3])

    // 第 4 题及以后是打乱的确定性集合
    const restIds = resA1.slice(3).map((r) => r.questionId)
    expect(restIds).toHaveLength(5)
    // 全部属于 4~10 题
    expect(restIds.every((id) => id >= 4 && id <= 10)).toBe(true)

    // 不同 sessionId 洗牌序列产生变化
    const resB = composeDrill(candidates, filter, 'different_session_12345')
    expect(resB.slice(0, 3).map((r) => r.questionId)).toEqual([1, 2, 3])
    // 后面打乱大概率不同
    expect(resA1.map((r) => r.questionId)).not.toEqual(resB.map((r) => r.questionId))
  })

  it('候选不足 count 时自动放宽 mastered 条件，仍不足则返回实际数量，不报错', () => {
    // baseCandidates 里 mastered: [0] 只有 5 道题 (1, 2, 3, 6, 7)
    // 若要求 6 题，但指定 mastered: [0]，应自动放宽包含 mastered 1 和 2 的题
    const filter: DrillFilter = {
      mastered: [0],
      count: 6
    }
    const result = composeDrill(baseCandidates, filter, 'session_relax')
    expect(result).toHaveLength(6)
    // 包含 mastered 0 的 5 题，以及放宽后进来的第 6 题
    const count0 = result.filter((r) => r.mastered === 0).length
    expect(count0).toBe(5)

    // 若要求 20 题，实际候选只有 7 题，返回全部 7 题不报错
    const filterMax: DrillFilter = {
      count: 20
    }
    const resultMax = composeDrill(baseCandidates, filterMax, 'session_max')
    expect(resultMax).toHaveLength(7)
  })
})
