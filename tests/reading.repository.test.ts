import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import type Database from 'better-sqlite3'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { openDatabase } from '../src/main/db/client'
import { runMigrations } from '../src/main/db/migrator'
import { syncReadingFromBank } from '../src/main/db/seed-sync'
import { createReadingRepository } from '../src/main/db/repositories/reading.repository'
import { calculateReadingScore } from '../src/main/services/reading/reading-scoring.service'

describe('Phase 3A 四六级阅读数据与仓储测试', () => {
  let tmpDir: string
  let db: Database.Database

  beforeAll(() => {
    tmpDir = mkdtempSync(join(tmpdir(), 'cet6-reading-test-'))
    db = openDatabase(join(tmpDir, 'reading.db'))
    runMigrations(db, resolve('src/main/db/migrations'))
  })

  afterAll(() => {
    try {
      db.close()
    } finally {
      rmSync(tmpDir, { recursive: true, force: true })
    }
  })

  it('calculateReadingScore 精确按 3.55 / 7.1 / 14.2 计分且满分 248.5', () => {
    const allCorrect = [
      ...Array.from({ length: 10 }, () => ({ sectionCode: 'A' as const, isCorrect: true })),
      ...Array.from({ length: 10 }, () => ({ sectionCode: 'B' as const, isCorrect: true })),
      ...Array.from({ length: 5 }, () => ({ sectionCode: 'C1' as const, isCorrect: true })),
      ...Array.from({ length: 5 }, () => ({ sectionCode: 'C2' as const, isCorrect: true }))
    ]
    const res = calculateReadingScore(allCorrect)
    expect(res.totalCount).toBe(30)
    expect(res.correctCount).toBe(30)
    expect(res.scaledScore).toBe(248.5)
    expect(res.maxScaledScore).toBe(248.5)
  })

  it('syncReadingFromBank 同步真实 reading-bank.json，getPaper 脱敏下发，submit 事务判分入库', () => {
    const bankPath = resolve('resources/reading-bank.json')
    const r1 = syncReadingFromBank(db, bankPath)
    expect(r1.skippedBySignature).toBe(false)
    expect(r1.addedPapers).toBeGreaterThanOrEqual(70)

    const r2 = syncReadingFromBank(db, bankPath)
    expect(r2.skippedBySignature).toBe(true)

    const repo = createReadingRepository(db)
    const cet4List = repo.listPapers({ level: 'CET4' })
    const cet6List = repo.listPapers({ level: 'CET6' })
    expect(cet4List.length).toBeGreaterThanOrEqual(45)
    expect(cet6List.length).toBeGreaterThanOrEqual(25)

    const paperId = cet4List[0]!.id
    const detail = repo.getPaper(paperId, 'full')
    expect(detail.passages).toHaveLength(4)
    expect(detail.passages[0]!.wordBank).toHaveLength(15)

    // 确认作答态严禁泄露 answerLabel 与 explanation
    for (const sec of detail.passages) {
      for (const q of sec.questions) {
        expect('answerLabel' in q).toBe(false)
        expect('explanation' in q).toBe(false)
      }
    }

    // 查真实答案来测交卷判分
    const trueAnswers = db
      .prepare(`SELECT id, answer_label FROM reading_questions WHERE paper_id = ? ORDER BY q_no`)
      .all(paperId) as Array<{ id: number; answer_label: string }>

    const submitRes = repo.submit({
      paperId,
      scope: 'full',
      mode: 'mock',
      durationMs: 1200000,
      answers: trueAnswers.map((row) => ({
        questionId: row.id,
        selectedLabel: row.answer_label
      }))
    })

    expect(submitRes.correctCount).toBe(30)
    expect(submitRes.scaledScore).toBe(248.5)

    const fetchedRes = repo.getResult(submitRes.attemptId)
    expect(fetchedRes.scaledScore).toBe(248.5)
    expect(fetchedRes.items).toHaveLength(30)

    const actCount = (
      db.prepare(`SELECT COUNT(*) AS n FROM activity_log WHERE kind = 'reading'`).get() as {
        n: number
      }
    ).n
    expect(actCount).toBe(1)
  })
})
