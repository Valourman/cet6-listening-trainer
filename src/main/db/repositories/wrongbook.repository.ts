import type Database from 'better-sqlite3'
import { getDb } from '../index'
import type { MasteredLevel, WrongBookItem, WrongBookQuery } from '../../../shared/types/domain'

/**
 * 错题本仓储。与 questions 是 1:1，只记「错几次 / 最近何时错 / 掌握度」。
 *
 * M3 只实现 `upsert`（交卷时由 AttemptRepository.submit 在同一事务内调用）；
 * `list` / `update` 留到 M4。
 */
export interface WrongBookRepository {
  upsert(questionId: number, at: string): void
  list(q: WrongBookQuery): WrongBookItem[]
  update(
    questionId: number,
    patch: { mastered?: MasteredLevel; note?: string; tags?: string[] }
  ): void
}

export function createWrongBookRepository(db: Database.Database): WrongBookRepository {
  /**
   * 首次答错插入一行（wrong_count = 1），再次答错累加。
   *
   * 只更新「错次 / 最近错时 / updated_at」三列：mastered / note / tags 是用户资产，
   * 答错一次不能把它们冲掉。答对的题不会进这里（见 AttemptRepository.submit）。
   */
  const upsertStmt = db.prepare(
    `INSERT INTO wrong_book (question_id, wrong_count, last_wrong_at, mastered, note, tags, updated_at)
     VALUES (?, 1, ?, 0, NULL, NULL, ?)
     ON CONFLICT(question_id) DO UPDATE SET
       wrong_count = wrong_book.wrong_count + 1,
       last_wrong_at = excluded.last_wrong_at,
       updated_at = excluded.updated_at`
  )

  return {
    upsert(questionId: number, at: string): void {
      upsertStmt.run(questionId, at, at)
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
}

let singleton: WrongBookRepository | null = null

/** 主进程单例。首次调用时才打开连接，保证 getDb() 里的迁移已执行。 */
function repo(): WrongBookRepository {
  singleton ??= createWrongBookRepository(getDb())
  return singleton
}

export const wrongBookRepo: WrongBookRepository = {
  upsert: (questionId, at) => repo().upsert(questionId, at),
  list: (q) => repo().list(q),
  update: (questionId, patch) => repo().update(questionId, patch)
}
