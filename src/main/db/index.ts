import { copyFileSync, existsSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { app } from 'electron'
import type Database from 'better-sqlite3'
import { openDatabase } from './client'
import { runMigrations } from './migrator'
import { syncFromSeedDatabase, syncReadingFromBank } from './seed-sync'

/**
 * 主进程侧的数据库单例入口。这里才允许 import electron。
 * 首次调用时若用户库尚不存在，则先从随包分发的纯净种子库初始化，再打开连接并执行迁移。
 */

let db: Database.Database | null = null

function resolveResourcePath(filename: string): string | null {
  const candidates: string[] = []
  if (app.isPackaged) {
    candidates.push(join(process.resourcesPath, 'resources', filename))
  } else {
    candidates.push(join(app.getAppPath(), 'resources', filename))
    candidates.push(join(process.cwd(), 'resources', filename))
  }
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate
  }
  return null
}

function resolveSeedDbPath(): string | null {
  return resolveResourcePath('seed.db')
}

function seedDatabaseIfNeeded(targetPath: string): void {
  if (existsSync(targetPath)) return
  const seedPath = resolveSeedDbPath()
  if (!seedPath) return
  mkdirSync(dirname(targetPath), { recursive: true })
  copyFileSync(seedPath, targetPath)
  console.info('[db] 已从内置种子库初始化题库：', targetPath)
}

/** 幂等清理历史 CET-4 选项 D 末尾粘连的听力原文/题序片段（如 `...charity. 1 In less...`） */
function sanitizeDirtyOptions(connection: Database.Database): void {
  const rows = connection
    .prepare(`SELECT id, content FROM options WHERE length(content) > 140`)
    .all() as Array<{ id: number; content: string }>
  if (rows.length === 0) return

  const updateStmt = connection.prepare(`UPDATE options SET content = ? WHERE id = ?`)
  const tx = connection.transaction(() => {
    for (const row of rows) {
      const m = /^(.{2,160}?[.?!])\s+1\s+[A-Z]/.exec(row.content)
      if (m) {
        updateStmt.run(m[1].trim(), row.id)
      }
    }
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
      const seedPath = resolveSeedDbPath()
      if (seedPath) {
        const syncRes = syncFromSeedDatabase(connection, seedPath)
        if (syncRes.addedPapers > 0 || syncRes.filledTranscripts > 0 || syncRes.updatedQuestions > 0) {
          console.info(
            `[db] 增量同步种子库完成：新增 ${syncRes.addedPapers} 套试卷、补全 ${syncRes.updatedQuestions} 题、${syncRes.filledTranscripts} 句原文`
          )
        }
      }
      const readingBankPath = resolveResourcePath('reading-bank.json')
      if (readingBankPath) {
        const readRes = syncReadingFromBank(connection, readingBankPath)
        if (readRes.addedPapers > 0 || readRes.updatedQuestions > 0) {
          console.info(
            `[db] 同步阅读题库完成：新增 ${readRes.addedPapers} 套阅读、补全 ${readRes.updatedQuestions} 题`
          )
        }
      }
      sanitizeDirtyOptions(connection)
    } catch (error) {
      connection.close()
      throw error
    }
    db = connection
  }
  return db
}

export function closeDb(): void {
  if (db) {
    db.close()
    db = null
  }
}
