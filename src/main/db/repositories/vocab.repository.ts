import type { VocabAddInput, VocabItem } from '../../../shared/types/domain'

/** 生词本仓储（含 SM-2 SRS 字段）。M4 实现。 */
export interface VocabRepository {
  /** 返回 vocab.id；word 已存在时返回既有 id */
  add(input: VocabAddInput): number
  /** 到期复习队列，按 srs_due_at 升序 */
  listDue(nowIso: string, limit?: number): VocabItem[]
}

export const vocabRepo: VocabRepository = {
  add(_input: VocabAddInput): number {
    throw new Error('M4 实现')
  },
  listDue(_nowIso: string, _limit?: number): VocabItem[] {
    throw new Error('M4 实现')
  }
}
