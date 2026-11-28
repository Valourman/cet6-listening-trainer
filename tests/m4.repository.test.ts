import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import type Database from 'better-sqlite3'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { openDatabase } from '../src/main/db/client'
import { runMigrations } from '../src/main/db/migrator'
import { createPaperRepository } from '../src/main/db/repositories/paper.repository'
import {
  createWrongBookRepository,
  type WrongBookRepository
} from '../src/main/db/repositories/wrongbook.repository'
import {
  createStatsRepository,
  type StatsRepository
} from '../src/main/db/repositories/stats.repository'
import { IPC } from '../src/shared/ipc-channels'
import type { QuestionUpsertInput, SectionCode } from '../src/shared/types/domain'

/**
 * M4 仓储集成测试：错题本 list/update 与统计 overview。
 *
 * 全程跑在 os.tmpdir() 下的独立库文件上，绝不触碰 %APPDATA% 主库。
 * 所有仓储都走工厂函数（createXxxRepository(db)），避免加载 electron 单例。
 */

const DAY_MS = 86_400_000
/** 固定「今天」，让 range 边界与 streak 判定完全可预测 */
const NOW = new Date('2026-06-15T12:00:00.000Z')
const clock = (): Date => new Date(NOW)

const LABELS = ['A', 'B', 'C', 'D'] as const

function answerOf(qNo: number): string {
  return LABELS[(qNo - 1) % LABELS.length]
}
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

/** 相对 NOW 第 daysAgo 天的 UTC 10:00，返回 ISO 串 */
function at(daysAgo: number): string {
  const d = new Date(NOW.getTime() - daysAgo * DAY_MS)
  d.setUTCHours(10, 0, 0, 0)
  return d.toISOString()
}
function dayLabel(daysAgo: number): string {
  return at(daysAgo).slice(0, 10)
}

interface SessionDef {
  paperId: number
  questionIds: number[]
  startedAt: string
  correctCount: number
  durationMs: number
}

/** 一批已提交会话：每会话为全卷 25 题各写一行作答，前 correctCount 题判对 */
function insertSessions(db: Database.Database, defs: SessionDef[]): void {
  const run = db.transaction(() => {
    const insAttempt = db.prepare(
      `INSERT INTO attempts (paper_id, mode, status, started_at, finished_at, duration_ms, total_count, correct_count, scaled_score)
       VALUES (?, 'mock', 'submitted', ?, ?, ?, ?, ?, 0)`
    )
    const insAnswer = db.prepare(
      `INSERT INTO attempt_answers (attempt_id, question_id, selected_label, is_correct, time_spent_ms, flagged)
       VALUES (?, ?, 'A', ?, 0, 0)`
    )
    for (const d of defs) {
      const info = insAttempt.run(
        d.paperId,
        d.startedAt,
        d.startedAt,
        d.durationMs,
        d.questionIds.length,
        d.correctCount
      )
      const attemptId = Number(info.lastInsertRowid)
      d.questionIds.forEach((qid, i) => insAnswer.run(attemptId, qid, i < d.correctCount ? 1 : 0))
    }
  })
  run()
}

interface WrongDef {
  p: number
  qNo: number
  k: number
  mastered: 0 | 1 | 2
  note: string | null
  tags: string[] | string | null
}

/** k 越小 = last_wrong_at 越新；tags 刻意混入 NULL / 空串 / 坏 JSON / 空数组 / 子串干扰项 */
const WRONG_DEFS: WrongDef[] = [
  { p: 0, qNo: 1, k: 0, mastered: 0, note: 'note-0', tags: ['词汇', '长难句'] },
  { p: 0, qNo: 2, k: 1, mastered: 1, note: null, tags: ['词汇'] },
  { p: 0, qNo: 3, k: 2, mastered: 2, note: 'note-2', tags: ['粗心', '词汇'] },
  { p: 0, qNo: 9, k: 3, mastered: 0, note: null, tags: null },
  { p: 0, qNo: 10, k: 4, mastered: 1, note: 'note-4', tags: '' },
  { p: 0, qNo: 16, k: 5, mastered: 0, note: null, tags: 'not-json' },
  { p: 0, qNo: 17, k: 6, mastered: 2, note: 'note-6', tags: '[]' },
  { p: 1, qNo: 1, k: 7, mastered: 0, note: null, tags: ['连读弱读'] },
  { p: 1, qNo: 4, k: 8, mastered: 1, note: 'note-8', tags: ['词汇', '连读弱读'] },
  { p: 1, qNo: 9, k: 9, mastered: 0, note: null, tags: ['背景知识'] },
  { p: 2, qNo: 5, k: 10, mastered: 2, note: 'note-10', tags: ['粗心'] },
  { p: 2, qNo: 20, k: 11, mastered: 1, note: null, tags: ['长难句', '背景知识'] },
  { p: 2, qNo: 21, k: 12, mastered: 0, note: null, tags: ['核心词汇'] }
]

function tagsToDb(tags: WrongDef['tags']): string | null {
  return Array.isArray(tags) ? JSON.stringify(tags) : tags
}

interface WrongRow {
  wrong_count: number
  last_wrong_at: string
  mastered: number
  note: string | null
  tags: string | null
  updated_at: string
}
function readWrong(db: Database.Database, questionId: number): WrongRow {
  return db
    .prepare(
      `SELECT wrong_count, last_wrong_at, mastered, note, tags, updated_at FROM wrong_book WHERE question_id = ?`
    )
    .get(questionId) as WrongRow
}

// ---------------------------------------------------------------------------
// 主库夹具：3 套卷 × 25 题、5 次已提交会话（跨 7d/30d/90d 边界）、13 行错题
// ---------------------------------------------------------------------------

let mainDir: string
let mainDb: Database.Database
let wrongBook: WrongBookRepository
let stats: StatsRepository
let byPaper: number[][]
let wrongIdsInOrder: number[]

const SESSION_DEFS = [
  { daysAgo: 0, paperIdx: 0, correct: 10, duration: 1000 },
  { daysAgo: 2, paperIdx: 1, correct: 15, duration: 2000 },
  { daysAgo: 9, paperIdx: 2, correct: 5, duration: 3000 },
  { daysAgo: 40, paperIdx: 0, correct: 20, duration: 4000 },
  { daysAgo: 120, paperIdx: 1, correct: 25, duration: 5000 }
]

function wid(p: number, qNo: number): number {
  return byPaper[p][qNo - 1]
}

beforeAll(() => {
  mainDir = mkdtempSync(join(tmpdir(), 'cet6-m4-'))
  mainDb = openDatabase(join(mainDir, 'main.db'))
  runMigrations(mainDb, resolve('src/main/db/migrations'))

  const paperRepo = createPaperRepository(mainDb)
  const paperIds = [0, 1, 2].map((i) =>
    paperRepo.upsert({
      paper: { year: 2020 + i, month: 6, setNo: 1, title: `测试卷 ${i + 1}` },
      questions: buildQuestions(),
      transcripts: []
    })
  )

  const rows = mainDb
    .prepare(`SELECT id, paper_id, q_no FROM questions ORDER BY paper_id, q_no`)
    .all() as { id: number; paper_id: number; q_no: number }[]
  byPaper = paperIds.map((pid) => rows.filter((r) => r.paper_id === pid).map((r) => r.id))

  insertSessions(
    mainDb,
    SESSION_DEFS.map((d) => ({
      paperId: paperIds[d.paperIdx],
      questionIds: byPaper[d.paperIdx],
      startedAt: at(d.daysAgo),
      correctCount: d.correct,
      durationMs: d.duration
    }))
  )

  const insWrong = mainDb.prepare(
    `INSERT INTO wrong_book (question_id, wrong_count, last_wrong_at, mastered, note, tags, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  )
  for (const r of WRONG_DEFS) {
    const lastWrongAt = new Date(NOW.getTime() - r.k * 3_600_000).toISOString()
    insWrong.run(
      wid(r.p, r.qNo),
      r.k + 1,
      lastWrongAt,
      r.mastered,
      r.note,
      tagsToDb(r.tags),
      lastWrongAt
    )
  }
  wrongIdsInOrder = WRONG_DEFS.map((r) => wid(r.p, r.qNo))

  wrongBook = createWrongBookRepository(mainDb)
  stats = createStatsRepository(mainDb, clock)
})

afterAll(() => {
  mainDb?.close()
  if (mainDir) rmSync(mainDir, { recursive: true, force: true })
})

// ---------------------------------------------------------------------------
describe('WrongBookRepository.list', () => {
  it('默认按「最近错」倒序返回全部 13 行（limit 默认 50、offset 默认 0）', () => {
    const items = wrongBook.list({})
    expect(items).toHaveLength(13)
    expect(items.map((i) => i.questionId)).toEqual(wrongIdsInOrder)
    // last_wrong_at 严格递减
    for (let i = 1; i < items.length; i++) {
      expect(Date.parse(items[i - 1].lastWrongAt)).toBeGreaterThanOrEqual(
        Date.parse(items[i].lastWrongAt)
      )
    }
  })

  it('JOIN 出题目侧字段：paperTitle / qNo / section / stem / answerLabel / options(按 label 排序)', () => {
    const first = wrongBook.list({ limit: 1 })[0]
    expect(first.questionId).toBe(wid(0, 1))
    expect(first.qNo).toBe(1)
    expect(first.paperTitle).toBe('测试卷 1')
    expect(first.section).toBe('A')
    expect(first.answerLabel).toBe('A') // 复习场景允许下发答案
    expect(first.options.map((o) => o.label)).toEqual(['A', 'B', 'C', 'D'])
    expect(first.options.every((o) => o.content.length > 0)).toBe(true)
    expect(first.wrongCount).toBe(1)
  })

  it('筛选 mastered：=2 命中 3 行', () => {
    const items = wrongBook.list({ mastered: 2 })
    expect(items.map((i) => i.questionId)).toEqual([wid(0, 3), wid(0, 17), wid(2, 5)])
    expect(items.every((i) => i.mastered === 2)).toBe(true)
  })

  it('筛选 section：A=6 / B=3 / C=4', () => {
    expect(wrongBook.list({ section: 'A' })).toHaveLength(6)
    expect(wrongBook.list({ section: 'B' })).toHaveLength(3)
    expect(wrongBook.list({ section: 'C' })).toHaveLength(4)
    expect(wrongBook.list({ section: 'A' }).every((i) => i.section === 'A')).toBe(true)
  })

  it('筛选 tag 用 json_each 精确匹配：词汇=4 且不含「核心词汇」子串行', () => {
    const items = wrongBook.list({ tag: '词汇' })
    expect(items).toHaveLength(4)
    expect(items.map((i) => i.questionId)).not.toContain(wid(2, 21)) // ['核心词汇'] 不该被 LIKE 命中
    expect(wrongBook.list({ tag: '长难' })).toHaveLength(0) // 不完整元素名，子串也不能命中
    expect(wrongBook.list({ tag: '连读弱读' })).toHaveLength(2)
  })

  it('分页：limit/offset 生效，负数被钳到默认值，不抛', () => {
    expect(wrongBook.list({ limit: 3 }).map((i) => i.questionId)).toEqual(
      wrongIdsInOrder.slice(0, 3)
    )
    expect(wrongBook.list({ limit: 3, offset: 3 }).map((i) => i.questionId)).toEqual(
      wrongIdsInOrder.slice(3, 6)
    )
    expect(wrongBook.list({ limit: -5, offset: -9 })).toHaveLength(13)
  })

  it('tags 为 NULL / 空串 / 坏 JSON / 空数组时不抛，一律解析成 []', () => {
    const items = wrongBook.list({})
    for (const k of [3, 4, 5, 6]) {
      expect(items[k].tags).toEqual([])
    }
    // 带标签的行照常解析
    expect(items[0].tags).toEqual(['词汇', '长难句'])
  })

  it('组合筛选（section + tag + mastered）取交集', () => {
    const items = wrongBook.list({ section: 'C', tag: '长难句', mastered: 1 })
    expect(items.map((i) => i.questionId)).toEqual([wid(2, 20)])
  })
})

// ---------------------------------------------------------------------------
describe('StatsRepository.overview（主库夹具）', () => {
  it('四个 range 都返回结构完整的结果，totalAttempts 依次 2/3/4/5', () => {
    const expected: Record<string, number> = { '7d': 2, '30d': 3, '90d': 4, all: 5 }
    for (const range of ['7d', '30d', '90d', 'all'] as const) {
      const o = stats.overview(range)
      expect(o.totalAttempts).toBe(expected[range])
      expect(typeof o.totalStudyMs).toBe('number')
      expect(typeof o.streakDays).toBe('number')
      expect(Array.isArray(o.accuracyTrend)).toBe(true)
      expect(Array.isArray(o.sectionAccuracy)).toBe(true)
      expect(Array.isArray(o.typeAccuracy)).toBe(true)
      expect(Array.isArray(o.wrongByTag)).toBe(true)
      expect(o.accuracyTrend.every((p) => p.accuracy >= 0 && p.accuracy <= 1)).toBe(true)
      expect(o.sectionAccuracy.every((s) => s.accuracy >= 0 && s.accuracy <= 1)).toBe(true)
      expect(o.typeAccuracy.every((t) => t.accuracy >= 0 && t.accuracy <= 1)).toBe(true)
    }
  })

  it('range 边界：totalStudyMs 随窗口累加', () => {
    expect(stats.overview('7d').totalStudyMs).toBe(3000)
    expect(stats.overview('30d').totalStudyMs).toBe(6000)
    expect(stats.overview('90d').totalStudyMs).toBe(10000)
    expect(stats.overview('all').totalStudyMs).toBe(15000)
  })

  it('accuracyTrend：按日期升序，每点 count=25、accuracy 与手算 correct/25 对得上', () => {
    const expected = [
      { date: dayLabel(120), accuracy: 25 / 25, count: 25 },
      { date: dayLabel(40), accuracy: 20 / 25, count: 25 },
      { date: dayLabel(9), accuracy: 5 / 25, count: 25 },
      { date: dayLabel(2), accuracy: 15 / 25, count: 25 },
      { date: dayLabel(0), accuracy: 10 / 25, count: 25 }
    ]
    const trend = stats.overview('all').accuracyTrend
    expect(trend).toHaveLength(5)
    trend.forEach((p, i) => {
      expect(p.date).toBe(expected[i].date)
      expect(p.count).toBe(expected[i].count)
      expect(p.accuracy).toBeCloseTo(expected[i].accuracy, 10)
    })
    // '7d' 只剩 6/13、6/15 两点
    expect(stats.overview('7d').accuracyTrend.map((p) => p.date)).toEqual([
      dayLabel(2),
      dayLabel(0)
    ])
  })

  it('sectionAccuracy / typeAccuracy：三分组齐全、total 合计 125、accuracy 落在 [0,1]', () => {
    const o = stats.overview('all')
    expect(o.sectionAccuracy.map((s) => s.code).sort()).toEqual(['A', 'B', 'C'])
    expect(o.sectionAccuracy.reduce((n, s) => n + s.total, 0)).toBe(125)
    expect(o.typeAccuracy.map((t) => t.type).sort()).toEqual([
      'lecture',
      'long_conversation',
      'passage'
    ])
    expect(o.typeAccuracy.reduce((n, t) => n + t.total, 0)).toBe(125)
  })

  it('wrongByTag：json_each 聚合、按 count 降序、无标签错题不计入', () => {
    const list = stats.overview('all').wrongByTag
    const map = Object.fromEntries(list.map((x) => [x.tag, x.count]))
    expect(map).toEqual({
      词汇: 4,
      长难句: 2,
      粗心: 2,
      连读弱读: 2,
      背景知识: 2,
      核心词汇: 1
    })
    expect(list[0]).toEqual({ tag: '词汇', count: 4 })
    expect(list).toHaveLength(6)
    for (let i = 1; i < list.length; i++) {
      expect(list[i - 1].count).toBeGreaterThanOrEqual(list[i].count)
    }
    expect(list.every((x) => x.tag.length > 0)).toBe(true)
  })

  it('按 mode 筛选：mock 命中 5 条，practice 命中 0 条，未传 mode 统计全部', () => {
    expect(stats.overview('all', 'mock').totalAttempts).toBe(5)
    expect(stats.overview('all', 'practice').totalAttempts).toBe(0)
    expect(stats.overview('all').totalAttempts).toBe(5)
    expect(stats.overview('7d', 'mock').totalAttempts).toBe(2)
    expect(stats.overview('7d', 'practice').totalAttempts).toBe(0)
  })
})

// ---------------------------------------------------------------------------
describe('WrongBookRepository.update', () => {
  it('只更新 patch 传入的字段（mastered），note/tags/wrong_count/last_wrong_at 不动，updated_at 刷新', () => {
    const qid = wid(0, 1)
    const before = readWrong(mainDb, qid)
    wrongBook.update(qid, { mastered: 2 })
    const after = readWrong(mainDb, qid)
    expect(after.mastered).toBe(2)
    expect(after.note).toBe(before.note)
    expect(after.tags).toBe(before.tags)
    expect(after.wrong_count).toBe(before.wrong_count)
    expect(after.last_wrong_at).toBe(before.last_wrong_at)
    expect(Date.parse(after.updated_at)).toBeGreaterThan(Date.parse(before.updated_at))
  })

  it('note 可传 null 清空，其他字段不动', () => {
    const qid = wid(0, 3)
    expect(readWrong(mainDb, qid).note).toBe('note-2')
    wrongBook.update(qid, { note: null })
    const after = readWrong(mainDb, qid)
    expect(after.note).toBeNull()
    expect(after.mastered).toBe(2)
    expect(after.tags).toBe('["粗心","词汇"]')
  })

  it('tags 规范化：trim / 去空 / 去重 / 单项≤20 / 最多 10 个，写库为 JSON 字符串', () => {
    const qid = wid(2, 5)
    const long = 'x'.repeat(30)
    wrongBook.update(qid, {
      tags: [
        ' 词汇 ',
        '词汇',
        '',
        '   ',
        '长难句',
        long,
        ...Array.from({ length: 15 }, (_, i) => `t${i}`)
      ]
    })
    const stored = JSON.parse(readWrong(mainDb, qid).tags as string) as string[]
    expect(stored).toEqual([
      '词汇',
      '长难句',
      'x'.repeat(20),
      't0',
      't1',
      't2',
      't3',
      't4',
      't5',
      't6'
    ])
    expect(stored).toHaveLength(10)
    // 经 list 解析后也是同一组标签
    expect(wrongBook.list({ tag: '词汇' }).some((i) => i.questionId === qid)).toBe(true)
    // 其余字段不受影响
    expect(readWrong(mainDb, qid).note).toBe('note-10')
  })

  it('不存在的 questionId 抛 [NOT_FOUND]，且是 IpcFailure（不会被 guard 再包 [DB]）', () => {
    expect(() => wrongBook.update(999_999, { mastered: 1 })).toThrow(/\[NOT_FOUND\]/)
    let thrown: unknown
    try {
      wrongBook.update(999_999, { mastered: 1 })
    } catch (e) {
      thrown = e
    }
    expect((thrown as { code?: string }).code).toBe('NOT_FOUND')
    expect((thrown as Error).message.startsWith('[NOT_FOUND]')).toBe(true)
  })
})

// ---------------------------------------------------------------------------
// 辅助库：空库零值 / streak 连续与中断 / 500 条性能基准
// ---------------------------------------------------------------------------
describe('StatsRepository 补充（独立辅助库）', () => {
  let auxDir: string
  let auxDb: Database.Database
  let auxStats: StatsRepository
  let auxPaperId: number
  let auxQids: number[]

  function reset(): void {
    auxDb.exec(`DELETE FROM attempt_answers; DELETE FROM attempts; DELETE FROM wrong_book;`)
  }

  beforeAll(() => {
    auxDir = mkdtempSync(join(tmpdir(), 'cet6-m4-aux-'))
    auxDb = openDatabase(join(auxDir, 'aux.db'))
    runMigrations(auxDb, resolve('src/main/db/migrations'))
    auxPaperId = createPaperRepository(auxDb).upsert({
      paper: { year: 2031, month: 1, setNo: 1, title: 'AUX' },
      questions: buildQuestions(),
      transcripts: []
    })
    auxQids = (
      auxDb
        .prepare(`SELECT id FROM questions WHERE paper_id = ? ORDER BY q_no`)
        .all(auxPaperId) as { id: number }[]
    ).map((r) => r.id)
    auxStats = createStatsRepository(auxDb, clock)
  })

  afterAll(() => {
    auxDb?.close()
    if (auxDir) rmSync(auxDir, { recursive: true, force: true })
  })

  function sessionsOn(days: number[]): void {
    reset()
    insertSessions(
      auxDb,
      days.map((d) => ({
        paperId: auxPaperId,
        questionIds: auxQids,
        startedAt: at(d),
        correctCount: 10,
        durationMs: 1000
      }))
    )
  }

  it('空库返回结构完整的零值', () => {
    reset()
    expect(auxStats.overview('all')).toMatchObject({
      totalAttempts: 0,
      totalStudyMs: 0,
      streakDays: 0,
      accuracyTrend: [],
      sectionAccuracy: [],
      typeAccuracy: [],
      wrongByTag: [],
      overall: {
        totalStudyMs: 0,
        activeDays: 0,
        streakDays: 0,
        totalSessions: 0,
        estimatedTotalScore: null,
        measuredSubjects: 0,
        dailyActivity: []
      },
      writingTranslation: { totalSubmissions: 0 },
      reading: { totalAttempts: 0 },
      mockExam: { totalSessions: 0 },
      vocab: { personalTotal: 0, wordbookLearned: 0, reviewedInRange: 0 }
    })
  })

  it('streakDays 连续：今天起 6 天连续 = 6', () => {
    sessionsOn([0, 1, 2, 3, 4, 5])
    expect(auxStats.overview('all').streakDays).toBe(6)
  })

  it('streakDays 今天没记录：从昨天起算，仍得 6', () => {
    sessionsOn([1, 2, 3, 4, 5, 6])
    expect(auxStats.overview('all').streakDays).toBe(6)
  })

  it('streakDays 中断：6/13 缺口，只数到 6/14 = 2', () => {
    sessionsOn([0, 1, 3])
    expect(auxStats.overview('all').streakDays).toBe(2)
  })

  it("性能：500 条已提交会话（12500 答题）下 overview('all') < 300ms", () => {
    reset()
    insertSessions(
      auxDb,
      Array.from({ length: 500 }, (_, i) => ({
        paperId: auxPaperId,
        questionIds: auxQids,
        startedAt: at(i % 90),
        correctCount: i % 26,
        durationMs: 1000
      }))
    )
    const t0 = performance.now()
    const o = auxStats.overview('all')
    const elapsed = performance.now() - t0
    console.log(`[M4 基准] 500 会话 / 12500 答题 overview('all') = ${elapsed.toFixed(1)}ms`)
    expect(o.totalAttempts).toBe(500)
    expect(elapsed).toBeLessThan(300)
  })
})

// ---------------------------------------------------------------------------
// IPC 三通道冒烟：mock electron / getDb，真正触发已注册 handler
// ---------------------------------------------------------------------------
describe('M4 IPC 三通道', () => {
  let ipcDir: string
  let ipcDb: Database.Database
  let handlers: Map<string, (event: unknown, raw: unknown) => unknown>
  let ipcQuestionId: number

  beforeAll(async () => {
    ipcDir = mkdtempSync(join(tmpdir(), 'cet6-m4-ipc-'))
    ipcDb = openDatabase(join(ipcDir, 'ipc.db'))
    runMigrations(ipcDb, resolve('src/main/db/migrations'))

    const pid = Number(
      ipcDb
        .prepare(
          `INSERT INTO papers (year, month, set_no, title, level, total_questions, imported_at)
           VALUES (2032, 1, 1, 'IPC', 'CET6', 1, '2026-01-01')`
        )
        .run().lastInsertRowid
    )
    ipcQuestionId = Number(
      ipcDb
        .prepare(
          `INSERT INTO questions (paper_id, section, q_no, type, answer_label)
           VALUES (?, 'A', 1, 'long_conversation', 'A')`
        )
        .run(pid).lastInsertRowid
    )
    for (const label of LABELS) {
      ipcDb
        .prepare(`INSERT INTO options (question_id, label, content) VALUES (?, ?, ?)`)
        .run(ipcQuestionId, label, `opt ${label}`)
    }
    const aid = Number(
      ipcDb
        .prepare(
          `INSERT INTO attempts (paper_id, mode, status, started_at, duration_ms, total_count, correct_count)
           VALUES (?, 'mock', 'submitted', ?, 1000, 1, 1)`
        )
        .run(pid, at(0)).lastInsertRowid
    )
    ipcDb
      .prepare(
        `INSERT INTO attempt_answers (attempt_id, question_id, selected_label, is_correct) VALUES (?, ?, 'A', 1)`
      )
      .run(aid, ipcQuestionId)
    ipcDb
      .prepare(
        `INSERT INTO wrong_book (question_id, wrong_count, last_wrong_at, mastered, note, tags, updated_at)
         VALUES (?, 1, ?, 0, NULL, '["词汇"]', ?)`
      )
      .run(ipcQuestionId, at(0), at(0))

    handlers = new Map()
    vi.resetModules()
    vi.doMock('electron', () => ({
      ipcMain: {
        handle: (ch: string, fn: (event: unknown, raw: unknown) => unknown) => handlers.set(ch, fn)
      }
    }))
    vi.doMock('../src/main/db/index', () => ({ getDb: () => ipcDb }))
    const { registerWrongBookIpc } = await import('../src/main/ipc/wrongbook.ipc')
    const { registerStatsIpc } = await import('../src/main/ipc/stats.ipc')
    registerWrongBookIpc()
    registerStatsIpc()
  })

  afterAll(() => {
    vi.doUnmock('electron')
    vi.doUnmock('../src/main/db/index')
    vi.resetModules()
    ipcDb?.close()
    if (ipcDir) rmSync(ipcDir, { recursive: true, force: true })
  })

  it('三个通道都完成注册', () => {
    expect(handlers.has(IPC.WRONGBOOK_LIST)).toBe(true)
    expect(handlers.has(IPC.WRONGBOOK_UPDATE)).toBe(true)
    expect(handlers.has(IPC.STATS_OVERVIEW)).toBe(true)
  })

  it('wrongbook:list 返回 WrongBookItem[]', async () => {
    const out = (await handlers.get(IPC.WRONGBOOK_LIST)!(null, {})) as unknown[]
    expect(Array.isArray(out)).toBe(true)
    expect(out).toHaveLength(1)
    expect((out[0] as { answerLabel: string }).answerLabel).toBe('A')
  })

  it('wrongbook:update 成功写库，patch 为空 / 非法入参抛 [VALIDATION]', async () => {
    await handlers.get(IPC.WRONGBOOK_UPDATE)!(null, {
      questionId: ipcQuestionId,
      patch: { mastered: 2, tags: ['词汇', '长难句'] }
    })
    const row = ipcDb
      .prepare(`SELECT mastered, tags FROM wrong_book WHERE question_id = ?`)
      .get(ipcQuestionId) as { mastered: number; tags: string }
    expect(row.mastered).toBe(2)
    expect(JSON.parse(row.tags)).toEqual(['词汇', '长难句'])

    expect(() =>
      handlers.get(IPC.WRONGBOOK_UPDATE)!(null, { questionId: ipcQuestionId, patch: {} })
    ).toThrow(/\[VALIDATION\]/)
    expect(() =>
      handlers.get(IPC.WRONGBOOK_UPDATE)!(null, { questionId: 0, patch: { mastered: 1 } })
    ).toThrow(/\[VALIDATION\]/)
  })

  it('stats:overview 返回完整结构，非法 range 抛 [VALIDATION]', async () => {
    const out = (await handlers.get(IPC.STATS_OVERVIEW)!(null, { range: 'all' })) as {
      totalAttempts: number
      accuracyTrend: unknown[]
    }
    expect(out.totalAttempts).toBe(1)
    expect(Array.isArray(out.accuracyTrend)).toBe(true)

    expect(() => handlers.get(IPC.STATS_OVERVIEW)!(null, { range: '1d' })).toThrow(/\[VALIDATION\]/)
    expect(() => handlers.get(IPC.WRONGBOOK_LIST)!(null, { mastered: 9 })).toThrow(/\[VALIDATION\]/)
  })

  it('仓储抛出的 [NOT_FOUND] 经 guard 原样透传，不被再包 [DB]', () => {
    expect(() =>
      handlers.get(IPC.WRONGBOOK_UPDATE)!(null, { questionId: 999_999, patch: { mastered: 1 } })
    ).toThrow(/\[NOT_FOUND\]/)
    expect(() =>
      handlers.get(IPC.WRONGBOOK_UPDATE)!(null, { questionId: 999_999, patch: { mastered: 1 } })
    ).not.toThrow(/\[DB\] \[NOT_FOUND\]/)
  })
})
