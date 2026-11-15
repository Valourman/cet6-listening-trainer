/**
 * 回填：把 ASR 词级强制对齐产出的句级时间戳写进 `transcripts` 表。
 *
 * 用法：
 *   npx tsx scripts/ingest/backfill-transcripts.ts \
 *     [--db <path>] [--dry-run] [--only <year>-<month>-set<N>] [--min-word-hit <0-1>]
 *
 * 关键约定：
 * 1. 扫描 `assets/processed/<year>-<month>/*.aligned.json`，目录里有几套就跑几套，
 *    不写死文件名（新对齐产物落盘后无需改脚本）。
 * 2. `matched: false` 的句子**照常入库**，但 `aligned = 0`。它们的文本是对的，只是时间戳
 *    是纯插值、误差秒级——丢弃会让原文面板缺句、句子顺序断裂，所以保留文本、标记不可信，
 *    由前端在渲染卡拉 OK 高亮时按该标记降级。
 * 3. 幂等：同一套先 `DELETE FROM transcripts WHERE paper_id = ?` 再插入，重跑不产生重复行。
 * 4. 单套校验失败只跳过该套并报告原因，不中断整批。
 * 5. 纯 Node 运行，不得 import electron；迁移目录必须显式传。
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import Database from 'better-sqlite3'
import { openDatabase } from '../../src/main/db/client'
import { runMigrations } from '../../src/main/db/migrator'

const ROOT = fileURLToPath(new URL('../../', import.meta.url))
const PROCESSED_DIR = join(ROOT, 'assets', 'processed')
const PARSED_DIR = join(ROOT, 'assets', 'raw', 'cet6', '_parsed')
const MIGRATIONS_DIR = join(ROOT, 'src', 'main', 'db', 'migrations')

/** 最后一句允许超出音频时长的容差（编码尾帧 / 静音填充） */
const OVERRUN_TOLERANCE_MS = 5000
/** 词命中率默认门槛：比句命中率诚实（常见词 the/a/you 会让句命中率虚高） */
const DEFAULT_MIN_WORD_HIT = 0.6
const SECTIONS = ['A', 'B', 'C'] as const

const EXIT_OK = 0
const EXIT_FAIL = 1

type SqliteDb = ReturnType<typeof openDatabase>

// ---- 产物结构（与 scripts/ingest/align-timestamps.ts 的输出一致） ----

interface AlignedPaper {
  year: number
  month: number
  setNo: number
  level?: string
}

interface AlignedStats {
  total?: number
  matched?: number
  matchRate?: number
  wordHitRate?: number
  overlaps?: number
}

interface AlignedSentence {
  seq: number
  section: string
  speaker: string | null
  textEn: string
  startMs: number
  endMs: number
  matched: boolean
}

interface AlignedFile {
  paper: AlignedPaper
  source?: string
  model?: string
  stats?: AlignedStats
  sentences?: AlignedSentence[]
}

interface ParsedTranscriptLine {
  seq: number
  section?: string | null
  speaker?: string | null
  textEn: string
}

interface ParsedFile {
  paper?: AlignedPaper
  transcripts?: ParsedTranscriptLine[]
}

interface LoadedSet {
  key: string
  file: string
  aligned: AlignedFile
  parsed: ParsedFile | null
}

// ---- CLI ----

interface Options {
  dbPath: string
  dryRun: boolean
  only: string | null
  minWordHit: number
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
    dryRun: false,
    only: null,
    minWordHit: DEFAULT_MIN_WORD_HIT
  }

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--db') {
      const value = argv[i + 1]
      if (value === undefined || value.startsWith('--')) throw new Error('--db 缺少路径参数')
      options.dbPath = value
      i += 1
    } else if (arg === '--dry-run') {
      options.dryRun = true
    } else if (arg === '--only') {
      const value = argv[i + 1]
      if (value === undefined || value.startsWith('--')) throw new Error('--only 缺少卷标识')
      options.only = value
      i += 1
    } else if (arg === '--min-word-hit') {
      const value = argv[i + 1]
      if (value === undefined || value.startsWith('--')) throw new Error('--min-word-hit 缺少数值')
      const parsed = Number(value)
      if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1) {
        throw new Error(`--min-word-hit 需在 0~1 之间，收到：${value}`)
      }
      options.minWordHit = parsed
      i += 1
    } else if (arg === '--help' || arg === '-h') {
      console.log(
        '用法：npx tsx scripts/ingest/backfill-transcripts.ts [--db <path>] [--dry-run] ' +
          '[--only <year>-<month>-set<N>] [--min-word-hit <0-1>]'
      )
      process.exit(EXIT_OK)
    } else {
      throw new Error(`未知参数：${arg}`)
    }
  }

  return options
}

// ---- 读取 ----

function setKeyOf(paper: AlignedPaper): string {
  return `${paper.year}-${String(paper.month).padStart(2, '0')}-set${paper.setNo}`
}

function listAlignedFiles(): string[] {
  if (!existsSync(PROCESSED_DIR)) {
    throw new Error(`对齐产物目录不存在：${PROCESSED_DIR}`)
  }

  const files: string[] = []
  for (const entry of readdirSync(PROCESSED_DIR, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const dir = join(PROCESSED_DIR, entry.name)
    for (const name of readdirSync(dir)) {
      if (name.endsWith('.aligned.json')) files.push(join(dir, name))
    }
  }
  return files.sort((a, b) => a.localeCompare(b))
}

function loadSets(only: string | null): LoadedSet[] {
  const sets: LoadedSet[] = []

  for (const file of listAlignedFiles()) {
    let aligned: AlignedFile
    try {
      aligned = JSON.parse(readFileSync(file, 'utf8')) as AlignedFile
    } catch (error) {
      console.warn(
        `警告：无法解析 ${file}，已跳过（${error instanceof Error ? error.message : String(error)}）`
      )
      continue
    }
    if (!aligned.paper || typeof aligned.paper.year !== 'number') {
      console.warn(`警告：${file} 缺 paper 段，已跳过`)
      continue
    }

    const key = setKeyOf(aligned.paper)
    const parsedPath = join(PARSED_DIR, `${key}.json`)
    let parsed: ParsedFile | null = null
    if (existsSync(parsedPath)) {
      try {
        parsed = JSON.parse(readFileSync(parsedPath, 'utf8')) as ParsedFile
      } catch {
        parsed = null
      }
    }

    sets.push({ key, file, aligned, parsed })
  }

  sets.sort((a, b) => a.key.localeCompare(b.key))
  if (only === null) return sets

  const matched = sets.filter(
    (set) => set.key === only || basename(set.file) === `${only}.aligned.json`
  )
  if (matched.length === 0) {
    throw new Error(
      `--only ${only} 未匹配到任何对齐产物（可用示例：${sets[0]?.key ?? '无，assets/processed 下暂无 .aligned.json'}）`
    )
  }
  return matched
}

// ---- 校验 ----

interface Check {
  label: string
  ok: boolean
  detail: string
}

interface RowInput {
  section: string
  seq: number
  speaker: string | null
  textEn: string
  startMs: number
  endMs: number
  aligned: 0 | 1
}

interface Validation {
  paperId: number | null
  checks: Check[]
  errors: string[]
  warnings: string[]
  rows: RowInput[]
  alignedCount: number
  interpolatedCount: number
}

function toSection(raw: string): string | null {
  return (SECTIONS as readonly string[]).includes(raw) ? raw : null
}

/** 音频时长：优先库内 audio_assets，退而求其次读同目录 .asr.json 的 durationMs */
function resolveAudioDurationMs(
  db: SqliteDb | null,
  paperId: number | null,
  alignedPath: string
): number | null {
  if (db !== null && paperId !== null) {
    const row = db
      .prepare(`SELECT duration_ms FROM audio_assets WHERE paper_id = ? ORDER BY id LIMIT 1`)
      .get(paperId) as { duration_ms: number } | undefined
    if (row && row.duration_ms > 0) return row.duration_ms
  }

  const asrPath = alignedPath.replace(/\.aligned\.json$/, '.asr.json')
  if (existsSync(asrPath)) {
    try {
      const asr = JSON.parse(readFileSync(asrPath, 'utf8')) as { durationMs?: number }
      if (typeof asr.durationMs === 'number' && asr.durationMs > 0) return asr.durationMs
    } catch {
      /* 读不到就当未知 */
    }
  }

  return null
}

function validate(set: LoadedSet, db: SqliteDb | null, minWordHit: number): Validation {
  const checks: Check[] = []
  const errors: string[] = []
  const warnings: string[] = []
  const rows: RowInput[] = []
  const { aligned, parsed } = set
  const paper = aligned.paper
  const sentences = aligned.sentences ?? []

  // 1. 找到对应 paper
  let paperId: number | null = null
  if (db === null) {
    checks.push({ label: '试卷', ok: true, detail: '未连库，跳过（dry-run）' })
    warnings.push('未连库，无法校验试卷是否已入库')
  } else {
    const row = db
      .prepare(`SELECT id FROM papers WHERE year = ? AND month = ? AND set_no = ? AND level = ?`)
      .get(paper.year, paper.month, paper.setNo, paper.level ?? 'CET6') as
      { id: number } | undefined
    if (row) {
      paperId = row.id
      checks.push({ label: '试卷', ok: true, detail: `id=${row.id}` })
    } else {
      checks.push({ label: '试卷', ok: false, detail: '库内无此卷' })
      errors.push(
        `该套题库尚未入库：papers 无 (${paper.year}, ${paper.month}, set${paper.setNo})，请先跑 to-db.ts`
      )
    }
  }

  // 2. 句子数 > 0
  if (sentences.length > 0) {
    checks.push({ label: '句数', ok: true, detail: String(sentences.length) })
  } else {
    checks.push({ label: '句数', ok: false, detail: '0 句' })
    errors.push('对齐产物里没有 sentences')
  }

  // 8. seq 与 _parsed 一一对上（数量 + 序号）
  if (parsed === null) {
    checks.push({ label: 'seq', ok: false, detail: '缺 _parsed 原文' })
    errors.push(
      `缺少 ${set.key} 的解析产物（assets/raw/cet6/_parsed/${set.key}.json），无法校验 seq`
    )
  } else {
    const parsedLines = parsed.transcripts ?? []
    const parsedSeqs = parsedLines.map((line) => line.seq)
    const alignedSeqs = sentences.map((sentence) => sentence.seq)
    const sameLength = parsedSeqs.length === alignedSeqs.length
    const firstDiff = sameLength
      ? alignedSeqs.findIndex((seq, i) => seq !== parsedSeqs[i])
      : Math.min(alignedSeqs.length, parsedSeqs.length)

    if (sameLength && firstDiff === -1) {
      checks.push({ label: 'seq', ok: true, detail: `${alignedSeqs.length} 句对应` })

      const textMismatch = sentences.filter((sentence, i) => {
        const line = parsedLines[i]
        return line !== undefined && line.textEn !== sentence.textEn
      })
      if (textMismatch.length > 0) {
        warnings.push(
          `有 ${textMismatch.length} 句文本与 _parsed 不一致（以 _parsed 为准），首个：seq ${textMismatch[0].seq}`
        )
      }
    } else {
      const detail = sameLength
        ? `第 ${firstDiff + 1} 位序号不一致（对齐 ${alignedSeqs[firstDiff]} vs 原文 ${parsedSeqs[firstDiff]}）`
        : `数量不一致（对齐 ${alignedSeqs.length} vs 原文 ${parsedSeqs.length}）`
      checks.push({ label: 'seq', ok: false, detail })
      errors.push(`seq 与 _parsed 对不上：${detail}`)
    }
  }

  // 3. startMs 严格递增
  const badIncrease = sentences.findIndex(
    (sentence, i) => i > 0 && sentence.startMs <= sentences[i - 1].startMs
  )
  if (badIncrease === -1) {
    checks.push({ label: '递增', ok: true, detail: '严格递增' })
  } else {
    checks.push({ label: '递增', ok: false, detail: `第 ${sentences[badIncrease].seq} 句回退` })
    errors.push(
      `startMs 非严格递增：seq ${sentences[badIncrease].seq} 的 ${sentences[badIncrease].startMs}ms ≤ 前一句 ${sentences[badIncrease - 1].startMs}ms`
    )
  }

  // 4. endMs > startMs
  const badRange = sentences.filter((sentence) => sentence.endMs <= sentence.startMs)
  if (badRange.length === 0) {
    checks.push({ label: '区间', ok: true, detail: '每句 end>start' })
  } else {
    checks.push({ label: '区间', ok: false, detail: `${badRange.length} 句非法` })
    errors.push(
      `时间区间非法：${badRange
        .slice(0, 5)
        .map((sentence) => `seq ${sentence.seq}(${sentence.startMs}→${sentence.endMs})`)
        .join('、')}`
    )
  }

  // 5. 相邻句不重叠
  const overlap = sentences.findIndex(
    (sentence, i) => i > 0 && sentence.startMs < sentences[i - 1].endMs
  )
  if (overlap === -1) {
    checks.push({ label: '不重叠', ok: true, detail: '相邻无交叠' })
  } else {
    checks.push({ label: '不重叠', ok: false, detail: `第 ${sentences[overlap].seq} 句重叠` })
    errors.push(
      `相邻句重叠：seq ${sentences[overlap].seq} 起点 ${sentences[overlap].startMs}ms < 前一句终点 ${sentences[overlap - 1].endMs}ms`
    )
  }

  // 6. 最后一句 endMs ≤ 音频时长 + 5s
  const audioDurationMs = resolveAudioDurationMs(db, paperId, set.file)
  const lastEndMs = sentences.length > 0 ? sentences[sentences.length - 1].endMs : 0
  if (audioDurationMs === null) {
    checks.push({ label: '越界', ok: true, detail: '音频时长未知，跳过' })
    warnings.push('音频时长未知，未做越界校验')
  } else if (lastEndMs <= audioDurationMs + OVERRUN_TOLERANCE_MS) {
    checks.push({
      label: '越界',
      ok: true,
      detail: `末句 ${(lastEndMs / 1000).toFixed(1)}s / 音频 ${(audioDurationMs / 1000).toFixed(1)}s`
    })
  } else {
    checks.push({
      label: '越界',
      ok: false,
      detail: `末句 ${(lastEndMs / 1000).toFixed(1)}s > 音频 ${(audioDurationMs / 1000).toFixed(1)}s`
    })
    errors.push(
      `最后一句 endMs ${lastEndMs}ms 超出音频时长 ${audioDurationMs}ms 超过 ${OVERRUN_TOLERANCE_MS}ms 容差`
    )
  }

  // 7. wordHitRate ≥ 门槛
  const wordHitRate = aligned.stats?.wordHitRate
  if (typeof wordHitRate !== 'number' || !Number.isFinite(wordHitRate)) {
    checks.push({ label: '词命中', ok: false, detail: '产物缺 wordHitRate' })
    errors.push(
      '对齐产物缺 stats.wordHitRate，无法做质量门槛判断（请用新版 align-timestamps 重跑）'
    )
  } else if (wordHitRate >= minWordHit) {
    checks.push({
      label: '词命中',
      ok: true,
      detail: `${(wordHitRate * 100).toFixed(1)}% ≥ ${(minWordHit * 100).toFixed(0)}%`
    })
  } else {
    checks.push({
      label: '词命中',
      ok: false,
      detail: `${(wordHitRate * 100).toFixed(1)}% < ${(minWordHit * 100).toFixed(0)}%`
    })
    errors.push(
      `词命中率 ${(wordHitRate * 100).toFixed(1)}% 低于门槛 ${(minWordHit * 100).toFixed(0)}%，整批跳过（时间戳不可信）`
    )
  }

  // ---- 组装行：文本以 _parsed 为准，时间戳来自对齐产物 ----
  let alignedCount = 0
  let interpolatedCount = 0
  for (let i = 0; i < sentences.length; i += 1) {
    const sentence = sentences[i]
    const section = toSection(sentence.section)
    if (section === null) {
      errors.push(`seq ${sentence.seq} 的 section 非法：${sentence.section}`)
      continue
    }
    const textEn = parsed?.transcripts?.[i]?.textEn ?? sentence.textEn
    if (typeof textEn !== 'string' || textEn.trim() === '') {
      errors.push(`seq ${sentence.seq} 文本为空`)
      continue
    }
    if (sentence.matched) alignedCount += 1
    else interpolatedCount += 1
    const speaker = sentence.speaker ?? parsed?.transcripts?.[i]?.speaker ?? null
    rows.push({
      section,
      seq: sentence.seq,
      speaker,
      textEn,
      startMs: sentence.startMs,
      endMs: sentence.endMs,
      aligned: sentence.matched ? 1 : 0
    })
  }

  if (interpolatedCount > 0) {
    warnings.push(`${interpolatedCount} 句为插值时间（aligned=0），不参与卡拉 OK 高亮`)
  }

  return { paperId, checks, errors, warnings, rows, alignedCount, interpolatedCount }
}

// ---- 写库 ----

function writeRows(db: SqliteDb, paperId: number, rows: RowInput[]): void {
  const remove = db.prepare(`DELETE FROM transcripts WHERE paper_id = ?`)
  const insert = db.prepare(
    `INSERT INTO transcripts
       (paper_id, section, seq, speaker, text_en, text_zh, start_ms, end_ms, aligned, question_id)
     VALUES (@paperId, @section, @seq, @speaker, @textEn, NULL, @startMs, @endMs, @aligned, NULL)`
  )

  const apply = db.transaction((id: number, list: RowInput[]) => {
    remove.run(id)
    for (const row of list) insert.run({ paperId: id, ...row })
  })

  apply(paperId, rows)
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

type Status = 'OK' | 'DRY' | 'FAIL' | 'ERR'

interface RowResult {
  key: string
  total: number
  alignedCount: number
  interpolatedCount: number
  status: Status
  detail: string
}

function printTable(rows: RowResult[]): void {
  const widths = [16, 6, 6, 6, 6]
  const header = ['卷', '句数', '对齐', '插值', '状态'].map((title, i) => pad(title, widths[i]))
  console.log(header.join(''))
  console.log('-'.repeat(84))
  for (const row of rows) {
    const cells = [
      pad(row.key, widths[0]),
      pad(String(row.total), widths[1]),
      pad(String(row.alignedCount), widths[2]),
      pad(String(row.interpolatedCount), widths[3]),
      pad(row.status, widths[4])
    ]
    console.log(cells.join('') + (row.detail === '' ? '' : `  ${row.detail}`))
  }
}

interface DbSummary {
  total: number
  aligned: number
  interpolated: number
}

function readSummary(db: SqliteDb): DbSummary {
  return db
    .prepare(
      `SELECT COUNT(*) AS total,
              COALESCE(SUM(CASE WHEN aligned = 1 THEN 1 ELSE 0 END), 0) AS aligned,
              COALESCE(SUM(CASE WHEN aligned = 0 THEN 1 ELSE 0 END), 0) AS interpolated
         FROM transcripts`
    )
    .get() as DbSummary
}

// ---- 主流程 ----

function main(): void {
  const options = parseArgs(process.argv.slice(2))
  const sets = loadSets(options.only)

  console.log(`对齐产物：${sets.length} 套（${PROCESSED_DIR}）`)
  console.log(`目标数据库：${options.dbPath}`)
  console.log(`词命中门槛：${(options.minWordHit * 100).toFixed(0)}%`)
  console.log(
    options.dryRun
      ? '模式：dry-run（只校验，不写库，只读连库）'
      : '模式：真实回填（先删后插，幂等）'
  )
  console.log('')

  let db: SqliteDb | null = null
  const closeables: { close(): void }[] = []

  if (options.dryRun) {
    if (existsSync(options.dbPath)) {
      db = new Database(options.dbPath, { readonly: true, fileMustExist: true })
      closeables.push(db)
    } else {
      console.log('警告：数据库文件不存在，试卷与音频时长校验将被跳过\n')
    }
  } else {
    db = openDatabase(options.dbPath)
    runMigrations(db, MIGRATIONS_DIR)
    closeables.push(db)
  }

  try {
    const results: RowResult[] = []

    for (const set of sets) {
      const validation = validate(set, db, options.minWordHit)

      const checkLine = validation.checks
        .map((check) => `${check.ok ? '✓' : '✗'}${check.label}(${check.detail})`)
        .join('  ')
      console.log(`${set.key}  ${basename(set.file)}`)
      console.log(`  ${checkLine}`)

      const detailParts = [...validation.errors, ...validation.warnings]

      if (validation.errors.length > 0 || validation.paperId === null) {
        results.push({
          key: set.key,
          total: validation.rows.length,
          alignedCount: validation.alignedCount,
          interpolatedCount: validation.interpolatedCount,
          status: 'FAIL',
          detail: detailParts.join('；')
        })
        console.log(`  → 跳过（校验未通过）\n`)
        continue
      }

      if (options.dryRun) {
        results.push({
          key: set.key,
          total: validation.rows.length,
          alignedCount: validation.alignedCount,
          interpolatedCount: validation.interpolatedCount,
          status: 'DRY',
          detail: detailParts.join('；')
        })
        console.log(`  → 校验通过，dry-run 未写库\n`)
        continue
      }

      if (db === null) throw new Error('内部错误：数据库未初始化')

      try {
        writeRows(db, validation.paperId, validation.rows)
        results.push({
          key: set.key,
          total: validation.rows.length,
          alignedCount: validation.alignedCount,
          interpolatedCount: validation.interpolatedCount,
          status: 'OK',
          detail: detailParts.join('；')
        })
        console.log(`  → 已写入 ${validation.rows.length} 行（paper_id=${validation.paperId}）\n`)
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error)
        results.push({
          key: set.key,
          total: validation.rows.length,
          alignedCount: validation.alignedCount,
          interpolatedCount: validation.interpolatedCount,
          status: 'ERR',
          detail: `写库失败：${reason}`
        })
        console.log(`  → 写库失败：${reason}\n`)
      }
    }

    printTable(results)

    const count = (status: Status): number => results.filter((row) => row.status === status).length
    const sum = (pick: (row: RowResult) => number): number =>
      results
        .filter((row) => row.status === 'OK' || row.status === 'DRY')
        .reduce((total, row) => total + pick(row), 0)

    console.log('-'.repeat(84))
    console.log(
      `合计：写入 ${count('OK')} / 校验通过(dry) ${count('DRY')} / 校验失败 ${count('FAIL')} / ` +
        `写库异常 ${count('ERR')}；共 ${sum((r) => r.total)} 句` +
        `（aligned=1 ${sum((r) => r.alignedCount)}、aligned=0 ${sum((r) => r.interpolatedCount)}）`
    )

    if (db !== null && !options.dryRun) {
      const summary = readSummary(db)
      console.log(
        `库内实际：transcripts ${summary.total} 行（aligned=1 ${summary.aligned}、aligned=0 ${summary.interpolated}）`
      )
    }

    const failures = results.filter((row) => row.status === 'FAIL' || row.status === 'ERR')
    if (failures.length > 0) {
      console.log('')
      console.log(`失败明细（${failures.length} 套）：`)
      for (const row of failures) console.log(`  - ${row.key}：${row.detail}`)
    }

    process.exitCode = failures.length > 0 ? EXIT_FAIL : EXIT_OK
  } finally {
    for (const item of closeables) item.close()
  }
}

try {
  main()
} catch (error) {
  console.error(
    `回填失败：${error instanceof Error ? (error.stack ?? error.message) : String(error)}`
  )
  process.exit(EXIT_FAIL)
}
