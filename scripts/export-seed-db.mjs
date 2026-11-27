import { existsSync, mkdirSync, statSync, unlinkSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import Database from 'better-sqlite3'

const USER_DATA_TABLES = [
  'attempt_answers',
  'attempts',
  'wrong_book',
  'vocab',
  'wordbook_progress',
  'reading_attempt_answers',
  'reading_attempts',
  'mock_exam_sessions',
  'ai_analyses',
  'activity_log',
  'dictation_results',
  'drill_answers',
  'drill_sessions',
  'writing_translation_submissions',
  'settings'
]

function parseArgs(argv) {
  const idx = argv.indexOf('--source')
  const source =
    idx >= 0 && argv[idx + 1]
      ? resolve(argv[idx + 1])
      : join(process.env.APPDATA || '', 'cet6-listening-trainer', 'cet6.db')
  return { source, target: resolve('resources/seed.db') }
}

async function main() {
  const { source, target } = parseArgs(process.argv.slice(2))
  if (!existsSync(source)) {
    throw new Error(`源数据库不存在：${source}`)
  }

  mkdirSync(dirname(target), { recursive: true })
  for (const suffix of ['', '-wal', '-shm']) {
    const p = `${target}${suffix}`
    if (existsSync(p)) unlinkSync(p)
  }

  console.log(`[seed] 从源库在线备份：${source}`)
  const srcDb = new Database(source, { readonly: true })
  try {
    await srcDb.backup(target)
  } finally {
    srcDb.close()
  }

  const seedDb = new Database(target)
  try {
    seedDb.pragma('foreign_keys = ON')

    const existingTables = new Set(
      seedDb
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
        .all()
        .map((r) => r.name)
    )

    const cleanTx = seedDb.transaction(() => {
      for (const table of USER_DATA_TABLES) {
        if (existingTables.has(table)) {
          seedDb.prepare(`DELETE FROM "${table}"`).run()
        }
      }
      if (existingTables.has('sqlite_sequence')) {
        const placeholders = USER_DATA_TABLES.map(() => '?').join(', ')
        seedDb
          .prepare(`DELETE FROM sqlite_sequence WHERE name IN (${placeholders})`)
          .run(...USER_DATA_TABLES)
      }
    })
    cleanTx()

    seedDb.pragma('journal_mode = DELETE')
    seedDb.exec('VACUUM')

    const count = (table) =>
      existingTables.has(table)
        ? seedDb.prepare(`SELECT COUNT(*) AS n FROM "${table}"`).get().n
        : 0

    const summary = {
      papers: count('papers'),
      audio_assets: count('audio_assets'),
      questions: count('questions'),
      questions_with_topic: seedDb
        .prepare('SELECT COUNT(*) AS n FROM questions WHERE topic IS NOT NULL')
        .get().n,
      options: count('options'),
      transcripts: count('transcripts'),
      __migrations: count('__migrations'),
      settings: count('settings'),
      attempts: count('attempts'),
      wrong_book: count('wrong_book'),
      ai_analyses: count('ai_analyses'),
      vocab: count('vocab')
    }

    console.log('[seed] 表行数校验：', JSON.stringify(summary))

    if (
      summary.papers < 41 ||
      summary.audio_assets < 41 ||
      summary.questions < 1025 ||
      summary.options < 4100 ||
      summary.transcripts < 9000 ||
      summary.settings !== 0 ||
      summary.attempts !== 0 ||
      summary.wrong_book !== 0 ||
      summary.ai_analyses !== 0 ||
      summary.vocab !== 0
    ) {
      throw new Error(`种子库校验未通过：${JSON.stringify(summary)}`)
    }
  } finally {
    seedDb.close()
  }

  for (const suffix of ['-wal', '-shm']) {
    const p = `${target}${suffix}`
    if (existsSync(p)) unlinkSync(p)
  }

  const sizeBytes = statSync(target).size
  console.log(`[seed] 已生成纯净种子库：${target} (${(sizeBytes / 1024 / 1024).toFixed(2)} MB)`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
