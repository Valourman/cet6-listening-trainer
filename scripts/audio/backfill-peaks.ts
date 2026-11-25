/**
 * 回填 `audio_assets.peaks`：把波形峰值预生成进库，渲染进程不再自己解码整段音频。
 *
 * 背景：wavesurfer 没有峰值缓存时必须解码整段音频才能画图，27.5 分钟的卷实测
 * 首帧 6.5–8 秒，直接顶穿「30 分钟音频加载到可播放 < 1.5s」的验收标准。
 *
 * 用法：
 *   npx tsx scripts/audio/backfill-peaks.ts [--db <path>] [--points 800] [--level cet4|cet6] [--force] [--dry-run] [--only <year>-<month>-set<N>]
 *
 * 关键约定：
 * 1. 峰值**必须从 `audio_assets.file_path` 指向的原始音频生成**，不能用
 *    `assets/processed/` 下的归一化版本——loudnorm 改过振幅，画出来对不上播放的声音。
 * 2. `file_path` 只存级别内相对路径，拼绝对路径必须带 `--level`（默认 cet6），
 *    否则 cet4/cet6 同月同套会指向同一个文件。
 * 3. 存完整对象 `{ points, sampleRate, durationMs, peaks, rms }`，不是裸数组：
 *    渲染进程画波形用的是 `rms`（`peaks` 大面积顶到 1.0，像一块实心方块）。
 * 4. 幂等：默认跳过 `peaks IS NOT NULL` 的记录，`--force` 才重算。
 * 5. 单条失败（文件缺失 / 解码报错）只记错误并跳过，不写空值，不中断整批。
 * 6. 纯 Node 运行，不得 import electron。
 */
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { openDatabase } from '../../src/main/db/client'
import { buildPeaksPayload, decodePcm, PEAK_POINTS } from './peaks'
import { DEFAULT_LEVEL, rawRoot, toAudioLevel } from './paths'

type SqliteDb = ReturnType<typeof openDatabase>

/** 解码时长与库里 duration_ms 的允许偏差，超出说明峰值和这条记录可能不是同一个文件 */
const DURATION_TOLERANCE_MS = 2000

interface Options {
  dbPath: string
  points: number
  level: string
  force: boolean
  dryRun: boolean
  only: string | null
}

interface AudioTarget {
  id: number
  key: string
  filePath: string
  absolutePath: string
  dbDurationMs: number
  hasPeaks: boolean
}

interface RowResult {
  key: string
  status: 'written' | 'skipped' | 'failed'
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
    points: PEAK_POINTS,
    level: DEFAULT_LEVEL,
    force: false,
    dryRun: false,
    only: null
  }

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--db') {
      const value = argv[i + 1]
      if (value === undefined || value.startsWith('--')) throw new Error('--db 缺少路径参数')
      options.dbPath = value
      i += 1
    } else if (arg === '--points') {
      const value = argv[i + 1]
      if (value === undefined || value.startsWith('--')) throw new Error('--points 缺少数值')
      const parsed = Number(value)
      if (!Number.isInteger(parsed) || parsed < 1) {
        throw new Error(`--points 需为正整数，收到：${value}`)
      }
      options.points = parsed
      i += 1
    } else if (arg === '--only') {
      const value = argv[i + 1]
      if (value === undefined || value.startsWith('--')) throw new Error('--only 缺少卷标识')
      options.only = value
      i += 1
    } else if (arg === '--level') {
      const value = argv[i + 1]
      if (value === undefined || value.startsWith('--')) {
        throw new Error('--level 缺少级别（cet4 / cet6）')
      }
      // 非法级别直接抛错，避免拼出 assets/raw/<乱码> 这种不存在的根后静默跑空
      options.level = toAudioLevel(value)
      i += 1
    } else if (arg === '--force') {
      options.force = true
    } else if (arg === '--dry-run') {
      options.dryRun = true
    } else if (arg === '--help' || arg === '-h') {
      console.log(
        '用法：npx tsx scripts/audio/backfill-peaks.ts [--db <path>] [--points 800] ' +
          '[--level cet4|cet6] [--force] [--dry-run] [--only <year>-<month>-set<N>]'
      )
      process.exit(0)
    } else {
      throw new Error(`未知参数：${arg}`)
    }
  }

  return options
}

interface AudioJoinRow {
  id: number
  file_path: string
  duration_ms: number
  peaks: string | null
  year: number
  month: number
  set_no: number
}

function loadTargets(db: SqliteDb, only: string | null, level: string): AudioTarget[] {
  const rows = db
    .prepare(
      `SELECT a.id, a.file_path, a.duration_ms, a.peaks, p.year, p.month, p.set_no
         FROM audio_assets a
         JOIN papers p ON p.id = a.paper_id
        ORDER BY p.year, p.month, p.set_no`
    )
    .all() as AudioJoinRow[]

  const root = rawRoot(level)
  const targets: AudioTarget[] = []
  for (const row of rows) {
    const key = `${row.year}-${String(row.month).padStart(2, '0')}-set${row.set_no}`
    if (only && key !== only) continue
    targets.push({
      id: row.id,
      key,
      filePath: row.file_path,
      absolutePath: join(root, row.file_path),
      dbDurationMs: row.duration_ms,
      hasPeaks: row.peaks !== null && row.peaks !== ''
    })
  }
  return targets
}

function mean(values: number[]): number {
  if (values.length === 0) return 0
  return values.reduce((a, b) => a + b, 0) / values.length
}

function main(): void {
  const startedAt = Date.now()
  const options = parseArgs(process.argv.slice(2))

  if (!existsSync(options.dbPath)) {
    throw new Error(`数据库不存在：${options.dbPath}`)
  }

  console.log(`目标数据库：${options.dbPath}`)
  console.log(`素材根目录：${rawRoot(options.level)}（级别 ${options.level}）`)
  console.log(`采样点数：${options.points}`)
  console.log(
    options.dryRun
      ? '模式：dry-run（只报告，不写库）'
      : `模式：真实回填（${options.force ? '强制重算' : '跳过已有 peaks'}）`
  )
  console.log('')

  const db: SqliteDb = options.dryRun
    ? new Database(options.dbPath, { readonly: true, fileMustExist: true })
    : openDatabase(options.dbPath)

  const updateStmt = options.dryRun
    ? null
    : db.prepare('UPDATE audio_assets SET peaks = ? WHERE id = ?')

  try {
    const targets = loadTargets(db, options.only, options.level)
    if (targets.length === 0) {
      console.log(
        options.only ? `没有匹配 --only ${options.only} 的音频记录` : 'audio_assets 表里没有记录'
      )
      return
    }

    const results: RowResult[] = []
    let totalBytes = 0
    let written = 0
    let skipped = 0
    let failed = 0

    for (const [idx, target] of targets.entries()) {
      const tag = `[${idx + 1}/${targets.length}] ${target.key}`
      process.stdout.write(`${tag} … `)

      if (target.hasPeaks && !options.force) {
        skipped += 1
        results.push({ key: target.key, status: 'skipped', detail: '已有 peaks' })
        console.log('跳过（已有 peaks）')
        continue
      }

      if (!existsSync(target.absolutePath)) {
        failed += 1
        const detail = `音频文件不存在：${target.absolutePath}`
        results.push({ key: target.key, status: 'failed', detail })
        console.log(`失败：${detail}`)
        continue
      }

      try {
        const pcm = decodePcm(target.absolutePath)
        if (pcm.length === 0) throw new Error('解码结果为空')

        const payload = buildPeaksPayload(pcm, options.points)
        const json = JSON.stringify(payload)
        const bytes = Buffer.byteLength(json, 'utf8')
        const driftMs = Math.abs(payload.durationMs - target.dbDurationMs)
        const warn = driftMs > DURATION_TOLERANCE_MS ? `  ⚠ 时长偏差 ${driftMs}ms` : ''

        if (options.dryRun) {
          written += 1
          results.push({
            key: target.key,
            status: 'written',
            detail: `将写入 ${(bytes / 1024).toFixed(1)}KB（${payload.points} 点）${warn}`
          })
          console.log(
            `将写入 ${payload.points} 点  ${(bytes / 1024).toFixed(1)}KB  ` +
              `rms 均值 ${mean(payload.rms).toFixed(3)}${warn}`
          )
          continue
        }

        updateStmt?.run(json, target.id)
        written += 1
        totalBytes += bytes
        results.push({
          key: target.key,
          status: 'written',
          detail: `${(bytes / 1024).toFixed(1)}KB  rms 均值 ${mean(payload.rms).toFixed(3)}${warn}`
        })
        console.log(
          `→ ${payload.points} 点  ${(bytes / 1024).toFixed(1)}KB  ` +
            `peaks 均值 ${mean(payload.peaks).toFixed(3)}  rms 均值 ${mean(payload.rms).toFixed(3)}${warn}`
        )
      } catch (err) {
        failed += 1
        const msg =
          err instanceof Error ? err.message.split('\n').slice(-2).join(' ').trim() : String(err)
        results.push({ key: target.key, status: 'failed', detail: msg })
        console.log(`失败：${msg}`)
      }
    }

    const elapsed = ((Date.now() - startedAt) / 1000).toFixed(1)
    console.log('')
    if (failed > 0) {
      console.log('失败明细：')
      for (const r of results) {
        if (r.status === 'failed') console.log(`  ✗ ${r.key}  ${r.detail}`)
      }
      console.log('')
    }
    const avgKb = written > 0 ? (totalBytes / written / 1024).toFixed(1) : '—'
    console.log(
      `完成：${options.dryRun ? '待写入' : '写入'} ${written}，跳过 ${skipped}，失败 ${failed}` +
        `${options.dryRun ? '' : `，单条均 ${avgKb}KB`}，耗时 ${elapsed}s`
    )
    if (failed > 0) process.exitCode = 1
  } finally {
    db.close()
  }
}

main()
