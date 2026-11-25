import type Database from 'better-sqlite3'
import { getDb } from '../index'
import { resolveAssetFile } from '../../utils/paths'
import { buildAudioUrl } from '../../../shared/audio-url'
import { ipcFail } from '../../utils/errors'
import type {
  DrillAnswerInput,
  DrillComposeResult,
  DrillFilter,
  DrillHistoryItem,
  DrillItem,
  DrillSubmitResult,
  MasteredLevel,
  OptionItem,
  QuestionType,
  SectionCode
} from '../../../shared/types/domain'
import { composeDrill, type CandidateItem } from '../../services/drill/compose.service'

export interface DrillRepository {
  compose(filter: DrillFilter): DrillComposeResult
  submit(sessionId: string, answers: DrillAnswerInput[]): DrillSubmitResult
  listHistory(limit?: number): DrillHistoryItem[]
}

interface CandidateRow {
  question_id: number
  paper_id: number
  section: string
  q_no: number
  type: string
  stem: string | null
  audio_start_ms: number | null
  audio_end_ms: number | null
  paper_title: string
  paper_level: string
  wrong_count: number
  last_wrong_at: string
  mastered: number
  tags: string | null
  audio_file_path: string | null
}

interface OptionRow {
  question_id: number
  label: string
  content: string
}

function toSection(raw: string): SectionCode {
  if (raw === 'A' || raw === 'B' || raw === 'C') return raw
  throw new Error(`[DB] 非法 section 值：${raw}`)
}

function toQuestionType(raw: string): QuestionType {
  if (raw === 'news' || raw === 'long_conversation' || raw === 'passage' || raw === 'lecture') {
    return raw
  }
  throw new Error(`[DB] 非法 type 值：${raw}`)
}

function toMastered(raw: number): MasteredLevel {
  if (raw === 1 || raw === 2) return raw
  return 0
}

function parseTags(raw: string | null): string[] {
  if (!raw) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter((t): t is string => typeof t === 'string' && t.length > 0)
  } catch {
    return []
  }
}

function generateSessionId(): string {
  const ts = Date.now().toString(36)
  const rand = Math.random().toString(36).slice(2, 8)
  return `drill_${ts}_${rand}`
}

export function createDrillRepository(db: Database.Database): DrillRepository {
  const insertSessionStmt = db.prepare(
    `INSERT INTO drill_sessions (id, filter_json, total_count, correct_count, started_at)
     VALUES (?, ?, ?, 0, ?)`
  )

  const findSessionStmt = db.prepare(`SELECT id, finished_at FROM drill_sessions WHERE id = ?`)

  const insertAnswerStmt = db.prepare(
    `INSERT INTO drill_answers (session_id, question_id, selected_label, is_correct, answered_at)
     VALUES (?, ?, ?, ?, ?)`
  )

  const updateSessionFinishStmt = db.prepare(
    `UPDATE drill_sessions SET correct_count = ?, finished_at = ? WHERE id = ?`
  )

  const updateWrongBookCorrectStmt = db.prepare(
    `UPDATE wrong_book
        SET mastered = MIN(2, mastered + 1),
            updated_at = ?
      WHERE question_id = ?`
  )

  const updateWrongBookIncorrectStmt = db.prepare(
    `UPDATE wrong_book
        SET wrong_count = wrong_count + 1,
            mastered = 0,
            last_wrong_at = ?,
            updated_at = ?
      WHERE question_id = ?`
  )

  const historyStmt = db.prepare(
    `SELECT id, filter_json, total_count, correct_count, started_at, finished_at
       FROM drill_sessions
      ORDER BY started_at DESC, id DESC
      LIMIT ?`
  )

  return {
    compose(filter: DrillFilter): DrillComposeResult {
      const sessionId = generateSessionId()
      const now = new Date().toISOString()

      // 从数据库中提取所有候选错题
      // audio_assets 与 papers 是一对多（一套卷可能有多段音频），这里必须用相关子查询
      // 取一条，不能 LEFT JOIN——否则同一题会按音频条数膨胀成多行，组卷时重复入选。
      const candidateRows = db
        .prepare(
          `SELECT w.question_id, q.paper_id, q.section, q.q_no, q.type, q.stem,
                  q.audio_start_ms, q.audio_end_ms, p.title AS paper_title,
                  p.level AS paper_level,
                  w.wrong_count, w.last_wrong_at, w.mastered, w.tags,
                  (SELECT a.file_path FROM audio_assets a
                    WHERE a.paper_id = p.id ORDER BY a.id LIMIT 1) AS audio_file_path
             FROM wrong_book w
             JOIN questions q ON q.id = w.question_id
             JOIN papers p ON p.id = q.paper_id
            ORDER BY w.last_wrong_at DESC`
        )
        .all() as CandidateRow[]

      if (candidateRows.length === 0) {
        insertSessionStmt.run(sessionId, JSON.stringify(filter), 0, now)
        return { sessionId, items: [] }
      }

      const rowMap = new Map<number, CandidateRow>()
      const candidateItems: CandidateItem[] = candidateRows.map((r) => {
        rowMap.set(r.question_id, r)
        return {
          questionId: r.question_id,
          section: toSection(r.section),
          type: toQuestionType(r.type),
          tags: parseTags(r.tags),
          mastered: toMastered(r.mastered),
          wrongCount: r.wrong_count,
          lastWrongAt: r.last_wrong_at
        }
      })

      // 执行纯函数组卷与加权重排算法
      const selected = composeDrill(candidateItems, filter, sessionId)
      if (selected.length === 0) {
        insertSessionStmt.run(sessionId, JSON.stringify(filter), 0, now)
        return { sessionId, items: [] }
      }

      // 提取选中题目的选项数据
      const ids = selected.map((s) => s.questionId)
      const placeholders = ids.map(() => '?').join(',')
      const optionRows = db
        .prepare(
          `SELECT question_id, label, content
             FROM options
            WHERE question_id IN (${placeholders})
            ORDER BY question_id, label`
        )
        .all(...ids) as OptionRow[]

      const optionsByQuestion = new Map<number, OptionItem[]>()
      for (const opt of optionRows) {
        const bucket = optionsByQuestion.get(opt.question_id)
        if (bucket) bucket.push({ label: opt.label, content: opt.content })
        else optionsByQuestion.set(opt.question_id, [{ label: opt.label, content: opt.content }])
      }

      const items: DrillItem[] = selected.map((item) => {
        const row = rowMap.get(item.questionId)!
        let audioUrl: string | null = null
        if (row.audio_file_path) {
          // 优先命中真实存在的文件（用户目录 / app.asar 内置素材），按试卷级别定位
          const resolved = resolveAssetFile(row.audio_file_path, row.paper_level)
          if (resolved) audioUrl = buildAudioUrl(resolved)
        }

        return {
          questionId: row.question_id,
          paperId: row.paper_id,
          section: toSection(row.section),
          qNo: row.q_no,
          type: toQuestionType(row.type),
          stem: row.stem,
          options: optionsByQuestion.get(row.question_id) ?? [],
          audioUrl,
          audioStartMs: row.audio_start_ms,
          audioEndMs: row.audio_end_ms,
          paperTitle: row.paper_title,
          tags: parseTags(row.tags),
          mastered: toMastered(row.mastered)
        }
      })

      insertSessionStmt.run(sessionId, JSON.stringify(filter), items.length, now)

      return { sessionId, items }
    },

    submit(sessionId: string, answers: DrillAnswerInput[]): DrillSubmitResult {
      const session = findSessionStmt.get(sessionId) as
        | { id: string; finished_at: string | null }
        | undefined
      if (!session) {
        ipcFail('NOT_FOUND', `组卷会话 ${sessionId} 不存在`)
      }
      if (session.finished_at) {
        ipcFail('CONFLICT', `组卷会话 ${sessionId} 已提交，不可重复提交`)
      }

      const seenQuestionIds = new Set<number>()
      for (const a of answers) {
        if (seenQuestionIds.has(a.questionId)) {
          ipcFail('VALIDATION', `题目 ${a.questionId} 重复作答`)
        }
        seenQuestionIds.add(a.questionId)
      }

      const now = new Date().toISOString()
      const questionIds = answers.map((a) => a.questionId)
      if (questionIds.length === 0) {
        updateSessionFinishStmt.run(0, now, sessionId)
        return { total: 0, correct: 0, perQuestion: [] }
      }

      const placeholders = questionIds.map(() => '?').join(',')
      const questionRows = db
        .prepare(`SELECT id, answer_label FROM questions WHERE id IN (${placeholders})`)
        .all(...questionIds) as { id: number; answer_label: string }[]

      const answerMap = new Map<number, string>()
      for (const q of questionRows) {
        answerMap.set(q.id, q.answer_label)
      }

      const run = db.transaction((): DrillSubmitResult => {
        let correctCount = 0
        const perQuestion: DrillSubmitResult['perQuestion'] = []

        for (const answer of answers) {
          const correctLabel = answerMap.get(answer.questionId) ?? ''
          const isCorrect = Boolean(answer.selectedLabel) && answer.selectedLabel === correctLabel

          if (isCorrect) {
            correctCount++
            updateWrongBookCorrectStmt.run(now, answer.questionId)
          } else {
            updateWrongBookIncorrectStmt.run(now, now, answer.questionId)
          }

          insertAnswerStmt.run(
            sessionId,
            answer.questionId,
            answer.selectedLabel,
            isCorrect ? 1 : 0,
            now
          )

          perQuestion.push({
            questionId: answer.questionId,
            isCorrect,
            answerLabel: correctLabel,
            selectedLabel: answer.selectedLabel
          })
        }

        updateSessionFinishStmt.run(correctCount, now, sessionId)

        return {
          total: answers.length,
          correct: correctCount,
          perQuestion
        }
      })

      return run()
    },

    listHistory(limit = 20): DrillHistoryItem[] {
      const rows = historyStmt.all(limit) as {
        id: string
        filter_json: string
        total_count: number
        correct_count: number
        started_at: string
        finished_at: string | null
      }[]

      return rows.map((r) => ({
        id: r.id,
        filterJson: r.filter_json,
        totalCount: r.total_count,
        correctCount: r.correct_count,
        startedAt: r.started_at,
        finishedAt: r.finished_at
      }))
    }
  }
}

let singleton: DrillRepository | null = null

function repo(): DrillRepository {
  singleton ??= createDrillRepository(getDb())
  return singleton
}

export const drillRepo: DrillRepository = {
  compose: (filter) => repo().compose(filter),
  submit: (sessionId, answers) => repo().submit(sessionId, answers),
  listHistory: (limit) => repo().listHistory(limit)
}
