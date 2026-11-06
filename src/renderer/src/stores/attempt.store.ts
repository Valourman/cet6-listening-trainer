import { create } from 'zustand'
import type { OptionLabel, SubmitAnswer } from '@shared/types/domain'

/**
 * 作答状态（内存暂存，**绝不落库**）。
 *
 * 设计依据 docs/01 §3.1：模考中每选一个选项就写一次 SQLite 会造成写放大，
 * 且中途崩溃会留下半成品。因此所有选择只存在这里，交卷时一次性 `attempt:submit`。
 * 本 store 里不允许出现任何 `window.api` 调用，写入动作全部由页面层发起。
 */

export interface AnswerRecord {
  selectedLabel: OptionLabel | null
  /** 单题停留时长，切题时累加 */
  timeSpentMs: number
  flagged: boolean
}

export interface AttemptState {
  attemptId: number | null
  paperId: number | null
  /** 全卷题目的展示顺序（按 qNo 升序），index ↔ questionId 的唯一映射 */
  questionIds: number[]
  answers: Record<number, AnswerRecord>
  currentIndex: number
  startedAt: number
  /** 进入当前题的时刻，用于结算停留时长；不参与渲染 */
  enteredAt: number

  begin(attemptId: number, paperId: number, questionIds: number[]): void
  select(qid: number, label: OptionLabel): void
  toggleFlag(qid: number): void
  goTo(index: number): void
  /** 把当前题的停留时间结算进 answers（切题 / 交卷前调用） */
  settleDwell(): void
  /** 生成交卷载荷：全卷每题一条，未作答的 selectedLabel 为 null */
  buildAnswers(): SubmitAnswer[]
  reset(): void
}

const initialState = {
  attemptId: null,
  paperId: null,
  questionIds: [] as number[],
  answers: {} as Record<number, AnswerRecord>,
  currentIndex: 0,
  startedAt: 0,
  enteredAt: 0
}

function emptyRecord(): AnswerRecord {
  return { selectedLabel: null, timeSpentMs: 0, flagged: false }
}

export const useAttemptStore = create<AttemptState>()((set, get) => ({
  ...initialState,

  begin: (attemptId, paperId, questionIds) => {
    const answers: Record<number, AnswerRecord> = {}
    for (const qid of questionIds) answers[qid] = emptyRecord()
    const now = Date.now()
    set({
      attemptId,
      paperId,
      questionIds: [...questionIds],
      answers,
      currentIndex: 0,
      startedAt: now,
      enteredAt: now
    })
  },

  select: (qid, label) => {
    const current = get().answers[qid]
    if (!current) return
    set({ answers: { ...get().answers, [qid]: { ...current, selectedLabel: label } } })
  },

  toggleFlag: (qid) => {
    const current = get().answers[qid]
    if (!current) return
    set({ answers: { ...get().answers, [qid]: { ...current, flagged: !current.flagged } } })
  },

  goTo: (index) => {
    const { questionIds } = get()
    if (questionIds.length === 0) return
    const clamped = Math.min(Math.max(index, 0), questionIds.length - 1)
    if (clamped === get().currentIndex) return
    get().settleDwell()
    set({ currentIndex: clamped, enteredAt: Date.now() })
  },

  settleDwell: () => {
    const { questionIds, currentIndex, enteredAt, answers } = get()
    const qid = questionIds[currentIndex]
    if (qid === undefined || enteredAt === 0) return
    const elapsed = Math.max(0, Date.now() - enteredAt)
    const record = answers[qid] ?? emptyRecord()
    set({
      answers: { ...answers, [qid]: { ...record, timeSpentMs: record.timeSpentMs + elapsed } },
      enteredAt: Date.now()
    })
  },

  buildAnswers: () => {
    // 交卷前先把当前题的停留时间结掉，否则最后一题的时长会漏记
    get().settleDwell()
    const { questionIds, answers } = get()
    return questionIds.map((questionId) => {
      const record = answers[questionId] ?? emptyRecord()
      return {
        questionId,
        selectedLabel: record.selectedLabel,
        timeSpentMs: Math.max(0, Math.round(record.timeSpentMs)),
        flagged: record.flagged
      }
    })
  },

  reset: () => set({ ...initialState })
}))
