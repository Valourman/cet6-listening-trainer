/**
 * 方案 B 批量流水线：没有 OCR 原文的卷，直接拿 ASR 分段当原文。
 *
 * 每套三步：转写（或复用缓存）→ 产出 aligned.json → 写库。每步都可断点续跑：
 * - ASR 缓存存在且通过「末词贴着音频结尾」校验 → 不重转（这是最贵的一步）
 * - aligned.json 存在且库里已有该卷的 transcripts 行 → 不重写
 *
 * 为什么要有覆盖校验：faster-whisper 会静默少转末尾几分钟，产出的字幕看起来完整、
 * 实际后半段没有。这种静默失败必须在写库前拦下来。
 *
 * 用法：
 *   npx tsx scripts/ingest/asr-batch.ts [--limit N] [--only <key>] [--force] [--dry-run] [--db <path>]
 *
 * 单套失败不中断整批，末尾汇总成功/跳过/失败。
 */
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { checkCoverage, buildTranscribedPayload, parsePaperKey, type AsrFile } from './align-run'
import { toAsrWords } from './align-timestamps'
import {
  refineTranscriptPayload,
  resolveLlmCredentials,
  type LlmCredentials
} from './llm-refine-transcript'
import { openDatabase } from '../../src/main/db/client'
import { runMigrations } from '../../src/main/db/migrator'

const ROOT = fileURLToPath(new URL('../../', import.meta.url))
const RAW_DIR = join(ROOT, 'assets', 'raw', 'cet6')
const PROCESSED_DIR = join(ROOT, 'assets', 'processed')
const MIGRATIONS_DIR = join(ROOT, 'src', 'main', 'db', 'migrations')
const ASR_SCRIPT = join(ROOT, 'scripts', 'ingest', 'asr_transcribe.py')

const PYTHON = join(
  ROOT,
  'scripts',
  '.venv',
  process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python'
)

/** ASR 时长与库内音频时长允许的偏差：超过说明 ASR 跑的是另一个音频文件 */
const AUDIO_DURATION_TOLERANCE_MS = 2_000

type SqliteDb = ReturnType<typeof openDatabase>

interface Options {
  dbPath: string
  limit: number | null
  only: string | null
  force: boolean
  dryRun: boolean
  /**
   * 用现有 ASR 缓存重做原文并覆盖库内行，但**不重新转写**。
   *
   * `--force` 把「允许覆盖库」和「重新跑 ASR」绑在了一起，
   * 补一套已有缓存的残缺原文时没必要白跑几分钟 ASR。
   */
  overwriteDb: boolean
  /** 启用 LLM 结合题目选项做上下文纠错、M/W 角色标注与中文翻译 */
  refine: boolean
  /** 透传给 asr_transcribe.py --model（如 small / distil-large-v3 / large-v3-turbo） */
  whisperModel: string | null
  /** 可选级别过滤（cet4 / cet6），避免 --only 在同年月套号下撞车 */
  level: 'CET4' | 'CET6' | null
}

interface Candidate {
  paperId: number
  key: string
  level: string
  /** audio_assets.file_path，相对 assets/raw/<level> */
  filePath: string
  durationMs: number
}

type Outcome = 'ok' | 'skipped' | 'failed'

interface SetResult {
  key: string
  outcome: Outcome
  /** ASR 耗时（ms）；复用缓存为 0 */
  asrMs: number
  asrReused: boolean
  words: number
  lastWordEndMs: number
  sentenceCount: number
  detail: string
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
    limit: null,
    only: null,
    force: false,
    dryRun: false,
    overwriteDb: false,
    refine: false,
    whisperModel: null,
    level: null
  }

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--db') {
      const value = argv[i + 1]
      if (value === undefined || value.startsWith('--')) throw new Error('--db 缺少路径参数')
      options.dbPath = value
      i += 1
    } else if (arg === '--limit') {
      const value = argv[i + 1]
      const parsed = Number(value)
      if (value === undefined || !Number.isInteger(parsed) || parsed <= 0) {
        throw new Error(`--limit 需要正整数，收到：${value}`)
      }
      options.limit = parsed
      i += 1
    } else if (arg === '--only') {
      const value = argv[i + 1]
      if (value === undefined || value.startsWith('--')) throw new Error('--only 缺少卷标识')
      options.only = value
      i += 1
    } else if (arg === '--force') {
      options.force = true
    } else if (arg === '--overwrite-db') {
      options.overwriteDb = true
    } else if (arg === '--refine') {
      options.refine = true
    } else if (arg === '--whisper-model') {
      const value = argv[i + 1]
      if (value === undefined || value.startsWith('--')) throw new Error('--whisper-model 缺少模型名')
      options.whisperModel = value
      i += 1
    } else if (arg === '--level') {
      const value = (argv[i + 1] ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
      if (value !== 'CET4' && value !== 'CET6') throw new Error('--level 只支持 cet4 / cet6')
      options.level = value
      i += 1
    } else if (arg === '--dry-run') {
      options.dryRun = true
    } else if (arg === '--help' || arg === '-h') {
      console.log(
        '用法：npx tsx scripts/ingest/asr-batch.ts [--limit N] [--only <key>] [--force]\n' +
          '       [--overwrite-db] [--refine] [--whisper-model <model>] [--dry-run] [--db <path>]\n\n' +
          '--overwrite-db    复用现有 asr.json 缓存重做原文并覆盖库，不重新转写\n' +
          '--refine          启用大模型结合真题选项进行错词校对、M/W 角色标注与中文翻译\n' +
          '--whisper-model   指定 Whisper 模型（默认 small，可选 distil-large-v3 / large-v3-turbo）\n' +
          '--force           强制重新转写（会覆盖 ASR 缓存），耗时数分钟'
      )
      process.exit(0)
    } else {
      throw new Error(`未知参数：${arg}`)
    }
  }

  return options
}

function keyOf(candidate: { year: number; month: number; setNo: number }): string {
  return `${candidate.year}-${String(candidate.month).padStart(2, '0')}-set${candidate.setNo}`
}

/** 候选卷：papers 里还没有 transcripts 行的卷 */
function loadCandidates(db: SqliteDb, options: Options): Candidate[] {
  const rows = db
    .prepare(
      `SELECT p.id, p.year, p.month, p.set_no AS setNo, p.level, a.file_path AS filePath, a.duration_ms AS durationMs,
              (SELECT COUNT(*) FROM transcripts t WHERE t.paper_id = p.id) AS tc
         FROM papers p
         JOIN audio_assets a ON a.paper_id = p.id
        ORDER BY p.year, p.month, p.set_no`
    )
    .all() as {
    id: number
    year: number
    month: number
    setNo: number
    level: string
    filePath: string
    durationMs: number
    tc: number
  }[]

  const all = rows
    .map((row) => ({ ...row, level: (row.level ?? 'CET6').toUpperCase(), key: keyOf(row) }))
    .filter((row) => options.level === null || row.level === options.level)

  if (options.only !== null) {
    const hit = all.find((row) => row.key === options.only)
    if (hit === undefined) throw new Error(`--only ${options.only} 不在 papers 表里`)

    // 只保护「人工原文对齐」的产物；本脚本自己写的 asr-transcribe（含 +llm-refined）允许重跑（幂等）
    if (
      hit.tc > 0 &&
      !options.force &&
      !options.overwriteDb &&
      !sourceOfAlignedFile(hit.key, hit.level ?? 'CET6')?.startsWith('asr-transcribe')
    ) {
      throw new Error(
        `--only ${options.only} 已有 ${hit.tc} 行 transcripts（来源不是 asr-transcribe），` +
          `方案 B 会用 ASR 文本覆盖它；确认要覆盖请加 --overwrite-db（复用缓存）或 --force（重跑 ASR）`
      )
    }
    return [
      {
        paperId: hit.id,
        key: hit.key,
        level: hit.level ?? 'CET6',
        filePath: hit.filePath,
        durationMs: hit.durationMs
      }
    ]
  }

  return all
    .filter((row) => row.tc === 0)
    .map((row) => ({
      paperId: row.id,
      key: row.key,
      level: row.level ?? 'CET6',
      filePath: row.filePath,
      durationMs: row.durationMs
    }))
}

/** 缓存目录：CET-6 沿用 assets/processed/<dir>/，CET-4 独立放 assets/processed/cet4/<dir>/ 避免同月同套覆盖 */
function processedDirOf(level: string, dir: string): string {
  return level.toUpperCase() === 'CET4'
    ? join(PROCESSED_DIR, 'cet4', dir)
    : join(PROCESSED_DIR, dir)
}

/** 读 aligned.json 的 source，判断这套产物是谁产出的 */
function sourceOfAlignedFile(key: string, level = 'CET6'): string | null {
  const { dir, file } = parsePaperKey(key)
  const alignedPath = join(processedDirOf(level, dir), `${file}.aligned.json`)
  if (!existsSync(alignedPath)) return null
  try {
    const parsed = JSON.parse(readFileSync(alignedPath, 'utf8')) as { source?: string }
    return parsed.source ?? null
  } catch {
    return null
  }
}

/** 转写输入：优先用已归一化的 processed mp3，否则按级别取原始素材 */
function resolveAudioPath(key: string, level: string, rawFilePath: string): string | null {
  const { dir, file } = parsePaperKey(key)
  const processed = join(processedDirOf(level, dir), `${file}.mp3`)
  if (existsSync(processed)) return processed
  const levelDir = level.toUpperCase() === 'CET4' ? 'cet4' : 'cet6'
  const raw = join(ROOT, 'assets', 'raw', levelDir, rawFilePath)
  if (existsSync(raw)) return raw
  const fallbackRaw = join(RAW_DIR, rawFilePath)
  if (existsSync(fallbackRaw)) return fallbackRaw
  return null
}

interface CacheState {
  valid: boolean
  asr?: AsrFile
  detail: string
}

/** 缓存可用性：能解析、有词、末词贴着音频结尾、时长与库内一致 */
function inspectCache(asrPath: string, dbDurationMs: number): CacheState {
  if (!existsSync(asrPath)) return { valid: false, detail: '无缓存' }

  let asr: AsrFile
  try {
    asr = JSON.parse(readFileSync(asrPath, 'utf8')) as AsrFile
  } catch {
    return { valid: false, detail: '缓存损坏' }
  }
  if (!Array.isArray(asr.words) || asr.words.length === 0) {
    return { valid: false, detail: '缓存无词级数据' }
  }

  const durationMs = asr.durationMs ?? 0
  if (dbDurationMs > 0 && Math.abs(durationMs - dbDurationMs) > AUDIO_DURATION_TOLERANCE_MS) {
    return {
      valid: false,
      asr,
      detail: `缓存时长 ${(durationMs / 1000).toFixed(1)}s 与库内音频 ${(dbDurationMs / 1000).toFixed(1)}s 不符`
    }
  }

  const coverage = checkCoverage({
    mode: 'transcribe',
    lastWordEndMs: toAsrWords(asr.words)[asr.words.length - 1].endMs,
    audioDurationMs: durationMs
  })
  return { valid: coverage.ok, asr, detail: coverage.detail }
}

function runAsr(
  audioPath: string,
  asrPath: string,
  whisperModel: string | null
): { ok: boolean; elapsedMs: number; message: string } {
  mkdirSync(dirname(asrPath), { recursive: true })
  const startedAt = Date.now()
  const args = [ASR_SCRIPT, audioPath, '-o', asrPath]
  if (whisperModel) {
    args.push('--model', whisperModel)
  }
  const child = spawnSync(PYTHON, args, {
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024
  })
  const elapsedMs = Date.now() - startedAt

  if (child.error !== undefined) {
    return { ok: false, elapsedMs, message: `启动 python 失败：${child.error.message}` }
  }
  if (child.status !== 0) {
    const tail = `${child.stderr ?? ''}`.trim().split('\n').slice(-3).join(' / ')
    return { ok: false, elapsedMs, message: `转写进程退出码 ${child.status}：${tail}` }
  }
  if (!existsSync(asrPath)) {
    return { ok: false, elapsedMs, message: '转写进程正常退出但没有产出文件' }
  }
  return { ok: true, elapsedMs, message: '转写完成' }
}

function writeTranscripts(
  db: SqliteDb,
  paperId: number,
  payload: ReturnType<typeof buildTranscribedPayload>
): void {
  const remove = db.prepare('DELETE FROM transcripts WHERE paper_id = ?')
  const insert = db.prepare(
    `INSERT INTO transcripts
       (paper_id, section, seq, speaker, text_en, text_zh, start_ms, end_ms, aligned, question_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, NULL)`
  )

  const apply = db.transaction((rows: typeof payload.sentences) => {
    remove.run(paperId)
    for (const row of rows) {
      insert.run(
        paperId,
        row.section,
        row.seq,
        row.speaker,
        row.textEn,
        row.textZh ?? null,
        row.startMs,
        row.endMs
      )
    }
  })
  apply(payload.sentences)
}

function countRows(db: SqliteDb, paperId: number): number {
  const row = db
    .prepare('SELECT COUNT(*) AS c FROM transcripts WHERE paper_id = ?')
    .get(paperId) as { c: number }
  return row.c
}

async function processOne(
  db: SqliteDb,
  candidate: Candidate,
  options: Options,
  llmCredentials: LlmCredentials | null
): Promise<SetResult> {
  const { dir, file } = parsePaperKey(candidate.key)
  const cacheDir = processedDirOf(candidate.level, dir)
  const asrPath = join(cacheDir, `${file}.asr.json`)
  const alignedPath = join(cacheDir, `${file}.aligned.json`)
  const base: SetResult = {
    key: candidate.key,
    outcome: 'failed',
    asrMs: 0,
    asrReused: false,
    words: 0,
    lastWordEndMs: 0,
    sentenceCount: 0,
    detail: ''
  }

  const audioPath = resolveAudioPath(candidate.key, candidate.level, candidate.filePath)
  if (audioPath === null) {
    return { ...base, detail: `找不到音频：${candidate.filePath}` }
  }

  // ---- 断点续跑：ASR 缓存 + aligned.json + 库内行都在，且没要求重做，直接跳过 ----
  const cache = inspectCache(asrPath, candidate.durationMs)
  const alreadyInDb = countRows(db, candidate.paperId) > 0
  if (
    !options.force &&
    !options.overwriteDb &&
    cache.valid &&
    existsSync(alignedPath) &&
    alreadyInDb
  ) {
    const asr = cache.asr!
    return {
      ...base,
      outcome: 'skipped',
      asrReused: true,
      words: asr.words.length,
      lastWordEndMs: toAsrWords(asr.words)[asr.words.length - 1].endMs,
      sentenceCount: (JSON.parse(readFileSync(alignedPath, 'utf8')) as { sentences: unknown[] })
        .sentences.length,
      detail: '缓存与库内数据均已就绪'
    }
  }

  if (options.dryRun) {
    return {
      ...base,
      outcome: 'skipped',
      asrReused: cache.valid,
      detail: cache.valid ? `将复用缓存（${cache.detail}）` : `将转写（${cache.detail}）`
    }
  }

  // ---- 1. ASR ----
  let asr = cache.asr
  let asrMs = 0
  let asrReused = true
  if (options.force || !cache.valid) {
    asrReused = false
    const run = runAsr(audioPath, asrPath, options.whisperModel)
    asrMs = run.elapsedMs
    if (!run.ok) return { ...base, asrMs, detail: run.message }
    asr = JSON.parse(readFileSync(asrPath, 'utf8')) as AsrFile
  }
  if (asr === undefined) return { ...base, asrMs, detail: 'ASR 结果缺失' }

  const lastWordEndMs = toAsrWords(asr.words)[asr.words.length - 1].endMs
  const coverage = checkCoverage({
    mode: 'transcribe',
    lastWordEndMs,
    audioDurationMs: asr.durationMs ?? candidate.durationMs
  })
  if (!coverage.ok) {
    return {
      ...base,
      asrMs,
      asrReused,
      words: asr.words.length,
      lastWordEndMs,
      detail: `覆盖校验失败：${coverage.detail}`
    }
  }

  // ---- 2. aligned.json（可选 LLM 上下文纠错 + 角色标定 + 中文翻译） ----
  const examLevel = candidate.level.toUpperCase() === 'CET4' ? 'CET4' : 'CET6'
  let payload = buildTranscribedPayload(asr, candidate.key, examLevel)
  let refineSummary = ''
  if (options.refine && llmCredentials) {
    const refined = await refineTranscriptPayload(db, candidate.paperId, payload, {
      credentials: llmCredentials,
      onProgress: (done, total, section) => {
        process.stdout.write(`\r    [llm-refine] ${candidate.level}:${candidate.key} Section ${section}: ${done}/${total}`)
      }
    })
    if (payload.sentences.length > 0) process.stdout.write('\n')
    payload = refined.payload
    refineSummary = `｜LLM精修 ${refined.stats.refinedSentences}/${refined.stats.totalSentences}`
  }
  mkdirSync(dirname(alignedPath), { recursive: true })
  writeFileSync(alignedPath, `${JSON.stringify(payload, null, 1)}\n`, 'utf8')

  // ---- 3. 写库 ----
  writeTranscripts(db, candidate.paperId, payload)
  const written = countRows(db, candidate.paperId)
  if (written !== payload.sentences.length) {
    return {
      ...base,
      asrMs,
      asrReused,
      words: asr.words.length,
      lastWordEndMs,
      sentenceCount: payload.sentences.length,
      detail: `写库行数 ${written} ≠ 句数 ${payload.sentences.length}`
    }
  }

  return {
    ...base,
    outcome: 'ok',
    asrMs,
    asrReused,
    words: asr.words.length,
    lastWordEndMs,
    sentenceCount: payload.sentences.length,
    detail:
      (asrReused ? `复用缓存（${coverage.detail}）` : `转写完成（${coverage.detail}）`) +
      refineSummary
  }
}

async function main(): Promise<void> {
  let options: Options
  try {
    options = parseArgs(process.argv.slice(2))
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
    return
  }

  if (!existsSync(options.dbPath)) {
    console.error(`数据库不存在：${options.dbPath}`)
    process.exitCode = 1
    return
  }

  const db = openDatabase(options.dbPath)
  runMigrations(db, MIGRATIONS_DIR)

  let llmCredentials: LlmCredentials | null = null
  if (options.refine && !options.dryRun) {
    try {
      llmCredentials = resolveLlmCredentials(db)
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error))
      db.close()
      process.exitCode = 1
      return
    }
  }

  let candidates: Candidate[]
  try {
    candidates = loadCandidates(db, options)
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    db.close()
    process.exitCode = 1
    return
  }

  if (options.limit !== null) candidates = candidates.slice(0, options.limit)

  console.log(`数据库：${options.dbPath}`)
  console.log(
    `候选 ${candidates.length} 套${options.only === null ? '（papers 中还没有 transcripts 的卷）' : ''}` +
      `${options.force ? '｜--force 重转' : ''}` +
      `${options.refine ? `｜--refine LLM精修(${llmCredentials?.model ?? 'dry-run'})` : ''}` +
      `${options.dryRun ? '｜dry-run 不落盘' : ''}`
  )
  console.log('')

  const results: SetResult[] = []
  const batchStartedAt = Date.now()

  for (let index = 0; index < candidates.length; index += 1) {
    const candidate = candidates[index]
    const label = `[${index + 1}/${candidates.length}] ${candidate.level}:${candidate.key}`
    let result: SetResult
    try {
      result = await processOne(db, candidate, options, llmCredentials)
    } catch (error) {
      result = {
        key: candidate.key,
        outcome: 'failed',
        asrMs: 0,
        asrReused: false,
        words: 0,
        lastWordEndMs: 0,
        sentenceCount: 0,
        detail: error instanceof Error ? error.message : String(error)
      }
    }
    results.push(result)

    const mark = result.outcome === 'ok' ? '✓' : result.outcome === 'skipped' ? '–' : '✗'
    const asrPart = result.asrReused
      ? 'ASR 复用'
      : result.asrMs > 0
        ? `ASR ${(result.asrMs / 1000).toFixed(1)}s`
        : 'ASR 待跑'
    const numbers =
      result.words === 0
        ? ''
        : `  ${result.words} 词  末词 ${(result.lastWordEndMs / 1000).toFixed(1)}s  ${result.sentenceCount} 句`
    console.log(`${mark} ${label}  ${asrPart}${numbers}`)
    if (result.detail !== '') console.log(`    ${result.detail}`)
  }

  const elapsed = Date.now() - batchStartedAt
  const ok = results.filter((r) => r.outcome === 'ok')
  const skipped = results.filter((r) => r.outcome === 'skipped')
  const failed = results.filter((r) => r.outcome === 'failed')
  const transcribed = results.filter((r) => r.outcome === 'ok' && !r.asrReused)

  console.log('')
  console.log('-'.repeat(60))
  if (options.dryRun) {
    console.log(
      `预演 ${results.length} 套（未转写、未落盘、未写库）；总耗时 ${(elapsed / 1000).toFixed(1)}s`
    )
  } else {
    console.log(
      `成功 ${ok.length} 套 / 跳过 ${skipped.length} 套 / 失败 ${failed.length} 套；` +
        `总耗时 ${(elapsed / 1000).toFixed(1)}s`
    )
  }
  if (transcribed.length > 0) {
    const avg = transcribed.reduce((sum, r) => sum + r.asrMs, 0) / transcribed.length
    console.log(`本次实际转写 ${transcribed.length} 套，单套均 ${(avg / 1000).toFixed(1)}s`)
  }
  if (failed.length > 0)
    console.log(`失败明细：${failed.map((r) => `${r.key}（${r.detail}）`).join('；')}`)

  const total = db.prepare('SELECT COUNT(*) AS c FROM transcripts').get() as { c: number }
  console.log(`库内 transcripts 合计 ${total.c} 行`)

  db.close()
  process.exitCode = failed.length > 0 ? 1 : 0
}

void main()
