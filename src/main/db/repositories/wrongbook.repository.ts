import type { MasteredLevel, WrongBookItem, WrongBookQuery } from '../../../shared/types/domain'

/** 错题本仓储。M4 实现。与 questions 是 1:1，只记「错几次 / 最近何时错 / 掌握度」。 */
export interface WrongBookRepository {
  upsert(questionId: number, at: string): void
  list(q: WrongBookQuery): WrongBookItem[]
  update(
    questionId: number,
    patch: { mastered?: MasteredLevel; note?: string; tags?: string[] }
  ): void
}

export const wrongBookRepo: WrongBookRepository = {
  upsert(_questionId: number, _at: string): void {
    throw new Error('M4 实现')
  },
  list(_q: WrongBookQuery): WrongBookItem[] {
    throw new Error('M4 实现')
  },
  update(
    _questionId: number,
    _patch: { mastered?: MasteredLevel; note?: string; tags?: string[] }
  ): void {
    throw new Error('M4 实现')
  }
}
