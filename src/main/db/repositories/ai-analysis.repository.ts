import type Database from 'better-sqlite3'
import { getDb } from '../index'

export interface AiCacheStats {
  count: number
  byteSize: number
  oldestCreatedAt: string | null
}

export interface AiAnalysisHit {
  content: string
  model: string
}

export interface AiAnalysisRepository {
  find(targetType: string, targetId: number, promptVersion: string, model: string): string | null
  findAnyModel(targetType: string, targetId: number, promptVersion: string): string | null
  findAnyModelWithMeta(
    targetType: string,
    targetId: number,
    promptVersion: string
  ): AiAnalysisHit | null
  save(
    targetType: string,
    targetId: number,
    promptVersion: string,
    model: string,
    content: string
  ): void
  clearForTarget(targetType: string, targetId: number): void
  getStats(): AiCacheStats
  /** 按 created_at 倒序保留最新 maxRows 条，返回被裁剪的条数 */
  prune(maxRows: number): number
  clearAll(): number
}

/** 缓存条数上限：长期划选阅读长难句会持续膨胀数据库，超出后按时间裁剪 */
const DEFAULT_MAX_ROWS = 2_000

export function createAiAnalysisRepository(db: Database.Database): AiAnalysisRepository {
  return {
    find(
      targetType: string,
      targetId: number,
      promptVersion: string,
      model: string
    ): string | null {
      const row = db
        .prepare(
          `SELECT content FROM ai_analyses
         WHERE target_type = ? AND target_id = ? AND prompt_version = ? AND model = ?`
        )
        .get(targetType, targetId, promptVersion, model) as { content: string } | undefined

      return row ? row.content : null
    },

    findAnyModel(targetType: string, targetId: number, promptVersion: string): string | null {
      const hit = this.findAnyModelWithMeta(targetType, targetId, promptVersion)
      return hit ? hit.content : null
    },

    findAnyModelWithMeta(
      targetType: string,
      targetId: number,
      promptVersion: string
    ): AiAnalysisHit | null {
      const row = db
        .prepare(
          `SELECT content, model FROM ai_analyses
         WHERE target_type = ? AND target_id = ? AND prompt_version = ?
         ORDER BY created_at DESC, id DESC LIMIT 1`
        )
        .get(targetType, targetId, promptVersion) as AiAnalysisHit | undefined

      return row ?? null
    },

    save(
      targetType: string,
      targetId: number,
      promptVersion: string,
      model: string,
      content: string
    ): void {
      const now = new Date().toISOString()
      db.prepare(
        `INSERT INTO ai_analyses (target_type, target_id, prompt_version, model, content, created_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(target_type, target_id, prompt_version, model)
         DO UPDATE SET content = excluded.content, created_at = excluded.created_at`
      ).run(targetType, targetId, promptVersion, model, content, now)
    },

    clearForTarget(targetType: string, targetId: number): void {
      db.prepare('DELETE FROM ai_analyses WHERE target_type = ? AND target_id = ?').run(
        targetType,
        targetId
      )
    },

    getStats(): AiCacheStats {
      const row = db
        .prepare<[], { count: number; bytes: number | null; oldest: string | null }>(
          `SELECT COUNT(*) AS count,
                  COALESCE(SUM(LENGTH(CAST(content AS BLOB))), 0) AS bytes,
                  MIN(created_at) AS oldest
             FROM ai_analyses`
        )
        .get()
      return {
        count: row?.count ?? 0,
        byteSize: row?.bytes ?? 0,
        oldestCreatedAt: row?.oldest ?? null
      }
    },

    prune(maxRows: number = DEFAULT_MAX_ROWS): number {
      const limit = Math.max(1, Math.floor(maxRows))
      const info = db
        .prepare(
          `DELETE FROM ai_analyses
            WHERE id NOT IN (
              SELECT id FROM ai_analyses ORDER BY created_at DESC, id DESC LIMIT ?
            )`
        )
        .run(limit)
      return info.changes
    },

    clearAll(): number {
      const info = db.prepare(`DELETE FROM ai_analyses`).run()
      return info.changes
    }
  }
}

let cachedDb: Database.Database | null = null
let singleton: AiAnalysisRepository | null = null

function repo(): AiAnalysisRepository {
  const currentDb = getDb()
  if (!singleton || cachedDb !== currentDb) {
    cachedDb = currentDb
    singleton = createAiAnalysisRepository(currentDb)
  }
  return singleton
}

export const aiAnalysisRepo: AiAnalysisRepository = {
  find: (tt, ti, pv, m) => repo().find(tt, ti, pv, m),
  findAnyModel: (tt, ti, pv) => repo().findAnyModel(tt, ti, pv),
  findAnyModelWithMeta: (tt, ti, pv) => repo().findAnyModelWithMeta(tt, ti, pv),
  save: (tt, ti, pv, m, c) => repo().save(tt, ti, pv, m, c),
  clearForTarget: (tt, ti) => repo().clearForTarget(tt, ti),
  getStats: () => repo().getStats(),
  prune: (maxRows) => repo().prune(maxRows),
  clearAll: () => repo().clearAll()
}
