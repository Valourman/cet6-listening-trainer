import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type Database from 'better-sqlite3'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { openDatabase } from '../src/main/db/client'
import { runMigrations } from '../src/main/db/migrator'
import {
  createDrillRepository,
  type DrillRepository
} from '../src/main/db/repositories/drill.repository'
import type { DrillFilter } from '../src/shared/types/domain'

describe('DrillRepository 集成测试', () => {
  let tmpDir: string
  let db: Database.Database
  let drillRepo: DrillRepository

  beforeAll(() => {
    tmpDir = mkdtempSync(join(tmpdir(), 'cet6-drill-repo-test-'))
    const dbPath = join(tmpDir, 'test.db')
    db = openDatabase(dbPath)
    runMigrations(db, join(__dirname, '../src/main/db/migrations'))
    drillRepo = createDrillRepository(db)

    const now = '2026-06-01T12:00:00.000Z'
    // 准备基础试卷与题目
    db.prepare(
      `INSERT INTO papers (id, year, month, set_no, title, level, total_questions, imported_at)
       VALUES (1, 2026, 6, 1, '2026年6月第1套', 'CET6', 25, ?),
              (2, 2026, 6, 2, '2026年6月第2套', 'CET6', 25, ?),
              (3, 2026, 6, 1, '2026年6月第1套', 'CET4', 25, ?)`
    ).run(now, now, now)

    // 题目 101 (卷1, Sec A), 102 (卷1, Sec A), 201 (卷2, Sec B), 301 (卷3, CET4 Sec A 新闻题)
    db.prepare(
      `INSERT INTO questions (id, paper_id, section, q_no, type, answer_label, audio_start_ms, audio_end_ms)
       VALUES (101, 1, 'A', 1, 'long_conversation', 'A', 1000, 5000),
              (102, 1, 'A', 2, 'long_conversation', 'B', 5000, 9000),
              (201, 2, 'B', 1, 'passage', 'C', 2000, 6000),
              (301, 3, 'A', 1, 'news', 'D', 1500, 4500)`
    ).run()

    // 选项
    db.prepare(
      `INSERT INTO options (question_id, label, content)
       VALUES (101, 'A', 'Opt A'), (101, 'B', 'Opt B'),
              (102, 'A', 'Opt A'), (102, 'B', 'Opt B'),
              (201, 'A', 'Opt A'), (201, 'C', 'Opt C'),
              (301, 'A', 'Opt A'), (301, 'D', 'Opt D')`
    ).run()

    // 错题本初始化：
    // 101: wrong_count=2, mastered=0, tags=['长难句']
    // 102: wrong_count=1, mastered=1, tags=['转折词']
    // 201: wrong_count=3, mastered=0, tags=['长难句']
    // 301: wrong_count=1, mastered=0, tags=['新闻报道']
    db.prepare(
      `INSERT INTO wrong_book (question_id, wrong_count, last_wrong_at, mastered, tags, updated_at)
       VALUES (101, 2, '2026-06-01T10:00:00.000Z', 0, '["长难句"]', ?),
              (102, 1, '2026-06-01T09:00:00.000Z', 1, '["转折词"]', ?),
              (201, 3, '2026-06-01T11:00:00.000Z', 0, '["长难句"]', ?),
              (301, 1, '2026-06-01T11:30:00.000Z', 0, '["新闻报道"]', ?)`
    ).run(now, now, now, now)
  })

  afterAll(() => {
    try {
      db.close()
      rmSync(tmpDir, { recursive: true, force: true })
    } catch {
      // ignore
    }
  })

  it('compose：能按过滤条件跨卷抽取错题并生成会话', () => {
    const filter: DrillFilter = {
      tags: ['长难句'],
      count: 2
    }
    const result = drillRepo.compose(filter)
    expect(result.sessionId).toBeTruthy()
    expect(result.items).toHaveLength(2)
    // 101 和 201 属于长难句
    const qIds = result.items.map((i) => i.questionId)
    expect(qIds).toContain(101)
    expect(qIds).toContain(201)
    // 校验下发数据绝不含 answerLabel
    expect((result.items[0] as unknown as { answerLabel?: string }).answerLabel).toBeUndefined()
    // 校验包含题目跨卷信息
    expect(result.items.find((i) => i.questionId === 101)?.paperTitle).toBe('2026年6月第1套')
    expect(result.items.find((i) => i.questionId === 201)?.paperTitle).toBe('2026年6月第2套')
  })

  it('compose：支持 CET-4 news 新闻题型错题抽取', () => {
    const result = drillRepo.compose({ types: ['news'], count: 5 })
    expect(result.items).toHaveLength(1)
    expect(result.items[0].questionId).toBe(301)
    expect(result.items[0].type).toBe('news')
  })

  it('submit：事务内记录答题、更新 wrong_book 掌握度与错次', () => {
    const filter: DrillFilter = { count: 2 }
    const { sessionId } = drillRepo.compose(filter)

    // 101 答对（真实是 A），102 答错（选 A，真实是 B）
    const submitResult = drillRepo.submit(sessionId, [
      { questionId: 101, selectedLabel: 'A' },
      { questionId: 102, selectedLabel: 'A' }
    ])

    expect(submitResult.total).toBe(2)
    expect(submitResult.correct).toBe(1)
    const q101 = submitResult.perQuestion.find((q) => q.questionId === 101)
    expect(q101?.isCorrect).toBe(true)
    expect(q101?.answerLabel).toBe('A')

    const q102 = submitResult.perQuestion.find((q) => q.questionId === 102)
    expect(q102?.isCorrect).toBe(false)
    expect(q102?.answerLabel).toBe('B')

    // 检查 wrong_book 数据库：
    // 101 答对：mastered 从 0 升为 1
    const row101 = db
      .prepare('SELECT mastered, wrong_count FROM wrong_book WHERE question_id = 101')
      .get() as { mastered: number; wrong_count: number }
    expect(row101.mastered).toBe(1)
    expect(row101.wrong_count).toBe(2) // 答对错次不变

    // 102 答错：mastered 从 1 清零为 0，wrong_count 从 1 累加到 2
    const row102 = db
      .prepare('SELECT mastered, wrong_count FROM wrong_book WHERE question_id = 102')
      .get() as { mastered: number; wrong_count: number }
    expect(row102.mastered).toBe(0)
    expect(row102.wrong_count).toBe(2)

    // 重复提交同一已交卷会话应报错，防止重复累加掌握度与错次
    expect(() => drillRepo.submit(sessionId, [{ questionId: 101, selectedLabel: 'A' }])).toThrow(
      /已提交/
    )

    // 再次组卷并答对 101：mastered 从 1 升为 2
    const { sessionId: sessionId2 } = drillRepo.compose(filter)
    drillRepo.submit(sessionId2, [{ questionId: 101, selectedLabel: 'A' }])
    const row101v2 = db
      .prepare('SELECT mastered FROM wrong_book WHERE question_id = 101')
      .get() as { mastered: number }
    expect(row101v2.mastered).toBe(2)
  })

  it('history：可查询最近的组卷记录', () => {
    const history = drillRepo.listHistory(20)
    expect(history.length).toBeGreaterThan(0)
    expect(history[0].id).toBeTruthy()
  })

  it('compose：一套卷多段音频不会让同一题重复入选', () => {
    // papers ↔ audio_assets 是一对多。曾经用 LEFT JOIN 取音频，候选行会按音频条数
    // 放大：卷 1 的两道错题各出现两次，组卷结果里同一题被抽中两遍。
    const insertedAt = '2026-06-02T00:00:00.000Z'
    db.prepare(
      `INSERT INTO audio_assets (paper_id, file_path, format, duration_ms, created_at)
       VALUES (1, '2026-06/set1-part1.m4a', 'm4a', 600000, ?),
              (1, '2026-06/set1-part2.m4a', 'm4a', 600000, ?),
              (2, '2026-06/set2.m4a', 'm4a', 900000, ?)`
    ).run(insertedAt, insertedAt, insertedAt)

    const result = drillRepo.compose({ count: 10 })
    const qIds = result.items.map((i) => i.questionId)

    expect(qIds).toHaveLength(4)
    expect(new Set(qIds).size).toBe(qIds.length)
  })
})
