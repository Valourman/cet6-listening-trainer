import type Database from 'better-sqlite3'
import { getDb } from '../index'

export interface AiAnalysisRepository {
  find(targetType: string, targetId: number, promptVersion: string, model: string): string | null
  findAnyModel(targetType: string, targetId: number, promptVersion: string): string | null
  save(
    targetType: string,
    targetId: number,
    promptVersion: string,
    model: string,
    content: string
  ): void
  clearForTarget(targetType: string, targetId: number): void
}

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
      const row = db
        .prepare(
          `SELECT content FROM ai_analyses
         WHERE target_type = ? AND target_id = ? AND prompt_version = ?
         ORDER BY created_at DESC, id DESC LIMIT 1`
        )
        .get(targetType, targetId, promptVersion) as { content: string } | undefined

      return row ? row.content : null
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
    }
  }
}

let singleton: AiAnalysisRepository | null = null

function repo(): AiAnalysisRepository {
  singleton ??= createAiAnalysisRepository(getDb())
  return singleton
}

export const aiAnalysisRepo: AiAnalysisRepository = {
  find: (tt, ti, pv, m) => repo().find(tt, ti, pv, m),
  findAnyModel: (tt, ti, pv) => repo().findAnyModel(tt, ti, pv),
  save: (tt, ti, pv, m, c) => repo().save(tt, ti, pv, m, c),
  clearForTarget: (tt, ti) => repo().clearForTarget(tt, ti)
}
