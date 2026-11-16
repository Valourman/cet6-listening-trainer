/**
 * 音频探测与校验（docs/06 §2.2）
 *
 * 用法：
 *   npx tsx scripts/audio/probe.ts                # 批量探测 assets/raw/cet6，写 _audio_inventory.json
 *   npx tsx scripts/audio/probe.ts <file> [file2] # 探测指定文件并打印
 */
import { execFileSync } from 'node:child_process'
import {
  existsSync,
  openSync,
  readSync,
  closeSync,
  readdirSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { extname, join, relative, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

export interface AudioProbe {
  path: string
  durationMs: number
  format: string
  sampleRate: number
  channels: number
  bitrate: number
  sizeBytes: number
  /** full = 整套卷；section = 分 Section 切片（文件名带 _SA/_SB/_SC） */
  role: 'full' | 'section'
  valid: boolean
  issues: string[]
}

/** 整套卷时长合法区间：15–45 分钟 */
export const MIN_DURATION_SEC = 900
export const MAX_DURATION_SEC = 2700
/** 分 Section 切片时长合法区间：2–25 分钟 */
export const SECTION_MIN_SEC = 120
export const SECTION_MAX_SEC = 1500
export const AUDIO_EXTS = ['.mp3', '.m4a', '.aac', '.wav', '.flac', '.ogg', '.opus', '.wma']

/** 文件名形如 set1_SA.mp3 → 分 Section 切片，不是残缺的整套卷 */
export function isSectionFile(filePath: string): boolean {
  return /_S[ABC]\.(mp3|m4a|aac|wav)$/i.test(filePath)
}

interface FfprobeStream {
  codec_type?: string
  codec_name?: string
  sample_rate?: string
  channels?: number
  bit_rate?: string
  duration?: string
}

interface FfprobeResult {
  format?: { format_name?: string; duration?: string; size?: string; bit_rate?: string }
  streams?: FfprobeStream[]
}

/** 读文件头若干字节，用于识别「下到的其实是 HTML 错误页」 */
function readHead(filePath: string, bytes = 512): string {
  const fd = openSync(filePath, 'r')
  try {
    const buf = Buffer.alloc(bytes)
    const n = readSync(fd, buf, 0, bytes, 0)
    return buf.subarray(0, n).toString('utf8')
  } finally {
    closeSync(fd)
  }
}

function looksLikeHtml(head: string): boolean {
  const s = head
    .replace(/^\uFEFF/, '')
    .trimStart()
    .toLowerCase()
  return s.startsWith('<!doctype') || s.startsWith('<html') || s.startsWith('<?xml')
}

function emptyProbe(filePath: string, issues: string[]): AudioProbe {
  return {
    path: filePath,
    durationMs: 0,
    format: '',
    sampleRate: 0,
    channels: 0,
    bitrate: 0,
    sizeBytes: 0,
    role: isSectionFile(filePath) ? 'section' : 'full',
    valid: false,
    issues
  }
}

/**
 * 探测单个音频文件。
 * valid = 能被 ffprobe 解析且时长在 900–2700s 之间（声道/采样率不符只记 issue，
 * 因为那属于「重新转码可修」，不是拒绝入库）。
 */
export function probeAudio(filePath: string): AudioProbe {
  const abs = resolve(filePath)

  if (!existsSync(abs)) {
    return emptyProbe(abs, [`文件不存在：${abs}`])
  }

  const sizeBytes = statSync(abs).size
  if (sizeBytes === 0) {
    return emptyProbe(abs, ['文件大小为 0'])
  }

  const head = readHead(abs)
  const htmlLike = looksLikeHtml(head)

  let info: FfprobeResult
  try {
    const out = execFileSync(
      'ffprobe',
      ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', abs],
      { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] }
    )
    info = JSON.parse(out) as FfprobeResult
  } catch (err) {
    const detail = err instanceof Error ? err.message.split('\n')[0] : String(err)
    const issues: string[] = []
    if (htmlLike) {
      issues.push('文件头是 HTML/XML，下到的是网页错误页而不是音频')
    }
    issues.push(`ffprobe 解析失败：${detail}`)
    return { ...emptyProbe(abs, issues), sizeBytes }
  }

  const streams = info.streams ?? []
  const audio = streams.find((s) => s.codec_type === 'audio')
  if (!audio) {
    const issues: string[] = []
    if (htmlLike) issues.push('文件头是 HTML/XML，下到的是网页错误页而不是音频')
    issues.push('ffprobe 未找到音频流')
    return { ...emptyProbe(abs, issues), sizeBytes }
  }

  const durationSec = Number(info.format?.duration ?? audio.duration ?? 0)
  const sampleRate = Number(audio.sample_rate ?? 0)
  const channels = Number(audio.channels ?? 0)
  const bitrate = Number(info.format?.bit_rate ?? audio.bit_rate ?? 0)
  const format = (info.format?.format_name ?? '').split(',')[0] ?? ''

  const role: 'full' | 'section' = isSectionFile(abs) ? 'section' : 'full'
  const issues: string[] = []
  let fatal = false

  if (htmlLike) {
    issues.push('文件头是 HTML/XML，但 ffprobe 仍解析出音频流，需人工确认')
    fatal = true
  }

  if (!Number.isFinite(durationSec) || durationSec <= 0) {
    issues.push('无法读取时长')
    fatal = true
  } else if (role === 'full') {
    if (durationSec < MIN_DURATION_SEC) {
      issues.push(`时长 ${durationSec.toFixed(1)}s 短于 ${MIN_DURATION_SEC}s，大概率是残缺文件`)
      fatal = true
    } else if (durationSec > MAX_DURATION_SEC) {
      issues.push(`时长 ${durationSec.toFixed(1)}s 超过 ${MAX_DURATION_SEC}s，可能是多套卷拼接`)
      fatal = true
    }
  } else if (durationSec < SECTION_MIN_SEC || durationSec > SECTION_MAX_SEC) {
    issues.push(
      `分 Section 切片时长 ${durationSec.toFixed(1)}s 超出 ${SECTION_MIN_SEC}–${SECTION_MAX_SEC}s`
    )
    fatal = true
  }

  if (channels !== 1) issues.push(`声道数 ${channels} ≠ 1，需转码为单声道`)
  if (sampleRate !== 44100) issues.push(`采样率 ${sampleRate} ≠ 44100，需转码`)
  if (bitrate > 0 && bitrate < 32000)
    issues.push(`码率 ${Math.round(bitrate / 1000)}kbps 偏低，可能是低质量转码`)

  const durationMs = Math.round(durationSec * 1000)

  return {
    path: abs,
    durationMs,
    format,
    sampleRate,
    channels,
    bitrate,
    sizeBytes,
    role,
    valid: !fatal,
    issues
  }
}

/** 递归收集目录下所有音频文件 */
export function collectAudioFiles(root: string): string[] {
  const out: string[] = []
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) {
        if (entry.name.startsWith('.')) continue
        walk(full)
      } else if (AUDIO_EXTS.includes(extname(entry.name).toLowerCase())) {
        out.push(full)
      }
    }
  }
  walk(root)
  return out.sort()
}

/** 从路径推断 年月/set，如 .../2023-06/set1.m4a → { year: 2023, month: 6, set: 1 } */
export function parsePaperKey(
  filePath: string
): { year: number; month: number; set: number } | null {
  const m = /(\d{4})-(\d{2})[/\\](?:set)?(\d+)/i.exec(filePath.replace(/\\/g, '/'))
  if (!m) return null
  return { year: Number(m[1]), month: Number(m[2]), set: Number(m[3]) }
}

function fmtDuration(ms: number): string {
  const s = Math.round(ms / 1000)
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  return `${h > 0 ? `${h}h` : ''}${String(m).padStart(2, '0')}m${String(sec).padStart(2, '0')}s`
}

function isMain(): boolean {
  const entry = process.argv[1]
  if (!entry) return false
  try {
    return import.meta.url === pathToFileURL(resolve(entry)).href
  } catch {
    return false
  }
}

function main(): void {
  const args = process.argv.slice(2)
  const here = fileURLToPath(new URL('.', import.meta.url))
  const projectRoot = resolve(here, '../..')
  const worktreeParent = resolve(projectRoot, '../../..')
  const level =
    args.find((a) => a.startsWith('--level='))?.split('=')[1] ??
    (args.includes('cet4') ? 'cet4' : 'cet6')
  const fileArgs = args.filter((a) => !a.startsWith('--level') && a !== 'cet4' && a !== 'cet6')

  let rawRoot = join(projectRoot, 'assets/raw', level)
  if (!existsSync(rawRoot) && existsSync(join(worktreeParent, 'assets/raw', level))) {
    rawRoot = join(worktreeParent, 'assets/raw', level)
  }

  if (fileArgs.length > 0) {
    for (const f of fileArgs) {
      const p = probeAudio(f)
      console.log(`\n${p.path}`)
      console.log(
        `  ${p.valid ? '✅ 可入库' : '❌ 拒绝'}  ${fmtDuration(p.durationMs)}  ${p.format}  ${p.sampleRate}Hz  ${p.channels}ch  ${Math.round(p.bitrate / 1000)}kbps  ${(p.sizeBytes / 1048576).toFixed(1)}MB`
      )
      for (const i of p.issues) console.log(`  - ${i}`)
    }
    return
  }

  if (!existsSync(rawRoot)) {
    console.error(`素材目录不存在：${rawRoot}`)
    process.exitCode = 1
    return
  }

  const files = collectAudioFiles(rawRoot)
  console.log(`发现 ${files.length} 个音频文件，开始探测…\n`)

  const items = files.map((f) => {
    const p = probeAudio(f)
    const rel = relative(rawRoot, f).replace(/\\/g, '/')
    return {
      ...p,
      path: rel,
      absPath: f,
      paper: parsePaperKey(f),
      durationSec: Math.round(p.durationMs / 100) / 10
    }
  })

  const fullItems = items.filter((i) => i.role === 'full')
  const sectionItems = items.filter((i) => i.role === 'section')
  const valid = items.filter((i) => i.valid)
  const invalid = items.filter((i) => !i.valid)

  for (const i of items) {
    const mark = i.valid ? '✅' : '❌'
    const tag = i.role === 'section' ? ' [分Section]' : ''
    const issues = i.issues.length ? `  ⚠ ${i.issues.join('；')}` : ''
    console.log(
      `${mark} ${i.path.padEnd(28)} ${fmtDuration(i.durationMs).padEnd(7)} ${String(i.sampleRate).padStart(6)}Hz ${i.channels}ch ${String(Math.round(i.bitrate / 1000)).padStart(4)}kbps ${(i.sizeBytes / 1048576).toFixed(1).padStart(6)}MB${tag}${issues}`
    )
  }

  const outPath = join(rawRoot, '_audio_inventory.json')
  const payload = {
    scanned_at: new Date().toISOString(),
    root: rawRoot,
    total: items.length,
    full_count: fullItems.length,
    section_count: sectionItems.length,
    valid_count: valid.length,
    invalid_count: invalid.length,
    rule: {
      full_duration_sec: [MIN_DURATION_SEC, MAX_DURATION_SEC],
      section_duration_sec: [SECTION_MIN_SEC, SECTION_MAX_SEC],
      channels: 1,
      sample_rate: 44100
    },
    items
  }
  writeFileSync(outPath, JSON.stringify(payload, null, 2) + '\n', 'utf8')

  console.log(
    `\n汇总：${items.length} 个文件（整套卷 ${fullItems.length} + 分Section ${sectionItems.length}），valid ${valid.length}，invalid ${invalid.length}`
  )
  if (invalid.length) {
    console.log('有问题的文件：')
    for (const i of invalid) console.log(`  - ${i.path}: ${i.issues.join('；')}`)
  }
  console.log(`\n清单已写入 ${outPath}`)
}

if (isMain()) main()
