import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import type Database from 'better-sqlite3'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { openDatabase } from '../src/main/db/client'
import { runMigrations } from '../src/main/db/migrator'
import {
  createAttemptRepository,
  type AttemptRepository
} from '../src/main/db/repositories/attempt.repository'
import { createPaperRepository } from '../src/main/db/repositories/paper.repository'
import type { QuestionUpsertInput, SectionCode, SubmitAnswer } from '../src/shared/types/domain'

/**
 * AttemptRepository 集成测试。
 *
 * 全程跑在 `os.tmpdir()` 下的独立库文件上：主库正在被 ASR 转写任务写入，
 * 测试绝不能碰它。afterAll 关闭连接并删目录。
 */

const LABELS = ['A', 'B', 'C', 'D'] as const
type Label = (typeof LABELS)[number]

/** 25 题、答案 A/B/C/D 循环分布，保证正确答案不扎堆在同一列 */
function answerOf(qNo: number): Label {
  return LABELS[(qNo - 1) % LABELS.length]
}

/** Section A: 1-8 / Section B: 9-15 / Section C: 16-25 */
function sectionOf(qNo: number): SectionCode {
  if (qNo <= 8) return 'A'
  if (qNo <= 15) return 'B'
  return 'C'
}

function typeOf(section: SectionCode): QuestionUpsertInput['type'] {
  return section === 'A' ? 'long_conversation' : section === 'B' ? 'passage' : 'lecture'
}

function buildQuestions(): QuestionUpsertInput[] {
  return Array.from({ length: 25 }, (_, i) => {
    const qNo = i + 1
    const section = sectionOf(qNo)
    return {
      section,
      qNo,
      type: typeOf(section),
      stem: null,
      stemSource: null,
      answerLabel: answerOf(qNo),
      options: LABELS.map((label) => ({ label, content: `Q${qNo} option ${label}` }))
    }
  })
}

interface QuestionRow {
  id: number
  q_no: number
  answer_label: string
}

/** 本轮固定场景：1-13 对、14-16 未作答、17-25 错 */
const UNANSWERED = new Set([14, 15, 16])
const WRONG = new Set([17, 18, 19, 20, 21, 22, 23, 24, 25])

function wrongLabelOf(qNo: number): Label {
  const correct = answerOf(qNo)
  return LABELS[(LABELS.indexOf(correct) + 1) % LABELS.length]
}

function buildAnswers(questions: QuestionRow[]): SubmitAnswer[] {
  return questions.map((q) => {
    if (UNANSWERED.has(q.q_no)) {
      return { questionId: q.id, selectedLabel: null, timeSpentMs: 0, flagged: false }
    }
    const label = WRONG.has(q.q_no) ? wrongLabelOf(q.q_no) : answerOf(q.q_no)
    return { questionId: q.id, selectedLabel: label, timeSpentMs: 4200, flagged: q.q_no === 7 }
  })
}

let dir: string
let db: Database.Database
let attemptRepo: AttemptRepository
let paperId: number
let questions: QuestionRow[]

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'cet6-attempt-'))
  db = openDatabase(join(dir, 'test.db'))
  runMigrations(db, resolve('src/main/db/migrations'))

  paperId = createPaperRepository(db).upsert({
    paper: { year: 2025, month: 6, setNo: 1, title: '2025-06 测试卷' },
    questions: buildQuestions(),
    transcripts: []
  })

  questions = db
    .prepare(`SELECT id, q_no, answer_label FROM questions WHERE paper_id = ? ORDER BY q_no`)
    .all(paperId) as QuestionRow[]

  attemptRepo = createAttemptRepository(db)
})

afterAll(() => {
  db?.close()
  if (dir) rmSync(dir, { recursive: true, force: true })
})

function countRows(sql: string, ...params: unknown[]): number {
  return (db.prepare(sql).get(...params) as { cnt: number }).cnt
}

function wrongCountOf(questionId: number): number {
  const row = db
    .prepare(`SELECT wrong_count FROM wrong_book WHERE question_id = ?`)
    .get(questionId) as { wrong_count: number } | undefined
  return row?.wrong_count ?? 0
}

describe('AttemptRepository — 交卷主链路', () => {
  let firstAttemptId: number

  it('create：建 in_progress 会话，记录全卷题数', () => {
    firstAttemptId = attemptRepo.create(paperId, 'mock', questions.length)

    const row = db
      .prepare(`SELECT status, total_count FROM attempts WHERE id = ?`)
      .get(firstAttemptId) as { status: string; total_count: number }

    expect(row.status).toBe('in_progress')
    expect(row.total_count).toBe(25)
    // 开考不落作答数据
    expect(
      countRows(`SELECT COUNT(*) AS cnt FROM attempt_answers WHERE attempt_id = ?`, firstAttemptId)
    ).toBe(0)
  })

  it('未交卷时 findResult 返回 null（答案不下发）', () => {
    expect(attemptRepo.findResult(firstAttemptId)).toBeNull()
  })

  it('submit：13 对 / 3 空 / 9 错 → correctCount=13，scaledScore=129.2', () => {
    attemptRepo.submit(firstAttemptId, buildAnswers(questions))
    const result = attemptRepo.findResult(firstAttemptId)

    expect(result).not.toBeNull()
    expect(result?.totalCount).toBe(25)
    expect(result?.correctCount).toBe(13)
    expect(result?.scaledScore).toBe(129.2)
    expect(result?.mode).toBe('mock')
    expect(result?.paperId).toBe(paperId)
    expect(result?.durationMs).toBeGreaterThanOrEqual(0)
  })

  it('items：25 条、按 qNo 升序、未作答的 selectedLabel=null 且 isCorrect=false', () => {
    const result = attemptRepo.findResult(firstAttemptId)
    const items = result?.items ?? []

    expect(items).toHaveLength(25)
    expect(items.map((i) => i.qNo)).toEqual(Array.from({ length: 25 }, (_, i) => i + 1))

    for (const qNo of UNANSWERED) {
      const item = items.find((i) => i.qNo === qNo)
      expect(item?.selectedLabel).toBeNull()
      expect(item?.isCorrect).toBe(false)
    }

    // 正确答案随交卷下发，供错题回看
    expect(items.every((i) => i.answerLabel === answerOf(i.qNo))).toBe(true)
  })

  it('sectionStats：A 8/8、B 7/5、C 10/0', () => {
    const result = attemptRepo.findResult(firstAttemptId)
    expect(result?.sectionStats).toEqual([
      { code: 'A', total: 8, correct: 8 },
      { code: 'B', total: 7, correct: 5 },
      { code: 'C', total: 10, correct: 0 }
    ])
  })

  it('落库：attempt_answers 25 行、attempts 已 submitted、wrong_book 恰好 9 行且 wrong_count=1', () => {
    expect(
      countRows(`SELECT COUNT(*) AS cnt FROM attempt_answers WHERE attempt_id = ?`, firstAttemptId)
    ).toBe(25)

    const attempt = db
      .prepare(`SELECT status, finished_at, correct_count, scaled_score FROM attempts WHERE id = ?`)
      .get(firstAttemptId) as {
      status: string
      finished_at: string | null
      correct_count: number
      scaled_score: number
    }
    expect(attempt.status).toBe('submitted')
    expect(attempt.finished_at).not.toBeNull()
    expect(attempt.correct_count).toBe(13)
    expect(attempt.scaled_score).toBe(129.2)

    expect(countRows(`SELECT COUNT(*) AS cnt FROM wrong_book`)).toBe(9)
    const wrongIds = questions.filter((q) => WRONG.has(q.q_no)).map((q) => q.id)
    for (const id of wrongIds) expect(wrongCountOf(id)).toBe(1)

    // 答对的题一条都不该进错题本
    const correctIds = questions.filter((q) => !WRONG.has(q.q_no) && !UNANSWERED.has(q.q_no))
    for (const q of correctIds) expect(wrongCountOf(q.id)).toBe(0)
  })

  it('重复提交同一 attemptId：抛 [CONFLICT]，wrong_count 不被重复累加', () => {
    expect(() => attemptRepo.submit(firstAttemptId, buildAnswers(questions))).toThrow(
      /\[CONFLICT\]/
    )

    // 必须是 IpcFailure 实例且 code 为 CONFLICT。
    // 若这里退化成带前缀的普通 Error，IPC 层 guard 会再包一层 [DB]，
    // 渲染进程拿到的消息变成 `[DB] [CONFLICT] ...`，就无法按 code 判定。
    let thrown: unknown
    try {
      attemptRepo.submit(firstAttemptId, buildAnswers(questions))
    } catch (error) {
      thrown = error
    }
    expect((thrown as { code?: string }).code).toBe('CONFLICT')
    expect((thrown as Error).message.startsWith('[CONFLICT]')).toBe(true)

    expect(countRows(`SELECT COUNT(*) AS cnt FROM wrong_book`)).toBe(9)
    const wrongIds = questions.filter((q) => WRONG.has(q.q_no)).map((q) => q.id)
    for (const id of wrongIds) expect(wrongCountOf(id)).toBe(1)
    // 重复提交也不该多出作答行
    expect(
      countRows(`SELECT COUNT(*) AS cnt FROM attempt_answers WHERE attempt_id = ?`, firstAttemptId)
    ).toBe(25)
  })

  it('第二次答错同样 9 题：wrong_count 累加到 2，答对的题不进本', () => {
    const secondId = attemptRepo.create(paperId, 'practice', questions.length)
    attemptRepo.submit(secondId, buildAnswers(questions))

    expect(attemptRepo.findResult(secondId)?.correctCount).toBe(13)
    expect(countRows(`SELECT COUNT(*) AS cnt FROM wrong_book`)).toBe(9)
    const wrongIds = questions.filter((q) => WRONG.has(q.q_no)).map((q) => q.id)
    for (const id of wrongIds) expect(wrongCountOf(id)).toBe(2)
  })

  it('题目不属于本卷：抛 [VALIDATION]，不留下半成品', () => {
    const attemptId = attemptRepo.create(paperId, 'mock', questions.length)
    const foreign = [
      ...buildAnswers(questions).slice(0, 24),
      { questionId: 999_999, selectedLabel: 'A' as const, timeSpentMs: 0, flagged: false }
    ]

    expect(() => attemptRepo.submit(attemptId, foreign)).toThrow(/\[VALIDATION\]/)

    expect(
      countRows(`SELECT COUNT(*) AS cnt FROM attempt_answers WHERE attempt_id = ?`, attemptId)
    ).toBe(0)
    const status = (
      db.prepare(`SELECT status FROM attempts WHERE id = ?`).get(attemptId) as { status: string }
    ).status
    expect(status).toBe('in_progress')
  })

  it('事务原子性：写完 attempt_answers 后失败，整笔回滚', () => {
    const attemptId = attemptRepo.create(paperId, 'mock', questions.length)
    const beforeWrongRows = countRows(`SELECT COUNT(*) AS cnt FROM wrong_book`)

    // 在「更新 attempts」这一步注入失败：写答案已执行，更新状态时炸掉
    db.exec(`CREATE TRIGGER test_fail_attempt_update BEFORE UPDATE ON attempts
             WHEN NEW.status = 'submitted'
             BEGIN SELECT RAISE(ABORT, 'boom: 模拟交卷写库失败'); END`)

    try {
      expect(() => attemptRepo.submit(attemptId, buildAnswers(questions))).toThrow(/boom/)
    } finally {
      db.exec(`DROP TRIGGER IF EXISTS test_fail_attempt_update`)
    }

    // 前两步的写入必须一并回滚
    expect(
      countRows(`SELECT COUNT(*) AS cnt FROM attempt_answers WHERE attempt_id = ?`, attemptId)
    ).toBe(0)
    const row = db
      .prepare(`SELECT status, finished_at, correct_count FROM attempts WHERE id = ?`)
      .get(attemptId) as { status: string; finished_at: string | null; correct_count: number }
    expect(row.status).toBe('in_progress')
    expect(row.finished_at).toBeNull()
    expect(row.correct_count).toBe(0)
    // 第三步（错题本）根本不该执行
    expect(countRows(`SELECT COUNT(*) AS cnt FROM wrong_book`)).toBe(beforeWrongRows)

    // 失败后同一会话仍可正常交卷
    attemptRepo.submit(attemptId, buildAnswers(questions))
    expect(attemptRepo.findResult(attemptId)?.correctCount).toBe(13)
  })

  it('abandon：进行中可放弃，已提交的抛 [CONFLICT]', () => {
    const attemptId = attemptRepo.create(paperId, 'mock', questions.length)
    attemptRepo.abandon(attemptId)

    const status = (
      db.prepare(`SELECT status FROM attempts WHERE id = ?`).get(attemptId) as { status: string }
    ).status
    expect(status).toBe('abandoned')

    expect(() => attemptRepo.abandon(attemptId)).toThrow(/\[CONFLICT\]/)
    expect(() => attemptRepo.abandon(firstAttemptId)).toThrow(/\[CONFLICT\]/)
  })

  it('已放弃的会话不能提交', () => {
    const attemptId = attemptRepo.create(paperId, 'mock', questions.length)
    attemptRepo.abandon(attemptId)
    expect(() => attemptRepo.submit(attemptId, buildAnswers(questions))).toThrow(/\[CONFLICT\]/)
  })

  it('create：试卷不存在 / 试卷无题 → [NOT_FOUND]', () => {
    expect(() => attemptRepo.create(999_999, 'mock', 25)).toThrow(/\[NOT_FOUND\]/)

    const emptyPaperId = createPaperRepository(db).upsert({
      paper: { year: 2024, month: 12, setNo: 2, title: '空卷' },
      questions: [],
      transcripts: []
    })
    expect(() => attemptRepo.create(emptyPaperId, 'mock', 25)).toThrow(/\[NOT_FOUND\]/)
  })

  it('findResult：不存在的 attemptId 返回 null', () => {
    expect(attemptRepo.findResult(999_999)).toBeNull()
  })
})
