/**
 * 波形峰值生成，供 wavesurfer 预渲染（避免前端每次重新解码整段音频）。
 *
 * 做法：ffmpeg 解码成 8kHz 单声道 s16le raw PCM 走 stdout 管道，
 * 按桶取绝对最大值，归一化到 0–1 并保留 4 位小数。不引入任何 npm 依赖。
 *
 * 用法：
 *   npx tsx scripts/audio/peaks.ts                 # 处理 assets/processed 下全部 mp3
 *   npx tsx scripts/audio/peaks.ts <file> ...      # 处理指定文件
 *   npx tsx scripts/audio/peaks.ts --force         # 已存在也重算
 *
 * 输出：assets/processed/<YYYY-MM>/set<N>.peaks.json
 *   { "points": 800, "sampleRate": 8000, "durationMs": 1653000, "peaks": [0.0123, ...] }
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { extname, join, relative, resolve } from 'node:path'
import { isMainModule, peaksPath, PROJECT_ROOT, PROCESSED_ROOT } from './paths'

export const PEAK_POINTS = 800
export const PEAK_SAMPLE_RATE = 8000
const BYTES_PER_SAMPLE = 2 // s16le

export interface PeaksFile {
  points: number
  sampleRate: number
  durationMs: number
  /** 每桶绝对值最大值，归一化到 0–1 */
  peaks: number[]
  /** 每桶 RMS，归一化到 0–1。800 点跨 27 分钟时每桶约 2 秒，
   *  max 会大面积顶到 1（实测 27% 的桶 = 1.0），波形看起来像一块实心方块；
   *  rms 才反映能量包络，前端画波形建议用 rms，peaks 保留给需要包络峰值的场景 */
  rms: number[]
}

interface BucketStats {
  max: number[]
  rms: number[]
}

function bucketStats(pcm: Buffer, points: number): BucketStats {
  const totalSamples = Math.floor(pcm.length / BYTES_PER_SAMPLE)
  if (totalSamples === 0) return { max: [], rms: [] }

  const max: number[] = []
  const rms: number[] = []

  for (let i = 0; i < points; i++) {
    const start = Math.floor((i * totalSamples) / points)
    const end = Math.max(start + 1, Math.floor(((i + 1) * totalSamples) / points))
    let bucketMax = 0
    let sumSq = 0
    let n = 0
    for (let s = start; s < end && s < totalSamples; s++) {
      const raw = pcm.readInt16LE(s * BYTES_PER_SAMPLE)
      const v = Math.abs(raw)
      if (v > bucketMax) bucketMax = v
      sumSq += raw * raw
      n++
    }
    max.push(bucketMax)
    rms.push(n > 0 ? Math.sqrt(sumSq / n) : 0)
  }

  return { max, rms }
}

/** 按全曲峰值（max 用 99 分位，避免个别爆音把整体压扁）归一化到 0–1，保留 4 位小数 */
function normalizeSeries(values: number[], usePercentile: boolean): number[] {
  if (values.length === 0) return []
  let ref = 0
  if (usePercentile) {
    const sorted = [...values].sort((a, b) => a - b)
    ref = sorted[Math.floor(0.99 * (sorted.length - 1))] ?? 0
  } else {
    ref = values.reduce((a, b) => (b > a ? b : a), 0)
  }
  if (ref <= 0) return values.map(() => 0)
  return values.map((v) => Number(Math.min(1, v / ref).toFixed(4)))
}

/** 从 PCM 缓冲按桶取绝对最大值，归一化到 0–1，保留 4 位小数 */
export function computePeaks(pcm: Buffer, points = PEAK_POINTS): number[] {
  return normalizeSeries(bucketStats(pcm, points).max, false)
}

/** 从 PCM 缓冲按桶取 RMS，归一化到 0–1，保留 4 位小数 */
export function computeRms(pcm: Buffer, points = PEAK_POINTS): number[] {
  return normalizeSeries(bucketStats(pcm, points).rms, true)
}

/**
 * 一次性算出 peaks 与 rms 的完整载荷。
 *
 * 两者共用同一遍分桶：分开调 computePeaks / computeRms 会把 PCM 扫两遍，
 * 27 分钟音频多花几百毫秒。
 */
export function buildPeaksPayload(pcm: Buffer, points = PEAK_POINTS): PeaksFile {
  const stats = bucketStats(pcm, points)
  return {
    points,
    sampleRate: PEAK_SAMPLE_RATE,
    durationMs: Math.round((pcm.length / BYTES_PER_SAMPLE / PEAK_SAMPLE_RATE) * 1000),
    peaks: normalizeSeries(stats.max, false),
    rms: normalizeSeries(stats.rms, true)
  }
}

/** 解码音频为 raw PCM（单声道 s16le） */
export function decodePcm(filePath: string, sampleRate = PEAK_SAMPLE_RATE): Buffer {
  return execFileSync(
    'ffmpeg',
    [
      '-hide_banner',
      '-loglevel',
      'error',
      '-i',
      filePath,
      '-ac',
      '1',
      '-ar',
      String(sampleRate),
      '-f',
      's16le',
      '-'
    ],
    { maxBuffer: 512 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] }
  )
}

/** 为单个音频文件生成峰值文件 */
export function writePeaks(
  srcPath: string,
  force = false
): { out: string; skipped: boolean; file: PeaksFile } {
  const src = resolve(srcPath)
  if (!existsSync(src)) throw new Error(`源文件不存在：${src}`)

  const out = peaksPath(src)
  if (existsSync(out) && !force) {
    const cached = JSON.parse(readFileSync(out, 'utf8')) as PeaksFile
    return { out, skipped: true, file: cached }
  }

  const pcm = decodePcm(src)
  const file = buildPeaksPayload(pcm, PEAK_POINTS)
  writeFileSync(out, JSON.stringify(file) + '\n', 'utf8')
  return { out, skipped: false, file }
}

function listProcessedAudio(): string[] {
  if (!existsSync(PROCESSED_ROOT)) return []
  const out: string[] = []
  for (const entry of readdirSync(PROCESSED_ROOT, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const dir = join(PROCESSED_ROOT, entry.name)
    for (const f of readdirSync(dir)) {
      if (extname(f).toLowerCase() === '.mp3') out.push(join(dir, f))
    }
  }
  return out.sort()
}

function main(): void {
  const argv = process.argv.slice(2)
  const force = argv.includes('--force')
  const files = argv.filter((a) => !a.startsWith('--'))

  let targets: string[]
  if (files.length > 0) {
    targets = files.map((f) => resolve(f))
  } else {
    targets = listProcessedAudio()
    if (targets.length === 0) {
      console.log(`assets/processed 下没有 mp3。先跑：npx tsx scripts/audio/normalize.ts`)
      return
    }
  }

  let done = 0
  let skipped = 0
  let failed = 0

  for (const [idx, src] of targets.entries()) {
    const rel = relative(PROJECT_ROOT, src).replace(/\\/g, '/')
    process.stdout.write(`[${idx + 1}/${targets.length}] ${rel} … `)
    try {
      const r = writePeaks(src, force)
      if (r.skipped) {
        skipped++
        console.log(`跳过（已存在 ${r.file.points} 点）`)
      } else {
        done++
        const sizeKb = (statSync(r.out).size / 1024).toFixed(1)
        const voiced = r.file.rms.filter((p) => p > 0.05).length
        console.log(
          `→ ${relative(PROJECT_ROOT, r.out).replace(/\\/g, '/')}  ${r.file.peaks.length} 点  ${sizeKb}KB  有声桶 ${voiced}`
        )
      }
    } catch (err) {
      failed++
      const msg =
        err instanceof Error ? err.message.split('\n').slice(-2).join(' ').trim() : String(err)
      console.log(`失败：${msg}`)
    }
  }

  console.log(`\n完成：生成 ${done}，跳过 ${skipped}，失败 ${failed}`)
  if (failed > 0) process.exitCode = 1
}

if (isMainModule(import.meta.url)) main()
