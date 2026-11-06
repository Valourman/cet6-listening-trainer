import type { AttemptMode, AttemptResult, SubmitAnswer } from '../../../shared/types/domain'

/**
 * 作答会话仓储。M3 实现。
 *
 * 事务边界在本层：submit 内部用 db.transaction() 包住
 * 「写 attempt_answers → 更新 attempts → 更新 wrong_book」三步。
 */
export interface AttemptRepository {
  create(paperId: number, mode: AttemptMode, totalCount: number): number
  submit(attemptId: number, answers: SubmitAnswer[]): void
  findResult(attemptId: number): AttemptResult | null
  abandon(attemptId: number): void
}

export const attemptRepo: AttemptRepository = {
  create(_paperId: number, _mode: AttemptMode, _totalCount: number): number {
    throw new Error('M3 实现')
  },
  submit(_attemptId: number, _answers: SubmitAnswer[]): void {
    throw new Error('M3 实现')
  },
  findResult(_attemptId: number): AttemptResult | null {
    throw new Error('M3 实现')
  },
  abandon(_attemptId: number): void {
    throw new Error('M3 实现')
  }
}
