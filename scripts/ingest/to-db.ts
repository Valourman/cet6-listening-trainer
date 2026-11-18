/**
 * 入库：把 `assets/raw/cet6/_parsed/*.json` 灌进 SQLite（docs/06 §8 校验规则）
 *
 * 用法：
 *   npx tsx scripts/ingest/to-db.ts [--db <path>] [--reset [--yes]] [--dry-run] [--only 2023-06-set1]
 *
 * 关键约定：
 * 1. `transcripts.start_ms / end_ms` 是 NOT NULL，而解析产物的时间戳目前全为 null。
 *    没有完整时间戳的套，原文**整批不入库**——塞 0 会让播放器的二分查找把整篇原文
 *    堆在 0 秒，界面直接错乱。宁可暂时没有原文，等对齐任务回填后由后续脚本补写。
 * 2. 已存在的卷默认跳过而不是覆盖：覆盖会级联删掉用户的作答记录。
 * 3. 纯 Node 运行，不得 import electron；迁移目录必须显式传。
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type Database from 'better-sqlite3'
import { openDatabase } from '../../src/main/db/client'
import { runMigrations } from '../../src/main/db/migrator'
import {
  createPaperRepository,
  type PaperRepository
} from '../../src/main/db/repositories/paper.repository'
import type {
  OptionItem,
  PaperUpsertInput,
  QuestionType,
  QuestionUpsertInput,
  SectionCode,
  StemSource,
  TranscriptUpsertInput
} from '../../src/shared/types/domain'

const ROOT = fileURLToPath(new URL('../../', import.meta.url))

const cliArgs = process.argv.slice(2)
const levelArg =
  cliArgs.find((a) => a.startsWith('--level='))?.split('=')[1] ??
  (cliArgs.includes('cet4') ? 'cet4' : 'cet6')
const LEVEL: 'cet4' | 'cet6' = levelArg.toLowerCase() === 'cet4' ? 'cet4' : 'cet6'

function resolveRawDir(): string {
  const local = join(ROOT, 'assets', 'raw', LEVEL)
  if (existsSync(local)) return local
  const worktreeParent = resolve(ROOT, '../../..', 'assets', 'raw', LEVEL)
  if (existsSync(worktreeParent)) return worktreeParent
  return local
}

const RAW_DIR = resolveRawDir()
const PARSED_DIR = join(RAW_DIR, '_parsed')
const INVENTORY_PATH = join(RAW_DIR, '_audio_inventory.json')
const MIGRATIONS_DIR = join(ROOT, 'src', 'main', 'db', 'migrations')

/** 校验阈值（docs/06 §8） */
const TOTAL_QUESTIONS = 25
const OPTIONS_PER_QUESTION = 4
const ANSWER_SKEW_LIMIT = 12
const ANSWER_LABELS = ['A', 'B', 'C', 'D'] as const
const SECTIONS: SectionCode[] = ['A', 'B', 'C']
const QUESTION_TYPES: QuestionType[] = ['news', 'long_conversation', 'passage', 'lecture']

const EXIT_OK = 0
const EXIT_FAIL = 1

// ---- 中间 JSON 结构（与 scripts/ingest/index.ts 的输出一致） ----

interface ParsedPaper {
  year: number
  month: number
  setNo: number
  title: string
  level: string
  durationMs: number | null
}

interface ParsedAudio {
  filePath: string
  format: string
  durationMs: number | null
  sampleRate: number | null
  channels: number | null
  byteSize: number | null
  checksum: string | null
}

interface ParsedQuestion {
  qNo: number
  section: string
  type: string
  stem: string | null
  stemSource: string | null
  audioStartMs: number | null
  audioEndMs: number | null
  answerLabel: string
  options: OptionItem[]
}

interface ParsedTranscript {
  seq: number
  section: string
  speaker: string | null
  textEn: string
  startMs: number | null
  endMs: number | null
  questionId: number | null
}

interface ParsedSet {
  key: string
  file: string
  paper: ParsedPaper
  audio: ParsedAudio | null
  questions: ParsedQuestion[]
  transcripts: ParsedTranscript[]
}

// ---- 音频清单（可选，格式未定，读不到就跳过） ----

interface InventoryItem {
  path?: string
  durationMs?: number | null
  sampleRate?: number | null
  channels?: number | null
  sizeBytes?: number | null
}

interface Inventory {
  items?: InventoryItem[]
}

// ---- CLI ----

interface Options {
  dbPath: string
  reset: boolean
  dryRun: boolean
  only: string | null
  yes: boolean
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

function parseArgs(argv: string[]): Options {
  const options: Options = {
    dbPath: defaultDbPath(),
    reset: false,
    dryRun: false,
    only: null,
    yes: false
  }

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--db') {
      const value = argv[i + 1]
      if (value === undefined || value.startsWith('--')) throw new Error('--db 缺少路径参数')
      options.dbPath = value
      i += 1
    } else if (arg === '--reset') {
      options.reset = true
    } else if (arg === '--dry-run') {
      options.dryRun = true
    } else if (arg === '--yes' || arg === '-y') {
      options.yes = true
    } else if (arg === '--only') {
      const value = argv[i + 1]
      if (value === undefined || value.startsWith('--')) throw new Error('--only 缺少卷标识')
      options.only = value
      i += 1
    } else if (arg === '--level') {
      const value = argv[i + 1]
      if (value === undefined || value.startsWith('--')) throw new Error('--level 缺少参数')
      i += 1
    } else if (arg.startsWith('--level=')) {
      // already parsed at top
    } else if (arg === '--help' || arg === '-h') {
      console.log(
        '用法：npx tsx scripts/ingest/to-db.ts [--db <path>] [--reset [--yes]] [--dry-run] [--only <year>-<month>-set<N>]'
      )
      process.exit(EXIT_OK)
    } else {
      throw new Error(`未知参数：${arg}`)
    }
  }

  return options
}

// ---- 读取 ----

function setKeyOf(paper: ParsedPaper): string {
  return `${paper.year}-${String(paper.month).padStart(2, '0')}-set${paper.setNo}`
}

function readParsedSet(file: string): ParsedSet {
  const raw = JSON.parse(readFileSync(join(PARSED_DIR, file), 'utf8')) as {
    paper: ParsedPaper
    audio: ParsedAudio | null
    questions?: ParsedQuestion[]
    transcripts?: ParsedTranscript[]
  }
  return {
    key: setKeyOf(raw.paper),
    file,
    paper: raw.paper,
    audio: raw.audio ?? null,
    questions: raw.questions ?? [],
    transcripts: raw.transcripts ?? []
  }
}

function loadParsedSets(only: string | null): ParsedSet[] {
  if (!existsSync(PARSED_DIR)) {
    throw new Error(`解析产物目录不存在：${PARSED_DIR}`)
  }

  const files = readdirSync(PARSED_DIR)
    .filter((name) => name.endsWith('.json'))
    .sort((a, b) => a.localeCompare(b))

  const sets = files.map(readParsedSet).sort((a, b) => a.key.localeCompare(b.key))
  if (only === null) return sets

  const matched = sets.filter((set) => set.key === only || set.file === `${only}.json`)
  if (matched.length === 0) {
    throw new Error(`--only ${only} 未匹配到任何解析文件（可用示例：${sets[0]?.key ?? '无'}）`)
  }
  return matched
}

function loadInventory(): Map<string, InventoryItem> {
  const map = new Map<string, InventoryItem>()
  if (!existsSync(INVENTORY_PATH)) return map

  try {
    const parsed = JSON.parse(readFileSync(INVENTORY_PATH, 'utf8')) as Inventory
    for (const item of parsed.items ?? []) {
      if (typeof item.path === 'string') map.set(item.path.replace(/\\/g, '/'), item)
    }
  } catch (error) {
    console.warn(
      `警告：音频清单无法解析，已忽略（${error instanceof Error ? error.message : String(error)}）`
    )
  }
  return map
}

// ---- 校验 + 组装 ----

function toSection(raw: string): SectionCode {
  if (raw === 'A' || raw === 'B' || raw === 'C') return raw
  throw new Error(`非法 section：${raw}`)
}

function toQuestionType(raw: string): QuestionType {
  if (raw === 'news' || raw === 'long_conversation' || raw === 'passage' || raw === 'lecture')
    return raw
  throw new Error(`非法 type：${raw}`)
}

function toStemSource(raw: string | null): StemSource | null {
  if (raw === 'printed' || raw === 'asr') return raw
  return null
}

interface ValidatedSet {
  errors: string[]
  warnings: string[]
  input: PaperUpsertInput | null
  /** 原文入库情况说明（写进报告） */
  transcriptNote: string
  questionCount: number
  optionCount: number
  transcriptCount: number
}

function validateAndBuild(set: ParsedSet, inventory: Map<string, InventoryItem>): ValidatedSet {
  const errors: string[] = []
  const warnings: string[] = []
  const { paper, audio, questions } = set

  // 1. 题目数
  if (questions.length !== TOTAL_QUESTIONS) {
    errors.push(`题目数 ${questions.length} ≠ ${TOTAL_QUESTIONS}`)
  }

  // 2. 每题选项数
  const badOptions = questions.filter((q) => q.options.length !== OPTIONS_PER_QUESTION)
  if (badOptions.length > 0) {
    errors.push(
      `选项数异常：${badOptions.map((q) => `第${q.qNo}题${q.options.length}项`).join('、')}`
    )
  }

  // 3. 答案标签合法
  const badLabels = questions.filter(
    (q) => !(ANSWER_LABELS as readonly string[]).includes(q.answerLabel)
  )
  if (badLabels.length > 0) {
    errors.push(`答案标签非法：${badLabels.map((q) => `${q.qNo}=${q.answerLabel}`).join('、')}`)
  }

  // 3b. section / type 取值合法（Repository 只接受枚举，提前拦下给出可读报错）
  const badEnum = questions.filter(
    (q) =>
      !SECTIONS.includes(q.section as SectionCode) ||
      !QUESTION_TYPES.includes(q.type as QuestionType)
  )
  if (badEnum.length > 0) {
    errors.push(
      `section/type 非法：${badEnum.map((q) => `第${q.qNo}题 ${q.section}/${q.type}`).join('、')}`
    )
  }

  // 4. 答案分布（仅告警：多半是答案错位，但不阻断入库）
  const distribution = new Map<string, number>()
  for (const q of questions) {
    distribution.set(q.answerLabel, (distribution.get(q.answerLabel) ?? 0) + 1)
  }
  const skew = [...distribution.entries()].filter(([, count]) => count > ANSWER_SKEW_LIMIT)
  if (skew.length > 0) {
    warnings.push(
      `答案分布可疑：${skew.map(([label, count]) => `${label}=${count}次`).join('、')}（>${ANSWER_SKEW_LIMIT}）`
    )
  }

  // 5. 音频文件存在
  let audioInput: PaperUpsertInput['audio'] = null
  if (audio === null) {
    errors.push('缺 audio 段，无法挂载音频')
  } else {
    const relative = audio.filePath.replace(/\\/g, '/')
    if (!existsSync(join(RAW_DIR, relative))) {
      errors.push(`音频文件不存在：${relative}`)
    } else {
      const meta = inventory.get(relative)
      const durationMs = meta?.durationMs ?? audio.durationMs
      if (durationMs === null || durationMs === undefined || durationMs <= 0) {
        // audio_assets.duration_ms 是 NOT NULL，没有真实时长就不写这行，避免伪造 0
        warnings.push('音频时长未知，未写入 audio_assets（请先跑音频探测）')
      } else {
        audioInput = {
          filePath: relative,
          format: audio.format,
          durationMs,
          sampleRate: meta?.sampleRate ?? audio.sampleRate,
          channels: meta?.channels ?? audio.channels,
          byteSize: audio.byteSize ?? meta?.sizeBytes ?? null,
          checksum: audio.checksum
        }
      }
    }
  }

  // 6. 原文时间戳：完整才入库；任一缺失则整批跳过（见文件头约定 1）
  const timed: { line: ParsedTranscript; startMs: number; endMs: number }[] = []
  let untimed = 0
  for (const line of set.transcripts) {
    if (line.startMs === null || line.endMs === null) {
      untimed += 1
      continue
    }
    timed.push({ line, startMs: line.startMs, endMs: line.endMs })
  }

  const transcripts: TranscriptUpsertInput[] = []
  let transcriptNote = '无原文'
  if (set.transcripts.length > 0 && untimed > 0) {
    transcriptNote = `原文 ${set.transcripts.length} 句待对齐（时间戳未回填），暂不入库`
  } else if (timed.length > 0) {
    for (const item of timed) {
      if (item.endMs <= item.startMs) {
        errors.push(`原文第${item.line.seq}句时间戳非法：${item.startMs}→${item.endMs}`)
      }
      if (!SECTIONS.includes(item.line.section as SectionCode)) {
        errors.push(`原文第${item.line.seq}句 section 非法：${item.line.section}`)
      }
    }
    for (let i = 1; i < timed.length; i += 1) {
      if (timed[i].startMs <= timed[i - 1].startMs) {
        errors.push(
          `原文时间戳非严格递增：第${timed[i].line.seq}句 ${timed[i].startMs}ms ≤ 第${timed[i - 1].line.seq}句 ${timed[i - 1].startMs}ms`
        )
        break
      }
    }
    if (errors.length === 0) {
      for (const item of timed) {
        transcripts.push({
          section: item.line.section as SectionCode,
          seq: item.line.seq,
          speaker: item.line.speaker,
          textEn: item.line.textEn,
          textZh: null,
          startMs: item.startMs,
          endMs: item.endMs,
          qNo: null
        })
      }
      transcriptNote = `原文 ${transcripts.length} 句`
    }
  }

  const questionInputs: QuestionUpsertInput[] = questions.map((q) => ({
    section: toSection(q.section),
    qNo: q.qNo,
    type: toQuestionType(q.type),
    stem: q.stem,
    stemSource: toStemSource(q.stemSource),
    audioStartMs: q.audioStartMs,
    audioEndMs: q.audioEndMs,
    answerLabel: q.answerLabel,
    options: q.options.map((option) => ({ label: option.label, content: option.content }))
  }))

  const input: PaperUpsertInput | null =
    errors.length > 0
      ? null
      : {
          paper: {
            year: paper.year,
            month: paper.month,
            setNo: paper.setNo,
            title: paper.title,
            level: paper.level,
            totalQuestions: questions.length,
            durationMs: paper.durationMs,
            sourceUrl: null
          },
          audio: audioInput,
          questions: questionInputs,
          transcripts
        }

  return {
    errors,
    warnings,
    input,
    transcriptNote,
    questionCount: questions.length,
    optionCount: questions.reduce((sum, q) => sum + q.options.length, 0),
    transcriptCount: transcripts.length
  }
}

// ---- 输出 ----

function displayWidth(text: string): number {
  return [...text].reduce((sum, ch) => {
    const code = ch.codePointAt(0) ?? 0
    const wide =
      code >= 0x1100 &&
      (code <= 0x115f || (code >= 0x2e80 && code <= 0xa4cf) || (code >= 0xff00 && code <= 0xff60))
    return sum + (wide ? 2 : 1)
  }, 0)
}

function pad(text: string, target: number): string {
  return text + ' '.repeat(Math.max(0, target - displayWidth(text)))
}

type Status = 'OK' | 'EXIST' | 'DRY' | 'FAIL' | 'ERR'

interface RowResult {
  key: string
  questionCount: number
  optionCount: number
  transcriptCount: number
  status: Status
  detail: string
}

function printTable(rows: RowResult[]): void {
  const widths = [16, 5, 6, 6, 6]
  const header = ['卷', '题数', '选项', '原文', '状态'].map((title, i) => pad(title, widths[i]))
  console.log(header.join(''))
  console.log('-'.repeat(78))
  for (const row of rows) {
    const cells = [
      pad(row.key, widths[0]),
      pad(String(row.questionCount), widths[1]),
      pad(String(row.optionCount), widths[2]),
      pad(String(row.transcriptCount), widths[3]),
      pad(row.status, widths[4])
    ]
    console.log(cells.join('') + (row.detail === '' ? '' : `  ${row.detail}`))
  }
}

interface DbCounts {
  papers: number
  questions: number
  options: number
  transcripts: number
}

function readCounts(db: Database.Database): DbCounts {
  return db
    .prepare(
      `SELECT (SELECT COUNT(*) FROM papers) AS papers,
              (SELECT COUNT(*) FROM questions) AS questions,
              (SELECT COUNT(*) FROM options) AS options,
              (SELECT COUNT(*) FROM transcripts) AS transcripts`
    )
    .get() as DbCounts
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

// ---- 主流程 ----

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2))
  const sets = loadParsedSets(options.only)
  const inventory = loadInventory()

  console.log(`解析产物：${sets.length} 套（${PARSED_DIR}）`)
  console.log(`目标数据库：${options.dbPath}`)
  if (options.dryRun) console.log('模式：dry-run（只校验，不写库，不连库）')
  if (inventory.size === 0) console.log('音频清单：未找到或为空，音频元数据仅用解析产物自带字段')
  else console.log(`音频清单：${inventory.size} 条`)
  console.log('')

  let db: Database.Database | null = null
  let repo: PaperRepository | null = null

  if (!options.dryRun) {
    db = openDatabase(options.dbPath)
    runMigrations(db, MIGRATIONS_DIR)
    repo = createPaperRepository(db)
  }

  try {
    if (options.reset && db !== null) {
      const counts = readCounts(db)
      const attempts = (db.prepare(`SELECT COUNT(*) AS c FROM attempts`).get() as { c: number }).c
      console.log(
        `[reset] 将删除 ${counts.papers} 套卷及其全部作答记录（attempts ${attempts} 条、questions ${counts.questions} 条、transcripts ${counts.transcripts} 条）`
      )
      if (!options.yes) {
        console.log('[reset] 未指定 --yes，3 秒后继续（非交互环境不会等待输入）…')
        await sleep(3000)
      }
      db.prepare(`DELETE FROM papers`).run()
      console.log(`[reset] 已清空 papers，剩余 ${readCounts(db).papers} 套`)
      console.log('')
    }

    const rows: RowResult[] = []

    for (const set of sets) {
      const validated = validateAndBuild(set, inventory)
      const detailParts = [...validated.errors, ...validated.warnings]

      if (validated.errors.length > 0 || validated.input === null) {
        rows.push({
          key: set.key,
          questionCount: validated.questionCount,
          optionCount: validated.optionCount,
          transcriptCount: validated.transcriptCount,
          status: 'FAIL',
          detail: detailParts.join('；')
        })
        continue
      }

      if (options.dryRun) {
        rows.push({
          key: set.key,
          questionCount: validated.questionCount,
          optionCount: validated.optionCount,
          transcriptCount: validated.transcriptCount,
          status: 'DRY',
          detail: [validated.transcriptNote, ...detailParts].join('；')
        })
        continue
      }

      if (db === null || repo === null) throw new Error('内部错误：数据库未初始化')

      const existing = db
        .prepare(`SELECT id FROM papers WHERE year = ? AND month = ? AND set_no = ? AND level = ?`)
        .get(
          validated.input.paper.year,
          validated.input.paper.month,
          validated.input.paper.setNo ?? 1,
          validated.input.paper.level ?? 'CET6'
        ) as { id: number } | undefined

      if (existing && !options.reset) {
        rows.push({
          key: set.key,
          questionCount: validated.questionCount,
          optionCount: validated.optionCount,
          transcriptCount: validated.transcriptCount,
          status: 'EXIST',
          detail: `已存在（id=${existing.id}），跳过以免覆盖作答记录；需重导请加 --reset`
        })
        continue
      }

      try {
        repo.upsert(validated.input)
        rows.push({
          key: set.key,
          questionCount: validated.questionCount,
          optionCount: validated.optionCount,
          transcriptCount: validated.transcriptCount,
          status: 'OK',
          detail: [validated.transcriptNote, ...detailParts].join('；')
        })
      } catch (error) {
        rows.push({
          key: set.key,
          questionCount: validated.questionCount,
          optionCount: validated.optionCount,
          transcriptCount: validated.transcriptCount,
          status: 'ERR',
          detail: `写库失败：${error instanceof Error ? error.message : String(error)}`
        })
      }
    }

    console.log('')
    printTable(rows)

    const count = (status: Status): number => rows.filter((row) => row.status === status).length
    const sum = (pick: (row: RowResult) => number): number =>
      rows
        .filter((row) => row.status === 'OK' || row.status === 'DRY')
        .reduce((total, row) => total + pick(row), 0)

    console.log('-'.repeat(78))
    console.log(
      `合计：成功 ${count('OK')} / 已存在跳过 ${count('EXIST')} / 校验通过(dry) ${count('DRY')} / ` +
        `校验失败 ${count('FAIL')} / 写库异常 ${count('ERR')}；` +
        `题目 ${sum((r) => r.questionCount)}、选项 ${sum((r) => r.optionCount)}、原文 ${sum((r) => r.transcriptCount)} 句`
    )

    if (db !== null) {
      const counts = readCounts(db)
      console.log(
        `库内实际：papers ${counts.papers}、questions ${counts.questions}、options ${counts.options}、transcripts ${counts.transcripts}`
      )
    }

    const failures = rows.filter((row) => row.status === 'FAIL' || row.status === 'ERR')
    if (failures.length > 0) {
      console.log('')
      console.log(`失败明细（${failures.length} 套）：`)
      for (const row of failures) console.log(`  - ${row.key}：${row.detail}`)
    }

    process.exitCode = failures.length > 0 ? EXIT_FAIL : EXIT_OK
  } finally {
    if (db !== null) db.close()
  }
}

main().catch((error: unknown) => {
  console.error(
    `入库失败：${error instanceof Error ? (error.stack ?? error.message) : String(error)}`
  )
  process.exit(EXIT_FAIL)
})
