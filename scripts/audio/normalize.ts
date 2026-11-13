/**
 * 音频归一化（docs/06 §2.1）：44.1kHz / 单声道 / mp3 64kbps + loudnorm。
 *
 * 码率说明：原始素材是 24kbps 的 AAC，转 128kbps 属于纯膨胀（体积 5.5 倍、音质零提升）。
 * 64kbps 单声道对语音足够，29 套合计约 360MB 而不是 725MB。
 *
 * 用法：
 *   npx tsx scripts/audio/normalize.ts                 # 处理 assets/raw/cet6 下全部整套卷
 *   npx tsx scripts/audio/normalize.ts <file> ...      # 处理指定文件
 *   npx tsx scripts/audio/normalize.ts --all --force   # 已存在也重转
 *   npx tsx scripts/audio/normalize.ts --all --include-sections
 *
 * 绝不覆盖原始文件：输出目录与 raw 目录不同，且写前做同路径断言。
 */
import { execFileSync } from 'node:child_process'
import { existsSync, statSync } from 'node:fs'
import { relative, resolve } from 'node:path'
import { collectAudioFiles, isSectionFile, probeAudio } from './probe'
import { isMainModule, PROJECT_ROOT, RAW_ROOT, processedAudioPath } from './paths'

export const LOUDNORM = 'loudnorm=I=-16:TP=-1.5:LRA=11'

export interface NormalizeResult {
  src: string
  out: string
  skipped: boolean
  durationMs: number
  sizeBytes: number
}

function samePath(a: string, b: string): boolean {
  return resolve(a).toLowerCase() === resolve(b).toLowerCase()
}

/** 转码单个文件；输出已存在且未指定 force 时跳过 */
export function normalizeAudio(srcPath: string, force = false): NormalizeResult {
  const src = resolve(srcPath)
  if (!existsSync(src)) throw new Error(`源文件不存在：${src}`)

  const out = processedAudioPath(src)

  if (samePath(src, out)) {
    throw new Error(`拒绝执行：输出路径与源文件相同，会覆盖原始素材：${src}`)
  }
  if (existsSync(out) && !force) {
    const st = statSync(out)
    return { src, out, skipped: true, durationMs: 0, sizeBytes: st.size }
  }

  execFileSync(
    'ffmpeg',
    [
      '-hide_banner',
      '-loglevel',
      'error',
      '-y',
      '-i',
      src,
      '-ac',
      '1',
      '-ar',
      '44100',
      '-c:a',
      'libmp3lame',
      '-b:a',
      '64k',
      '-af',
      LOUDNORM,
      out
    ],
    { stdio: ['ignore', 'ignore', 'pipe'], maxBuffer: 8 * 1024 * 1024 }
  )

  const probe = probeAudio(out)
  return { src, out, skipped: false, durationMs: probe.durationMs, sizeBytes: probe.sizeBytes }
}

function fmtMb(bytes: number): string {
  return `${(bytes / 1048576).toFixed(1)}MB`
}

function main(): void {
  const argv = process.argv.slice(2)
  const force = argv.includes('--force')
  const includeSections = argv.includes('--include-sections')
  const all = argv.includes('--all')
  const files = argv.filter((a) => !a.startsWith('--'))

  let targets: string[]
  if (files.length > 0) {
    targets = files.map((f) => resolve(f))
  } else {
    if (!existsSync(RAW_ROOT)) throw new Error(`素材目录不存在：${RAW_ROOT}`)
    targets = collectAudioFiles(RAW_ROOT).filter((f) => includeSections || !isSectionFile(f))
  }

  if (targets.length === 0) {
    console.log('没有待处理文件')
    return
  }
  if (!all && files.length === 0 && targets.length > 1) {
    console.log(`即将处理 ${targets.length} 个文件（整套卷），输出到 assets/processed/`)
  }

  let done = 0
  let skipped = 0
  let failed = 0

  for (const [idx, src] of targets.entries()) {
    const label = relative(RAW_ROOT, src).replace(/\\/g, '/')
    process.stdout.write(`[${idx + 1}/${targets.length}] ${label} … `)
    try {
      const r = normalizeAudio(src, force)
      if (r.skipped) {
        skipped++
        console.log(`跳过（已存在，${fmtMb(r.sizeBytes)}）`)
      } else {
        done++
        const outRel = relative(PROJECT_ROOT, r.out).replace(/\\/g, '/')
        console.log(`→ ${outRel}  ${(r.durationMs / 60000).toFixed(1)}min  ${fmtMb(r.sizeBytes)}`)
      }
    } catch (err) {
      failed++
      const msg =
        err instanceof Error ? err.message.split('\n').slice(-3).join(' ').trim() : String(err)
      console.log(`失败：${msg}`)
    }
  }

  console.log(`\n完成：转码 ${done}，跳过 ${skipped}，失败 ${failed}`)
  if (failed > 0) process.exitCode = 1
}

if (isMainModule(import.meta.url)) main()
