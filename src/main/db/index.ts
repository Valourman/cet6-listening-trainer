import { copyFileSync, existsSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { app } from 'electron'
import type Database from 'better-sqlite3'
import { openDatabase } from './client'
import { runMigrations } from './migrator'
import { syncFromSeedDatabase, syncReadingFromBank } from './seed-sync'
import { resolveBundledResource } from '../utils/paths'
import { createAiAnalysisRepository } from './repositories/ai-analysis.repository'

/** AI 解析缓存条数上限（超出按 created_at 保留最新） */
const AI_CACHE_MAX_ROWS = 2_000

/**
 * 主进程侧的数据库单例入口。这里才允许 import electron。
 * 首次调用时若用户库尚不存在，则先从随包分发的纯净种子库初始化，再打开连接并执行迁移。
 */

let db: Database.Database | null = null
let dbGeneration = 0

/** 返回当前数据库连接代际号（每次建立或关闭连接时递增，便于仓储感知连接切换） */
export function getDbGeneration(): number {
  return dbGeneration
}

function resolveSeedDbPath(): string | null {
  return resolveBundledResource('seed.db')
}

function seedDatabaseIfNeeded(targetPath: string): void {
  if (existsSync(targetPath)) return
  const seedPath = resolveSeedDbPath()
  if (!seedPath) return
  mkdirSync(dirname(targetPath), { recursive: true })
  copyFileSync(seedPath, targetPath)
  console.info('[db] 已从内置种子库初始化题库：', targetPath)
}

const SANITIZE_DIRTY_OPTIONS_KEY = 'maintenance.sanitizeDirtyOptions.v1'

/** 幂等清理历史 CET-4 选项 D 末尾粘连的听力原文/题序片段（如 `...charity. 1 In less...`） */
function sanitizeDirtyOptions(connection: Database.Database, forceRun = false): void {
  if (!forceRun) {
    const done = connection
      .prepare(`SELECT value FROM settings WHERE key = ?`)
      .get(SANITIZE_DIRTY_OPTIONS_KEY) as { value: string } | undefined
    if (done?.value === '1') return
  }

  const rows = connection
    .prepare(`SELECT id, content FROM options WHERE length(content) > 140`)
    .all() as Array<{ id: number; content: string }>

  const updateStmt = connection.prepare(`UPDATE options SET content = ? WHERE id = ?`)
  const markDoneStmt = connection.prepare(
    `INSERT INTO settings (key, value, updated_at)
     VALUES (?, '1', ?)
     ON CONFLICT(key) DO UPDATE SET value = '1', updated_at = excluded.updated_at`
  )
  const nowIso = new Date().toISOString()

  const tx = connection.transaction(() => {
    for (const row of rows) {
      const m = /^(.{2,160}?[.?!])\s+1\s+[A-Z]/.exec(row.content)
      if (m) {
        updateStmt.run(m[1].trim(), row.id)
      }
    }
    markDoneStmt.run(SANITIZE_DIRTY_OPTIONS_KEY, nowIso)
  })
  tx()
}

export function getDb(): Database.Database {
  if (!db) {
    const filePath = join(app.getPath('userData'), 'cet6.db')
    seedDatabaseIfNeeded(filePath)
    const connection = openDatabase(filePath)
    try {
      runMigrations(connection)
      let seedChanged = false
      try {
        const seedPath = resolveSeedDbPath()
        if (seedPath) {
          const syncRes = syncFromSeedDatabase(connection, seedPath)
          if (
            syncRes.addedPapers > 0 ||
            syncRes.filledTranscripts > 0 ||
            syncRes.updatedQuestions > 0
          ) {
            seedChanged = true
            console.info(
              `[db] 增量同步种子库完成：新增 ${syncRes.addedPapers} 套试卷、补全 ${syncRes.updatedQuestions} 题、${syncRes.filledTranscripts} 句原文`
            )
          }
        }
      } catch (error) {
        console.warn('[db] 种子库增量同步失败（不影响既有用户库启动）：', error)
      }

      try {
        const readingBankPath = resolveBundledResource('reading-bank.json')
        if (readingBankPath) {
          const readRes = syncReadingFromBank(connection, readingBankPath)
          if (readRes.addedPapers > 0 || readRes.updatedQuestions > 0) {
            console.info(
              `[db] 同步阅读题库完成：新增 ${readRes.addedPapers} 套阅读、补全 ${readRes.updatedQuestions} 题`
            )
          }
        }
      } catch (error) {
        console.warn('[db] 阅读题库同步失败（不影响既有用户库启动）：', error)
      }

      sanitizeDirtyOptions(connection, seedChanged)

      // AI 解析缓存容量治理：长期划选阅读长难句会持续膨胀，冷启动时按时间保留最新 2000 条
      // 注意：此时单例 db 尚未赋值，必须基于当前 connection 构造仓储，严禁调用 aiAnalysisRepo 导致递归重入 getDb()
      try {
        const pruned = createAiAnalysisRepository(connection).prune(AI_CACHE_MAX_ROWS)
        if (pruned > 0) {
          console.info(`[db] 已按容量上限裁剪 ${pruned} 条过期 AI 解析缓存`)
        }
      } catch (error) {
        console.warn('[db] AI 缓存裁剪失败（不影响启动）：', error)
      }
    } catch (error) {
      connection.close()
      throw error
    }
    db = connection
    dbGeneration += 1
  }
  return db
}

export function closeDb(): void {
  if (!db) return
  const current = db
  try {
    try {
      current.pragma('optimize')
    } catch {
      // 关闭前优化失败不阻断退出
    }
    try {
      current.pragma('wal_checkpoint(TRUNCATE)')
    } catch {
      // 关闭前 WAL 截断失败不阻断退出
    }
    current.close()
  } finally {
    db = null
    dbGeneration += 1
  }
}
