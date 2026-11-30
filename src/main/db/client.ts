import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import Database from 'better-sqlite3'

/**
 * 打开一个 SQLite 连接并按 docs/02-数据模型.md §5 设置运行参数。
 *
 * 本文件**禁止 import electron**：scripts/ 下的导入脚本要用 tsx 在纯 Node 里跑。
 * 依赖 electron 的路径解析一律放在 index.ts。
 *
 * 注意：foreign_keys 是「每个连接」的设置，任何新建连接都必须走这个函数，
 * 否则 ON DELETE CASCADE 全部失效。
 */
export function openDatabase(filePath: string): Database.Database {
  if (filePath !== ':memory:') {
    mkdirSync(dirname(filePath), { recursive: true })
  }

  const db = new Database(filePath)

  db.pragma('journal_mode = WAL')
  db.pragma('busy_timeout = 5000')
  db.pragma('foreign_keys = ON')
  db.pragma('synchronous = NORMAL')
  db.pragma('cache_size = -20000')
  db.pragma('temp_store = MEMORY')

  return db
}
