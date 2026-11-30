import { getDb } from '../index'
import { calculateSm2 } from '../../services/srs/sm2.service'
import { ipcFail } from '../../utils/errors'
import { clampInt } from '../../utils/numbers'
import type {
  VocabAddInput,
  VocabBatchAddResult,
  VocabItem,
  VocabQuery,
  VocabReviewInput
} from '../../../shared/types/domain'

export interface VocabRepository {
  add(input: VocabAddInput): number
  addBatch(inputs: VocabAddInput[]): VocabBatchAddResult
  list(q?: VocabQuery): VocabItem[]
  listDue(nowIso: string, limit?: number): VocabItem[]
  review(input: VocabReviewInput): VocabItem
  delete(id: number): void
  findById(id: number): VocabItem | null
  findByWord(word: string): VocabItem | null
  getMasteryMap(): Map<string, { mastered: boolean }>
}

interface VocabRow {
  id: number
  word: string
  phonetic: string | null
  definition: string
  source_question_id: number | null
  source_context: string | null
  srs_ease: number
  srs_interval_days: number
  srs_reps: number
  srs_due_at: string | null
  created_at: string
}

function escapeLike(raw: string): string {
  return raw.replace(/[\\%_]/g, '\\$&')
}

function mapRow(row: VocabRow): VocabItem {
  return {
    id: row.id,
    word: row.word,
    phonetic: row.phonetic,
    definition: row.definition,
    sourceQuestionId: row.source_question_id,
    sourceContext: row.source_context,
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
    const existing = db
      .prepare('SELECT id, source_context FROM vocab WHERE word = ? COLLATE NOCASE LIMIT 1')
      .get(word) as { id: number; source_context: string | null } | undefined

    if (existing) {
      if (!existing.source_context && input.sourceContext?.trim()) {
        db.prepare('UPDATE vocab SET source_context = ? WHERE id = ?').run(
          input.sourceContext.trim().slice(0, 500),
          existing.id
        )
      }
      return existing.id
    }

    const now = new Date().toISOString()
    const stmt = db.prepare(`
      INSERT INTO vocab (
        word, phonetic, definition, source_question_id, source_context,
        srs_ease, srs_interval_days, srs_reps, srs_due_at, created_at
      )
      VALUES (?, ?, ?, ?, ?, 2.5, 0, 0, ?, ?)
    `)

    const info = stmt.run(
      word,
      input.phonetic ?? null,
      input.definition.trim(),
      input.sourceQuestionId ?? null,
      input.sourceContext ? input.sourceContext.trim().slice(0, 500) : null,
      now, // 默认初次加入即到期可复习
      now
    )

    return Number(info.lastInsertRowid)
  },

  addBatch(inputs: VocabAddInput[]): VocabBatchAddResult {
    const db = getDb()
    const now = new Date().toISOString()
    const selectStmt = db.prepare('SELECT id FROM vocab WHERE word = ? COLLATE NOCASE LIMIT 1')
    const insertStmt = db.prepare(`
      INSERT INTO vocab (
        word, phonetic, definition, source_question_id, source_context,
        srs_ease, srs_interval_days, srs_reps, srs_due_at, created_at
      )
      VALUES (?, ?, ?, ?, ?, 2.5, 0, 0, ?, ?)
    `)

    let added = 0
    let skipped = 0

    const tx = db.transaction(() => {
      const seen = new Set<string>()
      for (const item of inputs) {
        const word = item.word.trim()
        if (!word) {
          skipped += 1
          continue
        }
        const key = word.toLowerCase()
        if (seen.has(key)) {
          skipped += 1
          continue
        }
        seen.add(key)

        const existing = selectStmt.get(word) as { id: number } | undefined
        if (existing) {
          skipped += 1
          continue
        }

        insertStmt.run(
          word,
          item.phonetic ?? null,
          (item.definition || '暂无释义').trim(),
          item.sourceQuestionId ?? null,
          item.sourceContext ? item.sourceContext.trim().slice(0, 500) : null,
          now,
          now
        )
        added += 1
      }
    })
    tx()

    return { added, skipped }
  },

  list(q?: VocabQuery): VocabItem[] {
    const db = getDb()
    const now = new Date().toISOString()
    const conditions: string[] = []
    const params: unknown[] = []

    if (q?.filter === 'due') {
      conditions.push('(srs_due_at IS NOT NULL AND srs_due_at <= ?)')
      params.push(now)
    } else if (q?.filter === 'mastered') {
      conditions.push('(srs_reps >= 4 OR srs_interval_days >= 21)')
    } else if (q?.filter === 'learning') {
      conditions.push('(srs_reps < 4 AND (srs_interval_days < 21 OR srs_interval_days IS NULL))')
    }

    if (q?.search && q.search.trim()) {
      conditions.push("(word LIKE ? ESCAPE '\\' OR definition LIKE ? ESCAPE '\\')")
      const pattern = `%${escapeLike(q.search.trim())}%`
      params.push(pattern, pattern)
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : ''
    const sql = `
      SELECT id, word, phonetic, definition, source_question_id, source_context,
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
    const safeLimit = clampInt(limit, 1, 500, 50)
    const sql = `
      SELECT id, word, phonetic, definition, source_question_id, source_context,
             srs_ease, srs_interval_days, srs_reps, srs_due_at, created_at
      FROM vocab
      WHERE srs_due_at IS NOT NULL AND srs_due_at <= ?
      ORDER BY srs_due_at ASC
      LIMIT ?
    `
    const rows = db.prepare(sql).all(nowIso, safeLimit) as VocabRow[]
    return rows.map(mapRow)
  },

  review(input: VocabReviewInput): VocabItem {
    const db = getDb()
    const current = this.findById(input.id)
    if (!current) {
      ipcFail('NOT_FOUND', `生词 ${input.id} 不存在`)
    }

    const safeRating = clampInt(input.rating, 0, 5, 0)
    const next = calculateSm2(
      {
        reps: current.srsReps,
        intervalDays: current.srsIntervalDays,
        easeFactor: current.srsEase
      },
      safeRating
    )

    const stmt = db.prepare(`
      UPDATE vocab
      SET srs_ease = ?, srs_interval_days = ?, srs_reps = ?, srs_due_at = ?
      WHERE id = ?
    `)
    const insertActivityStmt = db.prepare(`
      INSERT INTO activity_log (kind, paper_id, started_at, duration_ms)
      VALUES ('vocab', NULL, ?, ?)
    `)
    const nowIso = new Date().toISOString()
    const durationMs = clampInt(input.durationMs ?? 0, 0, 600_000, 0)

    const tx = db.transaction(() => {
      stmt.run(next.easeFactor, next.intervalDays, next.reps, next.dueAt, input.id)
      insertActivityStmt.run(nowIso, durationMs)
    })
    tx()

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
      SELECT id, word, phonetic, definition, source_question_id, source_context,
             srs_ease, srs_interval_days, srs_reps, srs_due_at, created_at
      FROM vocab
      WHERE id = ?
    `
    const row = db.prepare(sql).get(id) as VocabRow | undefined
    return row ? mapRow(row) : null
  },

  findByWord(word: string): VocabItem | null {
    const db = getDb()
    const trimmed = word.trim()
    if (!trimmed) return null
    const row = db
      .prepare(
        `SELECT id, word, phonetic, definition, source_question_id, source_context,
                srs_ease, srs_interval_days, srs_reps, srs_due_at, created_at
           FROM vocab
          WHERE word = ? COLLATE NOCASE
          LIMIT 1`
      )
      .get(trimmed) as VocabRow | undefined
    return row ? mapRow(row) : null
  },

  getMasteryMap(): Map<string, { mastered: boolean }> {
    const db = getDb()
    const rows = db
      .prepare(`SELECT word, srs_reps, srs_interval_days FROM vocab`)
      .all() as Array<{ word: string; srs_reps: number; srs_interval_days: number }>
    const map = new Map<string, { mastered: boolean }>()
    for (const v of rows) {
      map.set(v.word.toLowerCase(), {
        mastered: v.srs_reps >= 4 || v.srs_interval_days >= 21
      })
    }
    return map
  }
}
