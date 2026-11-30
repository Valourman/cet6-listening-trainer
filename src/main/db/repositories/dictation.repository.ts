import type Database from 'better-sqlite3'
import { getDb } from '../index'
import type {
  DictationResultItem,
  DictationSectionStat,
  DictationStats,
  DictationSubmitInput
} from '../../../shared/types/domain'

export interface DictationRepository {
  submit(input: DictationSubmitInput): DictationResultItem
  getStats(paperId: number): DictationStats
  listByPaper(paperId: number): DictationResultItem[]
  listBySection(paperId: number, section: string): DictationResultItem[]
}

interface DictationRow {
  id: number
  transcript_id: number
  paper_id: number
  section: string
  input_text: string
  score: number
  passed: number
  created_at: string
}

function mapRow(row: DictationRow): DictationResultItem {
  return {
    id: row.id,
    transcriptId: row.transcript_id,
    paperId: row.paper_id,
    section: row.section,
    inputText: row.input_text,
    score: row.score,
    passed: row.passed === 1,
    createdAt: row.created_at
  }
}

export function createDictationRepository(customDb?: Database.Database): DictationRepository {
  const db = customDb ?? getDb()

  const insertStmt = db.prepare<
    [number, number, string, string, number, number, string],
    DictationRow
  >(
    `INSERT INTO dictation_results (transcript_id, paper_id, section, input_text, score, passed, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     RETURNING id, transcript_id, paper_id, section, input_text, score, passed, created_at`
  )

  const listByPaperStmt = db.prepare<[number], DictationRow>(
    `SELECT id, transcript_id, paper_id, section, input_text, score, passed, created_at
     FROM dictation_results
     WHERE paper_id = ?
     ORDER BY id ASC`
  )

  const listBySectionStmt = db.prepare<[number, string], DictationRow>(
    `SELECT id, transcript_id, paper_id, section, input_text, score, passed, created_at
     FROM dictation_results
     WHERE paper_id = ? AND section = ?
     ORDER BY id ASC`
  )

  return {
    submit(input: DictationSubmitInput): DictationResultItem {
      const now = new Date().toISOString()
      const row = insertStmt.get(
        input.transcriptId,
        input.paperId,
        input.section,
        input.inputText,
        input.score,
        input.passed ? 1 : 0,
        now
      )
      if (!row) {
        throw new Error('插入听写记录失败')
      }
      return mapRow(row)
    },

    getStats(paperId: number): DictationStats {
      // 聚合 paper 整体与分 section 的统计
      // 统计所有听写尝试
      const totalRow = db
        .prepare<{ paperId: number }, { total: number; passed: number }>(
          `SELECT COUNT(*) as total, SUM(CASE WHEN passed = 1 THEN 1 ELSE 0 END) as passed
           FROM dictation_results
           WHERE paper_id = @paperId`
        )
        .get({ paperId })

      const totalCount = totalRow?.total ?? 0
      const passedCount = totalRow?.passed ?? 0
      const passRate = totalCount > 0 ? Math.round((passedCount / totalCount) * 100) / 100 : 0

      const sectionRows = db
        .prepare<{ paperId: number }, { section: string; total: number; passed: number }>(
          `SELECT section, COUNT(*) as total, SUM(CASE WHEN passed = 1 THEN 1 ELSE 0 END) as passed
           FROM dictation_results
           WHERE paper_id = @paperId
           GROUP BY section
           ORDER BY section ASC`
        )
        .all({ paperId })

      const sectionStats: DictationSectionStat[] = sectionRows.map((r) => ({
        section: r.section,
        totalCount: r.total,
        passedCount: r.passed,
        passRate: r.total > 0 ? Math.round((r.passed / r.total) * 100) / 100 : 0
      }))

      return {
        paperId,
        totalCount,
        passedCount,
        passRate,
        sectionStats
      }
    },

    listByPaper(paperId: number): DictationResultItem[] {
      return listByPaperStmt.all(paperId).map(mapRow)
    },

    listBySection(paperId: number, section: string): DictationResultItem[] {
      return listBySectionStmt.all(paperId, section).map(mapRow)
    }
  }
}

let cachedDb: Database.Database | null = null
let singleton: DictationRepository | null = null

function repo(): DictationRepository {
  const currentDb = getDb()
  if (!singleton || cachedDb !== currentDb) {
    cachedDb = currentDb
    singleton = createDictationRepository(currentDb)
  }
  return singleton
}

export const dictationRepo: DictationRepository = {
  submit: (input) => repo().submit(input),
  getStats: (paperId) => repo().getStats(paperId),
  listByPaper: (paperId) => repo().listByPaper(paperId),
  listBySection: (paperId, section) => repo().listBySection(paperId, section)
}
