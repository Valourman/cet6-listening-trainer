import type Database from 'better-sqlite3'
import { getDb } from '../index'
import type {
  AttemptMode,
  QuestionType,
  SectionCode,
  StatsOverview,
  StatsRange
} from '../../../shared/types/domain'

/**
 * 统计仓储。全部为派生查询，不落冗余表。
 *
 * 口径：除 wrongByTag 外，所有指标都基于「range 窗口内、status='submitted' 的会话」。
 * 可选按 mode（'mock' / 'practice' 等）筛选，未指定时统计全部模式。
 * wrong_book 没有会话时间维度，标签分布按整本错题聚合（用户累计资产，不随 range 变化）。
 * 所有语句在工厂内预编译，range 与 mode 仅作为参数传入，避免逐行遍历。
 */
export interface StatsRepository {
  overview(range: StatsRange, mode?: AttemptMode): StatsOverview
}

const DAY_MS = 86_400_000

function rangeStart(range: StatsRange, now: Date): string {
  const days = range === '7d' ? 7 : range === '30d' ? 30 : range === '90d' ? 90 : 0
  // 'all'：任何 ISO8601 UTC 时间串都 >= ''，等价于不加时间下限
  if (days === 0) return ''
  return new Date(now.getTime() - days * DAY_MS).toISOString()
}

function dateStr(d: Date): string {
  return d.toISOString().slice(0, 10)
}

function toSection(raw: string): SectionCode {
  if (raw === 'A' || raw === 'B' || raw === 'C') return raw
  throw new Error(`[DB] 非法 section 值：${raw}`)
}

function toType(raw: string): QuestionType {
  if (raw === 'news' || raw === 'long_conversation' || raw === 'passage' || raw === 'lecture') {
    return raw
  }
  throw new Error(`[DB] 非法 type 值：${raw}`)
}

function accuracy(correct: number, total: number): number {
  return total > 0 ? correct / total : 0
}

interface TotalsRow {
  total_attempts: number
  total_study_ms: number
}
interface DateRow {
  d: string
}
interface TrendRow {
  d: string
  cnt: number
  correct: number
}
interface GroupRow {
  key: string
  total: number
  correct: number
}
interface TagRow {
  tag: string
  count: number
}

/** 可注入时钟，便于单测把「今天」固定下来，保证 streak / range 边界可预测 */
export function createStatsRepository(
  db: Database.Database,
  now: () => Date = () => new Date()
): StatsRepository {
  const totalsStmt = db.prepare(
    `SELECT COUNT(*) AS total_attempts, COALESCE(SUM(a.duration_ms), 0) AS total_study_ms
       FROM attempts a
      WHERE a.status = 'submitted' AND a.started_at >= ? AND (? IS NULL OR a.mode = ?)`
  )
  const distinctDatesStmt = db.prepare(
    `SELECT DISTINCT date(a.started_at) AS d
       FROM attempts a
      WHERE a.status = 'submitted' AND a.started_at >= ? AND (? IS NULL OR a.mode = ?)
      ORDER BY d DESC`
  )
  const trendStmt = db.prepare(
    `SELECT date(a.started_at) AS d,
            COUNT(aa.id) AS cnt,
            COALESCE(SUM(CASE WHEN aa.is_correct = 1 THEN 1 ELSE 0 END), 0) AS correct
       FROM attempts a
       LEFT JOIN attempt_answers aa ON aa.attempt_id = a.id
      WHERE a.status = 'submitted' AND a.started_at >= ? AND (? IS NULL OR a.mode = ?)
      GROUP BY d
      ORDER BY d ASC`
  )
  const sectionStmt = db.prepare(
    `SELECT q.section AS key,
            COUNT(aa.id) AS total,
            COALESCE(SUM(CASE WHEN aa.is_correct = 1 THEN 1 ELSE 0 END), 0) AS correct
       FROM attempts a
       JOIN attempt_answers aa ON aa.attempt_id = a.id
       JOIN questions q ON q.id = aa.question_id
      WHERE a.status = 'submitted' AND a.started_at >= ? AND (? IS NULL OR a.mode = ?)
      GROUP BY q.section
      ORDER BY q.section ASC`
  )
  const typeStmt = db.prepare(
    `SELECT q.type AS key,
            COUNT(aa.id) AS total,
            COALESCE(SUM(CASE WHEN aa.is_correct = 1 THEN 1 ELSE 0 END), 0) AS correct
       FROM attempts a
       JOIN attempt_answers aa ON aa.attempt_id = a.id
       JOIN questions q ON q.id = aa.question_id
      WHERE a.status = 'submitted' AND a.started_at >= ? AND (? IS NULL OR a.mode = ?)
      GROUP BY q.type
      ORDER BY q.type ASC`
  )
  const tagStmt = db.prepare(
    `SELECT j.value AS tag, COUNT(*) AS count
       FROM wrong_book w
       CROSS JOIN json_each(CASE WHEN json_valid(w.tags) THEN w.tags ELSE '[]' END) j
      WHERE typeof(j.value) = 'text' AND j.value <> ''
      GROUP BY j.value
      ORDER BY count DESC, j.value ASC`
  )

  /**
   * 连续学习天数：按 date(started_at) 去重，从今天往前数。
   * 今天没记录不算断（当天还没结束），改从昨天起算；遇到缺口立即停止。
   */
  function streakDays(start: string, modeParam: string | null): number {
    const rows = distinctDatesStmt.all(start, modeParam, modeParam) as DateRow[]
    if (rows.length === 0) return 0
    const dates = new Set(rows.map((r) => r.d))

    let cursor = new Date(`${dateStr(now())}T00:00:00.000Z`)
    if (!dates.has(dateStr(cursor))) {
      cursor = new Date(cursor.getTime() - DAY_MS)
    }
    let streak = 0
    while (dates.has(dateStr(cursor))) {
      streak += 1
      cursor = new Date(cursor.getTime() - DAY_MS)
    }
    return streak
  }

  return {
    overview(range: StatsRange, mode?: AttemptMode): StatsOverview {
      const start = rangeStart(range, now())
      const modeParam = mode ?? null

      const totals = totalsStmt.get(start, modeParam, modeParam) as TotalsRow
      const accuracyTrend = (trendStmt.all(start, modeParam, modeParam) as TrendRow[]).map((r) => ({
        date: r.d,
        accuracy: accuracy(r.correct, r.cnt),
        count: r.cnt
      }))
      const sectionAccuracy = (sectionStmt.all(start, modeParam, modeParam) as GroupRow[]).map(
        (r) => ({
          code: toSection(r.key),
          accuracy: accuracy(r.correct, r.total),
          total: r.total
        })
      )
      const typeAccuracy = (typeStmt.all(start, modeParam, modeParam) as GroupRow[]).map((r) => ({
        type: toType(r.key),
        accuracy: accuracy(r.correct, r.total),
        total: r.total
      }))
      const wrongByTag = (tagStmt.all() as TagRow[]).map((r) => ({
        tag: r.tag,
        count: r.count
      }))

      return {
        totalAttempts: totals.total_attempts,
        totalStudyMs: totals.total_study_ms,
        streakDays: streakDays(start, modeParam),
        accuracyTrend,
        sectionAccuracy,
        typeAccuracy,
        wrongByTag
      }
    }
  }
}

let singleton: StatsRepository | null = null

/** 主进程单例。首次调用时才打开连接，保证 getDb() 里的迁移已执行。 */
function repo(): StatsRepository {
  singleton ??= createStatsRepository(getDb())
  return singleton
}

export const statsRepo: StatsRepository = {
  overview: (range, mode) => repo().overview(range, mode)
}
