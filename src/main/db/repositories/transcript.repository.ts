import type Database from 'better-sqlite3'
import { getDb } from '../index'
import type { SectionCode, TranscriptLine } from '../../../shared/types/domain'

/**
 * 逐句原文仓储。seq 在全卷内唯一且递增，播放中的卡拉 OK 高亮依赖它。
 */

export interface TranscriptRepository {
  findByPaper(paperId: number): TranscriptLine[]
  /** 播放中用：一次性取某 Section 全部句子，交给内存数组二分查找，不逐句查库 */
  findBySection(paperId: number, section: SectionCode): TranscriptLine[]
  findByQuestionId(questionId: number): TranscriptLine[]
  findByTimeWindow(paperId: number, startMs: number, endMs: number): TranscriptLine[]
}

interface TranscriptRow {
  id: number
  seq: number
  speaker: string | null
  text_en: string
  text_zh: string | null
  start_ms: number
  end_ms: number
  question_id: number | null
  aligned: number
}

const COLUMNS = `id, seq, speaker, text_en, text_zh, start_ms, end_ms, question_id, aligned`

function mapRow(row: TranscriptRow): TranscriptLine {
  return {
    id: row.id,
    seq: row.seq,
    speaker: row.speaker,
    textEn: row.text_en,
    textZh: row.text_zh,
    startMs: row.start_ms,
    endMs: row.end_ms,
    questionId: row.question_id,
    aligned: row.aligned === 0 ? 0 : 1
  }
}

export function createTranscriptRepository(db: Database.Database): TranscriptRepository {
  const byPaperStmt = db.prepare(
    `SELECT ${COLUMNS} FROM transcripts WHERE paper_id = ? ORDER BY seq`
  )
  const bySectionStmt = db.prepare(
    `SELECT ${COLUMNS} FROM transcripts WHERE paper_id = ? AND section = ? ORDER BY seq`
  )
  const byQuestionStmt = db.prepare(
    `SELECT ${COLUMNS} FROM transcripts WHERE question_id = ? ORDER BY seq`
  )
  const byTimeWindowStmt = db.prepare(
    `SELECT ${COLUMNS} FROM transcripts WHERE paper_id = ? AND start_ms <= ? AND end_ms >= ? ORDER BY seq`
  )

  return {
    findByPaper(paperId: number): TranscriptLine[] {
      return (byPaperStmt.all(paperId) as TranscriptRow[]).map(mapRow)
    },

    findBySection(paperId: number, section: SectionCode): TranscriptLine[] {
      return (bySectionStmt.all(paperId, section) as TranscriptRow[]).map(mapRow)
    },

    findByQuestionId(questionId: number): TranscriptLine[] {
      return (byQuestionStmt.all(questionId) as TranscriptRow[]).map(mapRow)
    },

    findByTimeWindow(paperId: number, startMs: number, endMs: number): TranscriptLine[] {
      return (byTimeWindowStmt.all(paperId, endMs, startMs) as TranscriptRow[]).map(mapRow)
    }
  }
}

let cachedDb: Database.Database | null = null
let singleton: TranscriptRepository | null = null

function repo(): TranscriptRepository {
  const currentDb = getDb()
  if (!singleton || cachedDb !== currentDb) {
    cachedDb = currentDb
    singleton = createTranscriptRepository(currentDb)
  }
  return singleton
}

export const transcriptRepo: TranscriptRepository = {
  findByPaper: (paperId) => repo().findByPaper(paperId),
  findBySection: (paperId, section) => repo().findBySection(paperId, section),
  findByQuestionId: (questionId) => repo().findByQuestionId(questionId),
  findByTimeWindow: (paperId, startMs, endMs) => repo().findByTimeWindow(paperId, startMs, endMs)
}
