import { getDb } from '../index'
import { calculateSm2 } from '../../services/srs/sm2.service'
import { ipcFail } from '../../utils/errors'
import type {
  VocabAddInput,
  VocabItem,
  VocabQuery,
  VocabReviewInput
} from '../../../shared/types/domain'

export interface VocabRepository {
  add(input: VocabAddInput): number
  list(q?: VocabQuery): VocabItem[]
  listDue(nowIso: string, limit?: number): VocabItem[]
  review(input: VocabReviewInput): VocabItem
  delete(id: number): void
  findById(id: number): VocabItem | null
}

interface VocabRow {
  id: number
  word: string
  phonetic: string | null
  definition: string
  source_question_id: number | null
  srs_ease: number
  srs_interval_days: number
  srs_reps: number
  srs_due_at: string | null
  created_at: string
}

function mapRow(row: VocabRow): VocabItem {
  return {
    id: row.id,
    word: row.word,
    phonetic: row.phonetic,
    definition: row.definition,
    sourceQuestionId: row.source_question_id,
    srsEase: row.srs_ease,
    srsIntervalDays: row.srs_interval_days,
    srsReps: row.srs_reps,
    srsDueAt: row.srs_due_at,
    createdAt: row.created_at
  }
}

export const vocabRepo: VocabRepository = {
  add(input: VocabAddInput): number {
    const db = getDb()
    const word = input.word.trim()
    if (!word) {
      ipcFail('VALIDATION', '单词不能为空')
    }
    const existing = db.prepare('SELECT id FROM vocab WHERE word = ?').get(word) as
      | { id: number }
      | undefined

    if (existing) {
      return existing.id
    }

    const now = new Date().toISOString()
    const stmt = db.prepare(`
      INSERT INTO vocab (
        word, phonetic, definition, source_question_id,
        srs_ease, srs_interval_days, srs_reps, srs_due_at, created_at
      )
      VALUES (?, ?, ?, ?, 2.5, 0, 0, ?, ?)
    `)

    const info = stmt.run(
      word,
      input.phonetic ?? null,
      input.definition.trim(),
      input.sourceQuestionId ?? null,
      now, // 默认初次加入即到期可复习
      now
    )

    return Number(info.lastInsertRowid)
  },

  list(q?: VocabQuery): VocabItem[] {
    const db = getDb()
    const now = new Date().toISOString()
    const conditions: string[] = []
    const params: unknown[] = []

    if (q?.filter === 'due') {
      conditions.push('srs_due_at IS NOT NULL AND srs_due_at <= ?')
      params.push(now)
    } else if (q?.filter === 'mastered') {
      conditions.push('srs_reps >= 4 OR srs_interval_days >= 21')
    } else if (q?.filter === 'learning') {
      conditions.push('srs_reps < 4 AND (srs_interval_days < 21 OR srs_interval_days IS NULL)')
    }

    if (q?.search && q.search.trim()) {
      conditions.push('(word LIKE ? OR definition LIKE ?)')
      const pattern = `%${q.search.trim()}%`
      params.push(pattern, pattern)
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : ''
    const sql = `
      SELECT id, word, phonetic, definition, source_question_id,
             srs_ease, srs_interval_days, srs_reps, srs_due_at, created_at
      FROM vocab
      ${whereClause}
      ORDER BY
        CASE WHEN srs_due_at IS NOT NULL AND srs_due_at <= ? THEN 0 ELSE 1 END,
        srs_due_at ASC,
        id DESC
    `

    // WHERE 子句的参数在前，ORDER BY 中的 `srs_due_at <= ?` 参数在后
    const rows = db.prepare(sql).all(...params, now) as VocabRow[]
    return rows.map(mapRow)
  },

  listDue(nowIso: string, limit = 50): VocabItem[] {
    const db = getDb()
    const sql = `
      SELECT id, word, phonetic, definition, source_question_id,
             srs_ease, srs_interval_days, srs_reps, srs_due_at, created_at
      FROM vocab
      WHERE srs_due_at IS NOT NULL AND srs_due_at <= ?
      ORDER BY srs_due_at ASC
      LIMIT ?
    `
    const rows = db.prepare(sql).all(nowIso, limit) as VocabRow[]
    return rows.map(mapRow)
  },

  review(input: VocabReviewInput): VocabItem {
    const db = getDb()
    const current = this.findById(input.id)
    if (!current) {
      ipcFail('NOT_FOUND', `生词 ${input.id} 不存在`)
    }

    const next = calculateSm2(
      {
        reps: current.srsReps,
        intervalDays: current.srsIntervalDays,
        easeFactor: current.srsEase
      },
      input.rating
    )

    const stmt = db.prepare(`
      UPDATE vocab
      SET srs_ease = ?, srs_interval_days = ?, srs_reps = ?, srs_due_at = ?
      WHERE id = ?
    `)
    stmt.run(next.easeFactor, next.intervalDays, next.reps, next.dueAt, input.id)

    return {
      ...current,
      srsEase: next.easeFactor,
      srsIntervalDays: next.intervalDays,
      srsReps: next.reps,
      srsDueAt: next.dueAt
    }
  },

  delete(id: number): void {
    const db = getDb()
    db.prepare('DELETE FROM vocab WHERE id = ?').run(id)
  },

  findById(id: number): VocabItem | null {
    const db = getDb()
    const sql = `
      SELECT id, word, phonetic, definition, source_question_id,
             srs_ease, srs_interval_days, srs_reps, srs_due_at, created_at
      FROM vocab
      WHERE id = ?
    `
    const row = db.prepare(sql).get(id) as VocabRow | undefined
    return row ? mapRow(row) : null
  }
}
