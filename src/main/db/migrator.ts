import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  unlinkSync
} from 'node:fs'
import { dirname, join } from 'node:path'
import type Database from 'better-sqlite3'
import { resolveMigrationsDir } from '../utils/paths'

/**
 * 迁移执行器。
 *
 * 设计要点：
 * 1. 直接读 `*.sql` 文件按文件名顺序执行，不依赖 drizzle 的 `meta/_journal.json`，
 *    这样 drizzle-kit 的产物格式变化不会影响运行时。
 * 2. 每个文件一个事务，失败回滚并抛出带文件名的错误。
 * 3. 迁移前把现有 db 文件复制到 `<db 目录>/backups/`，只保留最近 5 份。
 * 4. electron 是**可选**依赖：拿不到就要求显式传 migrationsDir（scripts/ 下用 tsx 跑时就是这种情形）。
 */

export const MIGRATIONS_TABLE = '__migrations'
const BACKUP_KEEP = 5

function compareAscii(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

function tryResolveMigrationsDir(migrationsDir?: string): string | null {
  if (migrationsDir) {
    return existsSync(migrationsDir) ? migrationsDir : null
  }
  try {
    const resolved = resolveMigrationsDir()
    if (existsSync(resolved)) return resolved
  } catch {
    // 纯 Node 环境（如脚本或单测）无法依赖 electron，回退探测常见相对路径
  }
  const fallbacks = [
    join(__dirname, 'migrations'),
    join(process.cwd(), 'src/main/db/migrations')
  ]
  for (const dir of fallbacks) {
    if (existsSync(dir)) return dir
  }
  return null
}

/** 列出当前版本内置的全部已知 SQL 迁移文件名（确定性 ASCII 字典序）；目录不可解析时返回空数组 */
export function listKnownMigrationFiles(migrationsDir?: string): string[] {
  const dir = tryResolveMigrationsDir(migrationsDir)
  if (!dir) return []
  try {
    return readdirSync(dir)
      .filter((name) => name.endsWith('.sql'))
      .sort(compareAscii)
  } catch {
    return []
  }
}

export const getKnownMigrationNames = listKnownMigrationFiles

/** 备份现有库文件，只保留最近 BACKUP_KEEP 份 */
function backupDatabase(db: Database.Database): void {
  const dbPath = db.name
  if (!dbPath || dbPath === ':memory:' || !existsSync(dbPath)) return

  let size: number
  try {
    size = statSync(dbPath).size
  } catch {
    return
  }
  // 首次建库（0 字节）跳过备份
  if (size === 0) return

  const backupDir = join(dirname(dbPath), 'backups')
  mkdirSync(backupDir, { recursive: true })

  // WAL 模式下新写入可能还在 -wal 文件里，先落盘再复制，否则备份是不完整的
  try {
    const ckpt = db.pragma('wal_checkpoint(TRUNCATE)') as Array<{
      busy?: number
      log?: number
      checkpointed?: number
    }>
    const row = Array.isArray(ckpt) ? ckpt[0] : undefined
    if (row && typeof row.busy === 'number' && row.busy !== 0) {
      console.warn(
        `[migrator] 迁移前 wal_checkpoint(TRUNCATE) 存在活跃读事务 (busy=${row.busy}, log=${row.log ?? '?'}, checkpointed=${row.checkpointed ?? '?'})，仍将继续尽力备份`
      )
    }
  } catch {
    /* 非 WAL 或只读连接时忽略 */
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const target = join(backupDir, `cet6-${stamp}.db`)
  copyFileSync(dbPath, target)

  // 保留最近 5 份：按修改时间升序，超出的删掉
  const backups = readdirSync(backupDir)
    .filter((name) => name.startsWith('cet6-') && name.endsWith('.db'))
    .map((name) => {
      const full = join(backupDir, name)
      return { full, mtime: statSync(full).mtimeMs }
    })
    .sort((a, b) => a.mtime - b.mtime)

  for (const item of backups.slice(0, Math.max(0, backups.length - BACKUP_KEEP))) {
    try {
      unlinkSync(item.full)
    } catch {
      /* 删除失败不影响迁移 */
    }
  }
}

export function runMigrations(db: Database.Database, migrationsDir?: string): void {
  const dir = migrationsDir ?? resolveMigrationsDir()

  if (!existsSync(dir)) {
    throw new Error(`runMigrations: 迁移目录不存在：${dir}`)
  }

  const files = readdirSync(dir)
    .filter((name) => name.endsWith('.sql'))
    .sort(compareAscii)

  db.exec(
    `CREATE TABLE IF NOT EXISTS ${MIGRATIONS_TABLE} (
       name TEXT PRIMARY KEY,
       applied_at TEXT NOT NULL
     )`
  )

  const applied = new Set(
    db
      .prepare(`SELECT name FROM ${MIGRATIONS_TABLE}`)
      .all()
      .map((row) => (row as { name: string }).name)
  )

  const pending = files.filter((name) => !applied.has(name))
  if (pending.length === 0) return

  backupDatabase(db)

  const record = db.prepare(`INSERT INTO ${MIGRATIONS_TABLE} (name, applied_at) VALUES (?, ?)`)

  for (const name of pending) {
    const sql = readFileSync(join(dir, name), 'utf8')
    // SQLite 规定 PRAGMA foreign_keys 在事务内部修改无效；若迁移 SQL 涉及外键开关，需在事务外显式关闭并在结束后恢复
    const togglesForeignKeys = /\bPRAGMA\s+foreign_keys\b/i.test(sql)

    const apply = db.transaction(() => {
      db.exec(sql)
      record.run(name, new Date().toISOString())
    })

    if (togglesForeignKeys) {
      db.pragma('foreign_keys = OFF')
    }

    try {
      apply()
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      throw new Error(`runMigrations: 迁移文件执行失败并已回滚 —— ${name}\n${reason}`, {
        cause: error
      })
    } finally {
      if (togglesForeignKeys) {
        db.pragma('foreign_keys = ON')
      }
    }
  }
}
