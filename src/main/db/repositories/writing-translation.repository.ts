import type Database from 'better-sqlite3'
import { getDb } from '../index'
import { clampFinite, clampInt } from '../../utils/numbers'
import type {
  WtSaveSubmissionInput,
  WtSubmissionRecord,
  WtTaskType
} from '../../../shared/types/domain'

const MAX_WORD_COUNT = 50_000
const MAX_DURATION_MS = 86_400_000
const MAX_AI_SCORE = 106.5

export interface WtSetStat {
  writingCount: number
  writingLastScore: number | null
  translationCount: number
  translationLastScore: number | null
}

export interface WritingTranslationRepository {
  listSetStats(): Record<string, WtSetStat>
  listBySet(setKey: string, taskType: WtTaskType): WtSubmissionRecord[]
  getById(id: number): WtSubmissionRecord | null
  save(input: WtSaveSubmissionInput): WtSubmissionRecord
  saveAiFeedback(id: number, feedback: string, score: number | null, model: string): void
  remove(id: number): void
}

interface SubmissionRow {
  id: number
  set_key: string
  task_type: string
  content: string
  word_count: number
  duration_ms: number
  ai_feedback: string | null
  ai_score: number | null
  ai_model: string | null
  created_at: string
  updated_at: string
}

function mapRow(row: SubmissionRow): WtSubmissionRecord {
  return {
    id: row.id,
    setKey: row.set_key,
    taskType: row.task_type === 'translation' ? 'translation' : 'writing',
    content: row.content,
    wordCount: row.word_count,
    durationMs: row.duration_ms,
    aiFeedback: row.ai_feedback,
    aiScore: row.ai_score,
    aiModel: row.ai_model,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

export function createWritingTranslationRepository(
  customDb?: Database.Database
): WritingTranslationRepository {
  const db = customDb ?? getDb()

  const listBySetStmt = db.prepare<[string, string], SubmissionRow>(
    `SELECT id, set_key, task_type, content, word_count, duration_ms,
            ai_feedback, ai_score, ai_model, created_at, updated_at
     FROM writing_translation_submissions
     WHERE set_key = ? AND task_type = ?
     ORDER BY updated_at DESC, id DESC`
  )

  const getByIdStmt = db.prepare<[number], SubmissionRow>(
    `SELECT id, set_key, task_type, content, word_count, duration_ms,
            ai_feedback, ai_score, ai_model, created_at, updated_at
     FROM writing_translation_submissions
     WHERE id = ?`
  )

  const insertStmt = db.prepare<
    [string, string, string, number, number, string, string],
    SubmissionRow
  >(
    `INSERT INTO writing_translation_submissions
       (set_key, task_type, content, word_count, duration_ms, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     RETURNING id, set_key, task_type, content, word_count, duration_ms,
               ai_feedback, ai_score, ai_model, created_at, updated_at`
  )

  const updateStmt = db.prepare<[string, number, number, string, number], SubmissionRow>(
    `UPDATE writing_translation_submissions
     SET content = ?, word_count = ?, duration_ms = ?, updated_at = ?
     WHERE id = ?
     RETURNING id, set_key, task_type, content, word_count, duration_ms,
               ai_feedback, ai_score, ai_model, created_at, updated_at`
  )

  const updateAiStmt = db.prepare<[string, number | null, string, string, number]>(
    `UPDATE writing_translation_submissions
     SET ai_feedback = ?, ai_score = ?, ai_model = ?, updated_at = ?
     WHERE id = ?`
  )

  const deleteStmt = db.prepare<[number]>(`DELETE FROM writing_translation_submissions WHERE id = ?`)

  return {
    listSetStats(): Record<string, WtSetStat> {
      const rows = db
        .prepare<
          [],
          {
            set_key: string
            task_type: string
            cnt: number
            last_score: number | null
          }
        >(
          `SELECT s.set_key,
                  s.task_type,
                  COUNT(*) AS cnt,
                  (SELECT s2.ai_score
                   FROM writing_translation_submissions s2
                   WHERE s2.set_key = s.set_key
                     AND s2.task_type = s.task_type
                     AND s2.ai_score IS NOT NULL
                   ORDER BY s2.updated_at DESC, s2.id DESC
                   LIMIT 1) AS last_score
           FROM writing_translation_submissions s
           GROUP BY s.set_key, s.task_type`
        )
        .all()

      const result: Record<string, WtSetStat> = {}
      for (const r of rows) {
        const entry = (result[r.set_key] ??= {
          writingCount: 0,
          writingLastScore: null,
          translationCount: 0,
          translationLastScore: null
        })
        if (r.task_type === 'writing') {
          entry.writingCount = r.cnt
          entry.writingLastScore = r.last_score
        } else if (r.task_type === 'translation') {
          entry.translationCount = r.cnt
          entry.translationLastScore = r.last_score
        }
      }
      return result
    },

    listBySet(setKey: string, taskType: WtTaskType): WtSubmissionRecord[] {
      return listBySetStmt.all(setKey, taskType).map(mapRow)
    },

    getById(id: number): WtSubmissionRecord | null {
      const row = getByIdStmt.get(id)
      return row ? mapRow(row) : null
    },

    save(input: WtSaveSubmissionInput): WtSubmissionRecord {
      const now = new Date().toISOString()
      const wordCount = clampInt(input.wordCount, 0, MAX_WORD_COUNT, 0)
      const durationMs = clampInt(input.durationMs, 0, MAX_DURATION_MS, 0)
      if (input.id !== undefined) {
        const updated = updateStmt.get(input.content, wordCount, durationMs, now, input.id)
        if (updated) return mapRow(updated)
      }
      const inserted = insertStmt.get(
        input.setKey,
        input.taskType,
        input.content,
        wordCount,
        durationMs,
        now,
        now
      )
      if (!inserted) {
        throw new Error('保存写作翻译作答记录失败')
      }
      return mapRow(inserted)
    },

    saveAiFeedback(id: number, feedback: string, score: number | null, model: string): void {
      const now = new Date().toISOString()
      const safeScore = score === null ? null : clampFinite(score, 0, MAX_AI_SCORE, 0)
      updateAiStmt.run(feedback, safeScore, model, now, id)
    },

    remove(id: number): void {
      deleteStmt.run(id)
    }
  }
}

let cachedDb: Database.Database | null = null
let singleton: WritingTranslationRepository | null = null

function repo(): WritingTranslationRepository {
  const currentDb = getDb()
  if (!singleton || cachedDb !== currentDb) {
    cachedDb = currentDb
    singleton = createWritingTranslationRepository(currentDb)
  }
  return singleton
}

export const wtSubmissionRepo: WritingTranslationRepository = {
  listSetStats: () => repo().listSetStats(),
  listBySet: (setKey, taskType) => repo().listBySet(setKey, taskType),
  getById: (id) => repo().getById(id),
  save: (input) => repo().save(input),
  saveAiFeedback: (id, feedback, score, model) =>
    repo().saveAiFeedback(id, feedback, score, model),
  remove: (id) => repo().remove(id)
}
