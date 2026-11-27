/**
 * 离线主题打标脚本：按篇章聚合题干、选项与时间窗内原文，基于关键词词表为 questions.topic 打标。
 *
 * 用法：
 *   npm run tag:topics -- [--dry-run] [--db <path>] [--level cet4|cet6] [--paper <id>] [--force]
 */
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { openDatabase } from '../../src/main/db/client'
import { runMigrations } from '../../src/main/db/migrator'
import {
  decideTopic,
  groupByPassage,
  scoreTopics,
  type TaggingQuestion,
  type TaggingTranscript,
  type TopicScore
} from '../../src/main/services/drill/topic-tagging.service'
import { TOPIC_CODES, TOPIC_TITLES, type TopicCode } from '../../src/shared/topics'
import { TOPIC_KEYWORDS } from './topic-keywords'

const ROOT = fileURLToPath(new URL('../../', import.meta.url))
const MIGRATIONS_DIR = join(ROOT, 'src', 'main', 'db', 'migrations')

interface CliOptions {
  dbPath: string
  dryRun: boolean
  level: 'CET4' | 'CET6' | null
  paperId: number | null
  force: boolean
}

function defaultDbPath(): string {
  if (process.platform === 'win32') {
    const appData = process.env.APPDATA ?? join(homedir(), 'AppData', 'Roaming')
    return join(appData, 'cet6-listening-trainer', 'cet6.db')
  }
  if (process.platform === 'darwin') {
    return join(homedir(), 'Library', 'Application Support', 'cet6-listening-trainer', 'cet6.db')
  }
  const configHome = process.env.XDG_CONFIG_HOME ?? join(homedir(), '.config')
  return join(configHome, 'cet6-listening-trainer', 'cet6.db')
}

function parseLevel(raw: string): 'CET4' | 'CET6' {
  const upper = raw.trim().toUpperCase()
  if (upper === 'CET4' || upper === 'CET6') return upper
  throw new Error(`--level 仅支持 cet4 或 cet6，收到：${raw}`)
}

function parseArgs(argv: string[]): CliOptions {
  let dbArg: string | null = null
  let dryRun = false
  let level: 'CET4' | 'CET6' | null = null
  let paperId: number | null = null
  let force = false

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!
    if (arg === '--dry-run') {
      dryRun = true
    } else if (arg === '--force') {
      force = true
    } else if (arg === '--db') {
      const v = argv[i + 1]
      if (!v || v.startsWith('--')) throw new Error('--db 缺少路径参数')
      dbArg = v
      i++
    } else if (arg.startsWith('--db=')) {
      dbArg = arg.slice('--db='.length)
    } else if (arg === '--level') {
      const v = argv[i + 1]
      if (!v || v.startsWith('--')) throw new Error('--level 缺少参数')
      level = parseLevel(v)
      i++
    } else if (arg.startsWith('--level=')) {
      level = parseLevel(arg.slice('--level='.length))
    } else if (arg === '--paper') {
      const v = argv[i + 1]
      if (!v || v.startsWith('--')) throw new Error('--paper 缺少试卷 ID')
      const n = Number(v)
      if (!Number.isInteger(n) || n <= 0) throw new Error(`--paper 必须为正整数，收到：${v}`)
      paperId = n
      i++
    } else if (arg.startsWith('--paper=')) {
      const v = arg.slice('--paper='.length)
      const n = Number(v)
      if (!Number.isInteger(n) || n <= 0) throw new Error(`--paper 必须为正整数，收到：${v}`)
      paperId = n
    } else if (arg === '--help' || arg === '-h') {
      console.log(
        '用法：npm run tag:topics -- [--dry-run] [--db <path>] [--level cet4|cet6] [--paper <id>] [--force]'
      )
      process.exit(0)
    } else {
      throw new Error(`未知参数：${arg}`)
    }
  }

  const envDb = process.env.CET6_DB?.trim()
  const dbPath = dbArg || (envDb && envDb.length > 0 ? envDb : defaultDbPath())
  return { dbPath, dryRun, level, paperId, force }
}

interface QuestionRow {
  id: number
  paper_id: number
  paper_title: string
  section: string
  q_no: number
  audio_start_ms: number | null
  audio_end_ms: number | null
  stem: string | null
  topic: string | null
  topic_source: string | null
}

interface OptionRow {
  question_id: number
  content: string
}

interface TranscriptRow {
  paper_id: number
  section: string
  start_ms: number
  end_ms: number
  text_en: string
}

interface SampleHit {
  paperTitle: string
  qNos: number[]
  topic: TopicCode
  score: number
  matched: string[]
}

function main(): void {
  const startAt = Date.now()
  const opts = parseArgs(process.argv.slice(2))

  console.log(`数据库：${opts.dbPath}`)
  console.log(
    `模式：${opts.dryRun ? 'dry-run（只预览不写库）' : '写入数据库'}${opts.force ? ' · --force（覆盖 manual）' : ''}`
  )
  if (opts.level) console.log(`筛选级别：${opts.level}`)
  if (opts.paperId !== null) console.log(`筛选试卷 ID：${opts.paperId}`)

  const db = openDatabase(opts.dbPath)
  try {
    // 确保 schema 已迁移到最新（含 questions.topic / topic_source）
    runMigrations(db, MIGRATIONS_DIR)

    const conditions: string[] = []
    const params: unknown[] = []
    if (opts.level) {
      conditions.push('UPPER(p.level) = ?')
      params.push(opts.level)
    }
    if (opts.paperId !== null) {
      conditions.push('q.paper_id = ?')
      params.push(opts.paperId)
    }
    const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : ''

    const qRows = db
      .prepare(
        `SELECT q.id, q.paper_id, p.title AS paper_title, q.section, q.q_no,
                q.audio_start_ms, q.audio_end_ms, q.stem, q.topic, q.topic_source
           FROM questions q
           JOIN papers p ON p.id = q.paper_id
          ${whereSql}
          ORDER BY q.paper_id, q.q_no`
      )
      .all(...params) as QuestionRow[]

    if (qRows.length === 0) {
      console.log('未匹配到任何题目，退出。')
      return
    }

    const qIds = qRows.map((q) => q.id)
    const optionMap = new Map<number, string[]>()
    const chunkSize = 500
    for (let i = 0; i < qIds.length; i += chunkSize) {
      const slice = qIds.slice(i, i + chunkSize)
      const ph = slice.map(() => '?').join(',')
      const oRows = db
        .prepare(
          `SELECT question_id, content FROM options WHERE question_id IN (${ph}) ORDER BY question_id, label`
        )
        .all(...slice) as OptionRow[]
      for (const o of oRows) {
        const list = optionMap.get(o.question_id)
        if (list) list.push(o.content)
        else optionMap.set(o.question_id, [o.content])
      }
    }

    const paperIds = [...new Set(qRows.map((q) => q.paper_id))]
    const tPh = paperIds.map(() => '?').join(',')
    const tRows = db
      .prepare(
        `SELECT paper_id, section, start_ms, end_ms, text_en
           FROM transcripts
          WHERE paper_id IN (${tPh})
          ORDER BY paper_id, start_ms`
      )
      .all(...paperIds) as TranscriptRow[]

    const paperTitleMap = new Map<number, string>()
    const sourceMap = new Map<number, string | null>()
    const taggingQuestions: TaggingQuestion[] = qRows.map((q) => {
      paperTitleMap.set(q.paper_id, q.paper_title)
      sourceMap.set(q.id, q.topic_source)
      return {
        id: q.id,
        paperId: q.paper_id,
        section: q.section,
        qNo: q.q_no,
        audioStartMs: q.audio_start_ms,
        audioEndMs: q.audio_end_ms,
        stem: q.stem,
        optionTexts: optionMap.get(q.id) ?? []
      }
    })

    const taggingTranscripts: TaggingTranscript[] = tRows.map((t) => ({
      paperId: t.paper_id,
      section: t.section,
      startMs: t.start_ms,
      endMs: t.end_ms,
      textEn: t.text_en
    }))

    const groups = groupByPassage(taggingQuestions, taggingTranscripts)

    const counts: Record<TopicCode, number> = {
      campus: 0,
      workplace: 0,
      tech: 0,
      environment: 0,
      health: 0,
      psychology: 0,
      business: 0,
      culture: 0,
      science: 0,
      society: 0
    }
    let untaggedCount = 0
    let skippedManual = 0

    const updates: { id: number; topic: TopicCode | null }[] = []
    const samples: SampleHit[] = []
    const sampleTopicsSeen = new Set<TopicCode>()

    for (const group of groups) {
      const scores: TopicScore[] = scoreTopics(group.text, TOPIC_KEYWORDS)
      const decision = decideTopic(scores)

      for (const q of group.questions) {
        const existingSource = sourceMap.get(q.id)
        if (!opts.force && existingSource === 'manual') {
          skippedManual++
          continue
        }
        updates.push({ id: q.id, topic: decision.topic })
        if (decision.topic) {
          counts[decision.topic]++
        } else {
          untaggedCount++
        }
      }

      if (opts.dryRun && decision.topic && scores[0]) {
        if (samples.length < 3 && !sampleTopicsSeen.has(decision.topic)) {
          sampleTopicsSeen.add(decision.topic)
          samples.push({
            paperTitle: paperTitleMap.get(group.paperId) ?? `Paper #${group.paperId}`,
            qNos: group.questions.map((q) => q.qNo),
            topic: decision.topic,
            score: decision.score,
            matched: scores[0].matched
          })
        }
      }
    }

    if (!opts.dryRun && updates.length > 0) {
      const updateTaggedStmt = db.prepare(
        `UPDATE questions SET topic = ?, topic_source = 'rule' WHERE id = ?`
      )
      const clearTopicStmt = db.prepare(
        `UPDATE questions SET topic = NULL, topic_source = NULL WHERE id = ?`
      )
      const tx = db.transaction((rows: { id: number; topic: TopicCode | null }[]) => {
        for (const row of rows) {
          if (row.topic) {
            updateTaggedStmt.run(row.topic, row.id)
          } else {
            clearTopicStmt.run(row.id)
          }
        }
      })
      tx(updates)
    }

    const processedTotal = updates.length
    const taggedTotal = processedTotal - untaggedCount
    const coveragePct =
      processedTotal > 0 ? ((taggedTotal / processedTotal) * 100).toFixed(1) : '0.0'
    const elapsedMs = Date.now() - startAt

    console.log('')
    console.log('主题分布：')
    const sortedTopics = [...TOPIC_CODES].sort((a, b) => counts[b] - counts[a])
    for (const code of sortedTopics) {
      console.log(`  ${code.padEnd(12)} ${TOPIC_TITLES[code].padEnd(8)} : ${counts[code]} 题`)
    }
    console.log('----------------------------------------')
    console.log(`已标注：${taggedTotal} / ${processedTotal} 题（覆盖率 ${coveragePct}%）`)
    console.log(`未标注：${untaggedCount} 题${skippedManual > 0 ? `（跳过 manual：${skippedManual} 题）` : ''}`)
    console.log(`耗时：${elapsedMs} ms`)

    if (opts.dryRun && samples.length > 0) {
      console.log('')
      console.log('抽样命中示例（3 条）：')
      samples.forEach((s, idx) => {
        console.log(
          `  ${idx + 1}. [${s.paperTitle}] Q${s.qNos.join(',Q')} -> ${s.topic} (${TOPIC_TITLES[s.topic]}) | 得分=${s.score} | 命中词=[${s.matched.join(', ')}]`
        )
      })
    }
  } finally {
    db.close()
  }
}

main()
