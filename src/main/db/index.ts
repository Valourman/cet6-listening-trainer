import { join } from 'node:path'
import { app } from 'electron'
import type Database from 'better-sqlite3'
import { openDatabase } from './client'
import { runMigrations } from './migrator'

/**
 * 主进程侧的数据库单例入口。这里才允许 import electron。
 * 首次调用时打开连接并执行迁移。
 */

let db: Database.Database | null = null

export function getDb(): Database.Database {
  if (!db) {
    const filePath = join(app.getPath('userData'), 'cet6.db')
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
