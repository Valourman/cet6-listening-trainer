import type Database from 'better-sqlite3'
import { getDb } from '../index'
import type {
  QuestionDetail,
  QuestionType,
  OptionItem,
  StemSource
} from '../../../shared/types/domain'

/**
 * 题目仓储。
 *
 * 铁律：返回的 QuestionDetail 一律不含 answerLabel（见 docs/03 §2.1）。
 * 需要答案的场景（评分、错题本）走各自专用的查询，不从这里透出。
 */

export interface QuestionRepository {
  findByPaper(paperId: number): QuestionDetail[]
  findById(id: number): QuestionDetail | null
}

interface QuestionRow {
  id: number
  q_no: number
  type: string
  stem: string | null
  stem_source: string | null
  audio_start_ms: number | null
  audio_end_ms: number | null
}

interface OptionRow {
  question_id: number
  label: string
  content: string
}

const QUESTION_COLUMNS = `id, q_no, type, stem, stem_source, audio_start_ms, audio_end_ms`

function toQuestionType(raw: string): QuestionType {
  if (raw === 'news' || raw === 'long_conversation' || raw === 'passage' || raw === 'lecture') {
    return raw
  }
  throw new Error(`[DB] 非法 type 值：${raw}`)
}

function toStemSource(raw: string | null): StemSource | null {
  if (raw === 'printed' || raw === 'asr') return raw
  return null
}

function mapRow(row: QuestionRow, options: OptionItem[]): QuestionDetail {
  return {
    id: row.id,
    qNo: row.q_no,
    type: toQuestionType(row.type),
    stem: row.stem,
    stemSource: toStemSource(row.stem_source),
    options,
    audioStartMs: row.audio_start_ms,
    audioEndMs: row.audio_end_ms
  }
}

function groupOptions(rows: OptionRow[]): Map<number, OptionItem[]> {
  const map = new Map<number, OptionItem[]>()
  for (const row of rows) {
    const item: OptionItem = { label: row.label, content: row.content }
    const bucket = map.get(row.question_id)
    if (bucket) bucket.push(item)
    else map.set(row.question_id, [item])
  }
  return map
}

export function createQuestionRepository(db: Database.Database): QuestionRepository {
  const byPaperStmt = db.prepare(
    `SELECT ${QUESTION_COLUMNS} FROM questions WHERE paper_id = ? ORDER BY q_no`
  )
  const byPaperOptionsStmt = db.prepare(
    `SELECT o.question_id, o.label, o.content FROM options o
       JOIN questions q ON q.id = o.question_id
      WHERE q.paper_id = ?
      ORDER BY o.question_id, o.label`
  )
  const byIdStmt = db.prepare(`SELECT ${QUESTION_COLUMNS} FROM questions WHERE id = ?`)
  const byIdOptionsStmt = db.prepare(
    `SELECT question_id, label, content FROM options WHERE question_id = ? ORDER BY label`
  )

  return {
    findByPaper(paperId: number): QuestionDetail[] {
      const rows = byPaperStmt.all(paperId) as QuestionRow[]
      if (rows.length === 0) return []
      const options = groupOptions(byPaperOptionsStmt.all(paperId) as OptionRow[])
      return rows.map((row) => mapRow(row, options.get(row.id) ?? []))
    },

    findById(id: number): QuestionDetail | null {
      const row = byIdStmt.get(id) as QuestionRow | undefined
      if (!row) return null
      const options = (byIdOptionsStmt.all(id) as OptionRow[]).map((o) => ({
        label: o.label,
        content: o.content
      }))
      return mapRow(row, options)
    }
  }
}

let singleton: QuestionRepository | null = null

function repo(): QuestionRepository {
  singleton ??= createQuestionRepository(getDb())
  return singleton
}

export const questionRepo: QuestionRepository = {
  findByPaper: (paperId) => repo().findByPaper(paperId),
  findById: (id) => repo().findById(id)
}
