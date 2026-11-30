import type Database from 'better-sqlite3'
import { getDb } from '../index'
import { scoreAttempt } from '../../services/scoring.service'
import { ipcFail } from '../../utils/errors'
import { clampInt } from '../../utils/numbers'
import { createWrongBookRepository } from './wrongbook.repository'
import { toSection } from './common'
import type {
  AttemptMode,
  AttemptResult,
  AttemptResultItem,
  SectionCode,
  SubmitAnswer
} from '../../../shared/types/domain'

/**
 * 作答会话仓储。
 *
 * 事务边界在本层：submit 内部用 db.transaction() 包住
 * 「写 attempt_answers → 更新 attempts → 更新 wrong_book」三步。
 *
 * 数据流见 docs/01 技术架构 §3.1：作答过程中不落库（渲染进程本地暂存），
 * 只在交卷时一次性写入，因此 attempt_answers 的写入是「全卷 25 行」而非增量。
 */

const STATUS_IN_PROGRESS = 'in_progress'
const STATUS_SUBMITTED = 'submitted'
const STATUS_ABANDONED = 'abandoned'

const SECTION_CODES: readonly SectionCode[] = ['A', 'B', 'C'] as const
/** 单次作答耗时封顶 24 小时，防止电脑休眠跨天污染学习时长统计 */
const MAX_DURATION_MS = 86_400_000

export interface AttemptRepository {
  create(paperId: number, mode: AttemptMode, totalCount: number): number
  submit(attemptId: number, answers: SubmitAnswer[]): void
  findResult(attemptId: number): AttemptResult | null
  abandon(attemptId: number): void
}

interface AttemptRow {
  id: number
  paper_id: number
  mode: string
  status: string
  started_at: string
  finished_at: string | null
  duration_ms: number | null
  total_count: number
  correct_count: number
  scaled_score: number | null
}

/** 判分用的最小题目投影 —— answer_label 只在这一处被读出来，直接喂给评分引擎 */
interface ScoringQuestionRow {
  id: number
  q_no: number
  section: string
  answer_label: string
}

interface ResultRow {
  question_id: number
  q_no: number
  section: string
  selected_label: string | null
  answer_label: string
  is_correct: number | null
  explanation: string | null
}

/**
 * 已提交的作答不可重复提交，否则 wrong_book.wrong_count 会被重复累加。
 *
 * 必须用 `ipcFail` 抛 `IpcFailure` 实例而不是带前缀的普通 Error：
 * IPC 层的 `guard` 只对 `IpcFailure` 原样透传，普通 Error 会被再包一层 `[DB]`，
 * 渲染进程拿到的就变成 `[DB] [CONFLICT] ...`，无法按 code 判定。
 */
function conflict(message: string): never {
  return ipcFail('CONFLICT', message)
}

function toMode(raw: string): AttemptMode {
  if (raw === 'mock' || raw === 'practice' || raw === 'review') return raw
  throw new Error(`[DB] 非法 mode 值：${raw}`)
}

export function createAttemptRepository(db: Database.Database): AttemptRepository {
  const paperStmt = db.prepare(`SELECT id FROM papers WHERE id = ?`)
  const questionCountStmt = db.prepare(`SELECT COUNT(*) AS cnt FROM questions WHERE paper_id = ?`)
  const insertAttemptStmt = db.prepare(
    `INSERT INTO attempts (paper_id, mode, status, started_at, total_count, correct_count)
     VALUES (?, ?, '${STATUS_IN_PROGRESS}', ?, ?, 0)`
  )
  const attemptStmt = db.prepare(
    `SELECT id, paper_id, mode, status, started_at, finished_at, duration_ms,
            total_count, correct_count, scaled_score
       FROM attempts WHERE id = ?`
  )
  const scoringQuestionsStmt = db.prepare(
    `SELECT id, q_no, section, answer_label FROM questions WHERE paper_id = ? ORDER BY q_no`
  )
  const insertAnswerStmt = db.prepare(
    `INSERT INTO attempt_answers (attempt_id, question_id, selected_label, is_correct, time_spent_ms, flagged)
     VALUES (?, ?, ?, ?, ?, ?)`
  )
  const updateAttemptStmt = db.prepare(
    `UPDATE attempts
        SET status = ?, finished_at = ?, duration_ms = ?, correct_count = ?, scaled_score = ?
      WHERE id = ?`
  )
  const abandonStmt = db.prepare(
    `UPDATE attempts SET status = '${STATUS_ABANDONED}' WHERE id = ? AND status = '${STATUS_IN_PROGRESS}'`
  )
  const resultStmt = db.prepare(
    `SELECT aa.question_id, q.q_no, q.section, aa.selected_label, q.answer_label,
            aa.is_correct, q.explanation
       FROM attempt_answers aa
       JOIN questions q ON q.id = aa.question_id
      WHERE aa.attempt_id = ?
      ORDER BY q.q_no`
  )
  const wrongBook = createWrongBookRepository(db)

  const createTx = db.transaction(
    (paperId: number, mode: AttemptMode, totalCount: number): number => {
      const paper = paperStmt.get(paperId) as { id: number } | undefined
      if (!paper) ipcFail('NOT_FOUND', `试卷 ${paperId} 不存在`)

      const { cnt } = questionCountStmt.get(paperId) as { cnt: number }
      if (cnt === 0) ipcFail('NOT_FOUND', `试卷 ${paperId} 没有题目`)

      const effectiveTotalCount = cnt > 0 ? cnt : clampInt(totalCount, 0, 1000, 0)
      const info = insertAttemptStmt.run(
        paperId,
        mode,
        new Date().toISOString(),
        effectiveTotalCount
      )
      return Number(info.lastInsertRowid)
    }
  )

  const submitTx = db.transaction((attemptId: number, answers: SubmitAnswer[]): void => {
    const attempt = attemptStmt.get(attemptId) as AttemptRow | undefined
    if (!attempt) ipcFail('NOT_FOUND', `作答 ${attemptId} 不存在`)

    // 幂等保护：重复交卷会把 wrong_book.wrong_count 再累加一遍，必须拦住
    if (attempt.status === STATUS_SUBMITTED) conflict(`该作答已提交（attemptId=${attemptId}）`)
    if (attempt.status === STATUS_ABANDONED)
      conflict(`该作答已放弃，不能提交（attemptId=${attemptId}）`)

    const questions = scoringQuestionsStmt.all(attempt.paper_id) as ScoringQuestionRow[]
    if (questions.length === 0) ipcFail('NOT_FOUND', `试卷 ${attempt.paper_id} 没有题目`)

    // 作答必须属于本卷且不重复：脏数据在写库前就拦下，避免 attempt_answers 混进别卷的题
    const questionIds = new Set(questions.map((q) => q.id))
    const seen = new Set<number>()
    for (const answer of answers) {
      if (!questionIds.has(answer.questionId)) {
        ipcFail('VALIDATION', `题目 ${answer.questionId} 不属于试卷 ${attempt.paper_id}`)
      }
      if (seen.has(answer.questionId)) {
        ipcFail('VALIDATION', `题目 ${answer.questionId} 重复作答`)
      }
      seen.add(answer.questionId)
    }

    const scored = scoreAttempt({
      questions: questions.map((q) => ({
        id: q.id,
        qNo: q.q_no,
        section: toSection(q.section),
        answerLabel: q.answer_label
      })),
      answers
    })

    // ① 逐题落库：全卷每题一行，未作答的 selected_label 为 NULL、is_correct 为 0
    const answerByQuestionId = new Map(answers.map((a) => [a.questionId, a]))
    for (const item of scored.items) {
      const submitted = answerByQuestionId.get(item.questionId)
      const timeSpentMs =
        submitted?.timeSpentMs != null
          ? clampInt(submitted.timeSpentMs, 0, MAX_DURATION_MS, 0)
          : null
      insertAnswerStmt.run(
        attemptId,
        item.questionId,
        submitted?.selectedLabel ?? null,
        item.isCorrect ? 1 : 0,
        timeSpentMs,
        submitted?.flagged ? 1 : 0
      )
    }

    // ② 更新会话：耗时取 started_at → 现在，不信渲染进程上报的时长，封顶 24 小时防休眠跨天污染
    const finishedAt = new Date()
    const finishedIso = finishedAt.toISOString()
    const startedMs = Date.parse(attempt.started_at)
    const durationMs = Number.isFinite(startedMs)
      ? clampInt(finishedAt.getTime() - startedMs, 0, MAX_DURATION_MS, 0)
      : 0
    updateAttemptStmt.run(
      STATUS_SUBMITTED,
      finishedIso,
      durationMs,
      scored.correctCount,
      scored.scaledScore,
      attemptId
    )

    // ③ 错题入本：只进「选了但选错」的题。
    //    未作答（selectedLabel === null）不计入错题本 —— 那是没来得及做，不是做错，
    //    一次超时交卷会把整卷未答题灌进来，错题本就没意义了；它仍计入正确率的分母。
    //    答对的题也不动旧记录（用户可能还要复习）。
    for (const item of scored.items) {
      if (!item.isCorrect && item.selectedLabel !== null) {
        wrongBook.upsert(item.questionId, finishedIso)
      }
    }
  })

  return {
    create(paperId: number, mode: AttemptMode, totalCount: number): number {
      return createTx(paperId, mode, totalCount)
    },

    submit(attemptId: number, answers: SubmitAnswer[]): void {
      submitTx(attemptId, answers)
    },

    findResult(attemptId: number): AttemptResult | null {
      const attempt = attemptStmt.get(attemptId) as AttemptRow | undefined
      if (!attempt) return null
      // 未交卷的会话没有「结果」可看；答案要到交卷后才允许下发
      if (attempt.status !== STATUS_SUBMITTED) return null

      const rows = resultStmt.all(attemptId) as ResultRow[]
      const sectionStats = SECTION_CODES.map((code) => ({ code, total: 0, correct: 0 }))
      const items: AttemptResultItem[] = rows.map((row) => {
        const isCorrect = row.is_correct === 1
        const stat = sectionStats.find((s) => s.code === toSection(row.section))
        if (stat) {
          stat.total += 1
          if (isCorrect) stat.correct += 1
        }
        return {
          questionId: row.question_id,
          qNo: row.q_no,
          selectedLabel: row.selected_label,
          answerLabel: row.answer_label,
          isCorrect,
          explanation: row.explanation
        }
      })

      return {
        attemptId: attempt.id,
        paperId: attempt.paper_id,
        mode: toMode(attempt.mode),
        durationMs: attempt.duration_ms ?? 0,
        totalCount: attempt.total_count,
        correctCount: attempt.correct_count,
        scaledScore: attempt.scaled_score ?? 0,
        sectionStats,
        items
      }
    },

    abandon(attemptId: number): void {
      const attempt = attemptStmt.get(attemptId) as AttemptRow | undefined
      if (!attempt) ipcFail('NOT_FOUND', `作答 ${attemptId} 不存在`)
      if (attempt.status !== STATUS_IN_PROGRESS) {
        conflict(`作答 ${attemptId} 当前状态为 ${attempt.status}，只有进行中的作答可以放弃`)
      }
      abandonStmt.run(attemptId)
    }
  }
}

let cachedDb: Database.Database | null = null
let singleton: AttemptRepository | null = null

/** 主进程单例。首次调用时才打开连接，保证 getDb() 里的迁移已执行；数据库重建时自动刷新。 */
function repo(): AttemptRepository {
  const currentDb = getDb()
  if (!singleton || cachedDb !== currentDb) {
    cachedDb = currentDb
    singleton = createAttemptRepository(currentDb)
  }
  return singleton
}

export const attemptRepo: AttemptRepository = {
  create: (paperId, mode, totalCount) => repo().create(paperId, mode, totalCount),
  submit: (attemptId, answers) => repo().submit(attemptId, answers),
  findResult: (attemptId) => repo().findResult(attemptId),
  abandon: (attemptId) => repo().abandon(attemptId)
}
