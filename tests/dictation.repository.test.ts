import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import type Database from 'better-sqlite3'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { openDatabase } from '../src/main/db/client'
import { runMigrations } from '../src/main/db/migrator'
import {
  createDictationRepository,
  type DictationRepository
} from '../src/main/db/repositories/dictation.repository'
import { createPaperRepository } from '../src/main/db/repositories/paper.repository'

describe('DictationRepository 集成测试', () => {
  let tempDir: string
  let db: Database.Database
  let repo: DictationRepository
  let paperId: number
  let transcriptId: number

  beforeAll(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'cet6-dictation-test-'))
    const dbPath = join(tempDir, 'test.db')
    db = openDatabase(dbPath)
    runMigrations(db, resolve(__dirname, '../src/main/db/migrations'))
    repo = createDictationRepository(db)

    const paperRow = db
      .prepare(
        `INSERT INTO papers (year, month, set_no, title, level, total_questions, imported_at)
         VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id`
      )
      .get(2024, 6, 1, '2024年6月六级真题（第1套）', 'CET6', 25, new Date().toISOString()) as {
      id: number
    }
    paperId = paperRow.id

    const transcriptRow = db
      .prepare(
        `INSERT INTO transcripts (paper_id, section, seq, text_en, text_zh, start_ms, end_ms, aligned)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`
      )
      .get(paperId, 'A', 1, 'Hello world', '你好世界', 1000, 3000, 1) as { id: number }
    transcriptId = transcriptRow.id
  })

  afterAll(() => {
    try {
      db?.close()
    } finally {
      rmSync(tempDir, { recursive: true, force: true })
    }
  })

  it('submit: 提交听写结果并正确落库', () => {
    const item = repo.submit({
      paperId,
      transcriptId,
      section: 'A',
      inputText: 'hello world',
      score: 1.0,
      passed: true
    })

    expect(item.id).toBeGreaterThan(0)
    expect(item.paperId).toBe(paperId)
    expect(item.transcriptId).toBe(transcriptId)
    expect(item.section).toBe('A')
    expect(item.inputText).toBe('hello world')
    expect(item.score).toBe(1.0)
    expect(item.passed).toBe(true)
    expect(typeof item.createdAt).toBe('string')
  })

  it('stats: 按 paperId 统计通过率与分 section 数据', () => {
    // 增加一个 Section B 且未通过的记录
    const t2 = db
      .prepare(
        `INSERT INTO transcripts (paper_id, section, seq, text_en, text_zh, start_ms, end_ms, aligned)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`
      )
      .get(paperId, 'B', 2, 'Second sentence', '第二句', 4000, 6000, 1) as { id: number }

    repo.submit({
      paperId,
      transcriptId: t2.id,
      section: 'B',
      inputText: 'second',
      score: 0.5,
      passed: false
    })

    const stats = repo.getStats(paperId)
    expect(stats.paperId).toBe(paperId)
    expect(stats.totalCount).toBe(2)
    expect(stats.passedCount).toBe(1)
    expect(stats.passRate).toBe(0.5)

    const secA = stats.sectionStats.find((s) => s.section === 'A')
    const secB = stats.sectionStats.find((s) => s.section === 'B')
    expect(secA?.passedCount).toBe(1)
    expect(secA?.totalCount).toBe(1)
    expect(secA?.passRate).toBe(1.0)
    expect(secB?.passedCount).toBe(0)
    expect(secB?.totalCount).toBe(1)
    expect(secB?.passRate).toBe(0)
  })
})
