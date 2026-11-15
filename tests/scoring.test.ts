import { describe, expect, it } from 'vitest'

import {
  scoreAttempt,
  type ScoringInput,
  type ScoringOutput
} from '../src/main/services/scoring.service'
import type { SectionCode, SubmitAnswer } from '../src/shared/types/domain'

type Label = 'A' | 'B' | 'C' | 'D'

interface TestQuestion {
  id: number
  qNo: number
  section: SectionCode
  answerLabel: string
}

/** Section A: 1-8，Section B: 9-15，Section C: 16-25 */
function sectionOf(qNo: number): SectionCode {
  if (qNo <= 8) return 'A'
  if (qNo <= 15) return 'B'
  return 'C'
}

/** 标准 25 题：题号 1-25，正确答案统一为 A，id = qNo * 100 */
function makeQuestions(count = 25): TestQuestion[] {
  return Array.from({ length: count }, (_, i) => {
    const qNo = i + 1
    return { id: qNo * 100, qNo, section: sectionOf(qNo), answerLabel: 'A' }
  })
}

/** 按题号生成作答；返回 null 表示未作答 */
function makeAnswers(
  questions: TestQuestion[],
  pick: (qNo: number) => Label | null
): SubmitAnswer[] {
  return questions.map((q) => ({
    questionId: q.id,
    selectedLabel: pick(q.qNo),
    timeSpentMs: 5000,
    flagged: false
  }))
}

function score(questions: TestQuestion[], answers: SubmitAnswer[]): ScoringOutput {
  const input: ScoringInput = { questions, answers }
  return scoreAttempt(input)
}

/** 正确题数 = 题号落在 [1, n] 内 */
const firstNCorrect =
  (n: number) =>
  (qNo: number): Label =>
    qNo <= n ? 'A' : 'B'

describe('scoreAttempt — 必测用例', () => {
  it('25 题全对：correctCount=25，scaledScore=248.5', () => {
    const questions = makeQuestions()
    const result = score(
      questions,
      makeAnswers(questions, () => 'A')
    )

    expect(result.totalCount).toBe(25)
    expect(result.correctCount).toBe(25)
    expect(result.scaledScore).toBe(248.5)
    expect(result.items.every((i) => i.isCorrect)).toBe(true)
  })

  it('25 题全错：correctCount=0，scaledScore=0', () => {
    const questions = makeQuestions()
    const result = score(
      questions,
      makeAnswers(questions, () => 'B')
    )

    expect(result.totalCount).toBe(25)
    expect(result.correctCount).toBe(0)
    expect(result.scaledScore).toBe(0)
    expect(result.items.every((i) => !i.isCorrect)).toBe(true)
  })

  it('13 题对：scaledScore=129.2（13/25*248.5=129.22 四舍五入）', () => {
    const questions = makeQuestions()
    const result = score(questions, makeAnswers(questions, firstNCorrect(13)))

    // 手算校验：13 / 25 * 248.5 = 129.22
    expect((13 / 25) * 248.5).toBeCloseTo(129.22, 10)
    expect(result.correctCount).toBe(13)
    expect(result.scaledScore).toBe(129.2)
    expect(result.scaledScore).not.toBe(129.3)
  })

  it('有 3 题未作答：计入 totalCount，isCorrect=false', () => {
    const questions = makeQuestions()
    const unanswered = new Set([5, 12, 20])
    const result = score(
      questions,
      makeAnswers(questions, (qNo) => (unanswered.has(qNo) ? null : 'A'))
    )

    expect(result.totalCount).toBe(25)
    expect(result.correctCount).toBe(22)

    for (const qNo of unanswered) {
      const item = result.items.find((i) => i.qNo === qNo)
      expect(item).toBeDefined()
      expect(item?.selectedLabel).toBeNull()
      expect(item?.isCorrect).toBe(false)
    }
  })

  it('某 Section 全错：该 section correct=0，其他 Section 不受影响', () => {
    const questions = makeQuestions()
    // Section B（9-15）全选 B，即全错；A、C 全对
    const result = score(
      questions,
      makeAnswers(questions, (qNo) => (sectionOf(qNo) === 'B' ? 'B' : 'A'))
    )

    const b = result.sectionStats.find((s) => s.code === 'B')
    const a = result.sectionStats.find((s) => s.code === 'A')
    const c = result.sectionStats.find((s) => s.code === 'C')

    expect(b).toEqual({ code: 'B', total: 7, correct: 0 })
    expect(a).toEqual({ code: 'A', total: 8, correct: 8 })
    expect(c).toEqual({ code: 'C', total: 10, correct: 10 })
    expect(result.correctCount).toBe(18)
    expect(result.scaledScore).toBe(178.9)
  })
})

describe('scoreAttempt — 边界与容错', () => {
  it('answers 含不存在的 questionId：忽略且不抛错', () => {
    const questions = makeQuestions()
    const answers = [
      ...makeAnswers(questions, () => 'A'),
      { questionId: 9999, selectedLabel: 'A' as const, timeSpentMs: 1000, flagged: false }
    ]

    const result = score(questions, answers)

    expect(result.items).toHaveLength(25)
    expect(result.totalCount).toBe(25)
    expect(result.correctCount).toBe(25)
    expect(result.items.some((i) => i.questionId === 9999)).toBe(false)
  })

  it('questions 为空：全 0，无 NaN', () => {
    const result = score([], [])

    expect(result.totalCount).toBe(0)
    expect(result.correctCount).toBe(0)
    expect(result.scaledScore).toBe(0)
    expect(Number.isNaN(result.scaledScore)).toBe(false)
    expect(result.items).toEqual([])
    expect(result.sectionStats).toEqual([
      { code: 'A', total: 0, correct: 0 },
      { code: 'B', total: 0, correct: 0 },
      { code: 'C', total: 0, correct: 0 }
    ])
  })

  it('全部未作答：correctCount=0，totalCount=25', () => {
    const questions = makeQuestions()
    const result = score(
      questions,
      makeAnswers(questions, () => null)
    )

    expect(result.totalCount).toBe(25)
    expect(result.correctCount).toBe(0)
    expect(result.scaledScore).toBe(0)
    expect(result.items.every((i) => i.selectedLabel === null && !i.isCorrect)).toBe(true)
    expect(result.sectionStats.map((s) => s.total)).toEqual([8, 7, 10])
    expect(result.sectionStats.map((s) => s.correct)).toEqual([0, 0, 0])
  })

  it('answers 缺项：缺失的题补一条 selectedLabel=null 的结果项', () => {
    const questions = makeQuestions()
    const answers = makeAnswers(questions, () => 'A').slice(0, 20)

    const result = score(questions, answers)

    expect(result.totalCount).toBe(25)
    expect(result.correctCount).toBe(20)
    expect(result.items).toHaveLength(25)
    expect(result.items.filter((i) => i.selectedLabel === null)).toHaveLength(5)
    expect(result.items.slice(20).every((i) => !i.isCorrect)).toBe(true)
  })

  it('sectionStats 恒返回 3 项：只有 A 组题时 B、C 为 0', () => {
    const questions = makeQuestions().filter((q) => q.section === 'A')
    const result = score(
      questions,
      makeAnswers(questions, () => 'A')
    )

    expect(result.totalCount).toBe(8)
    expect(result.sectionStats).toHaveLength(3)
    expect(result.sectionStats).toEqual([
      { code: 'A', total: 8, correct: 8 },
      { code: 'B', total: 0, correct: 0 },
      { code: 'C', total: 0, correct: 0 }
    ])
  })

  it('小数进位：1 题对 → 9.94 → 9.9（向下取到 1 位小数）', () => {
    const questions = makeQuestions()
    const result = score(
      questions,
      makeAnswers(questions, (qNo) => (qNo === 1 ? 'A' : 'B'))
    )

    // 手算校验：1 / 25 * 248.5 = 9.94
    expect((1 / 25) * 248.5).toBeCloseTo(9.94, 10)
    expect(result.correctCount).toBe(1)
    expect(result.scaledScore).toBe(9.9)
    expect(result.scaledScore).not.toBe(10)
  })

  it('scaledScore 恒为 1 位小数以内，且不是字符串', () => {
    const questions = makeQuestions()
    for (let n = 0; n <= 25; n += 1) {
      const result = score(questions, makeAnswers(questions, firstNCorrect(n)))
      expect(typeof result.scaledScore).toBe('number')
      expect(Number.isInteger(Math.round(result.scaledScore * 10))).toBe(true)
      expect(result.scaledScore).toBe(Math.round(result.scaledScore * 10) / 10)
    }
  })

  it('items 按 qNo 升序，且不修改传入数组', () => {
    const questions = makeQuestions()
    const shuffled = [...questions].sort(() => 0.5 - Math.random())
    const firstQNoBefore = shuffled[0]?.qNo

    const result = score(
      shuffled,
      makeAnswers(shuffled, () => 'A')
    )

    expect(result.items.map((i) => i.qNo)).toEqual(Array.from({ length: 25 }, (_, i) => i + 1))
    // 纯函数：入参顺序保持原样
    expect(shuffled[0]?.qNo).toBe(firstQNoBefore)
  })

  it('items 携带 questionId / answerLabel，未作答时 selectedLabel 为 null', () => {
    const questions = makeQuestions()
    const result = score(
      questions,
      makeAnswers(questions, (qNo) => (qNo === 3 ? null : 'A'))
    )

    const item = result.items.find((i) => i.qNo === 3)
    expect(item).toEqual({
      questionId: 300,
      qNo: 3,
      selectedLabel: null,
      answerLabel: 'A',
      isCorrect: false,
      explanation: null
    })
  })
})
