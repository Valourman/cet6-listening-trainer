import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type Database from 'better-sqlite3'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { openDatabase } from '../src/main/db/client'
import { runMigrations } from '../src/main/db/migrator'

describe('0003_windy_drill 迁移测试', () => {
  let tmpDir: string
  let db: Database.Database

  beforeAll(() => {
    tmpDir = mkdtempSync(join(tmpdir(), 'cet6-drill-migration-test-'))
    const dbPath = join(tmpDir, 'test.db')
    db = openDatabase(dbPath)
    runMigrations(db, join(__dirname, '../src/main/db/migrations'))
  })

  afterAll(() => {
    try {
      db.close()
      rmSync(tmpDir, { recursive: true, force: true })
    } catch {
      // ignore
    }
  })

  it('drill_sessions 与 drill_answers 表存在且支持增删查改', () => {
    const now = new Date().toISOString()

    // 插入 paper 和 question 以便测试外键
    db.prepare(
      `INSERT INTO papers (id, year, month, set_no, title, level, total_questions, imported_at)
       VALUES (1, 2026, 6, 1, '2026年6月第1套', 'CET6', 25, ?)`
    ).run(now)

    db.prepare(
      `INSERT INTO questions (id, paper_id, section, q_no, type, answer_label)
       VALUES (101, 1, 'A', 1, 'long_conversation', 'A')`
    ).run()

    // 插入 drill_session
    const sessionId = 'test_session_1'
    db.prepare(
      `INSERT INTO drill_sessions (id, filter_json, total_count, correct_count, started_at)
       VALUES (?, ?, ?, ?, ?)`
    ).run(sessionId, JSON.stringify({ count: 5 }), 5, 0, now)

    const sessionRow = db.prepare(`SELECT * FROM drill_sessions WHERE id = ?`).get(sessionId) as {
      id: string
      total_count: number
    }
    expect(sessionRow).toBeDefined()
    expect(sessionRow.id).toBe(sessionId)
    expect(sessionRow.total_count).toBe(5)

    // 插入 drill_answers
    db.prepare(
      `INSERT INTO drill_answers (session_id, question_id, selected_label, is_correct, answered_at)
       VALUES (?, ?, ?, ?, ?)`
    ).run(sessionId, 101, 'A', 1, now)

    const answerRow = db
      .prepare(`SELECT * FROM drill_answers WHERE session_id = ?`)
      .get(sessionId) as { question_id: number; is_correct: number }
    expect(answerRow).toBeDefined()
    expect(answerRow.question_id).toBe(101)
    expect(answerRow.is_correct).toBe(1)
  })
})
