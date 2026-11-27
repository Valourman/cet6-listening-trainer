import { copyFileSync, existsSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { app } from 'electron'
import type Database from 'better-sqlite3'
import { openDatabase } from './client'
import { runMigrations } from './migrator'

/**
 * 主进程侧的数据库单例入口。这里才允许 import electron。
 * 首次调用时若用户库尚不存在，则先从随包分发的纯净种子库初始化，再打开连接并执行迁移。
 */

let db: Database.Database | null = null

function resolveSeedDbPath(): string | null {
  const candidates: string[] = []
  if (app.isPackaged) {
    candidates.push(join(process.resourcesPath, 'resources', 'seed.db'))
  } else {
    candidates.push(join(app.getAppPath(), 'resources', 'seed.db'))
    candidates.push(join(process.cwd(), 'resources', 'seed.db'))
  }
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate
  }
  return null
}

function seedDatabaseIfNeeded(targetPath: string): void {
  if (existsSync(targetPath)) return
  const seedPath = resolveSeedDbPath()
  if (!seedPath) return
  mkdirSync(dirname(targetPath), { recursive: true })
  copyFileSync(seedPath, targetPath)
  console.info('[db] 已从内置种子库初始化题库：', targetPath)
}

export function getDb(): Database.Database {
  if (!db) {
    const filePath = join(app.getPath('userData'), 'cet6.db')
    seedDatabaseIfNeeded(filePath)
    const connection = openDatabase(filePath)
    try {
      runMigrations(connection)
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
