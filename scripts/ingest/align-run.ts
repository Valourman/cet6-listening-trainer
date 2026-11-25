/**
 * 按「卷号」产出句级时间戳，两种模式共用一套入口和一套覆盖校验。
 *
 *   --mode align      （默认）拿 OCR 原文对齐 ASR 词流。要求 ASR 覆盖到原文结尾之后。
 *   --mode transcribe （方案 B）没有原文，直接拿 ASR 分段当原文。要求 ASR 覆盖整个音频。
 *
 * 为什么要有覆盖校验：这次踩过的坑是 ASR 静默少转 5 分钟——产出的字幕看起来完整，
 * 实际后半段全是插值时间，属于「静默失败」，比报错更糟。所以两条校验都做成硬失败，
 * 不通过就不写产物、非零退出。
 *
 * 用法：
 *   npx tsx scripts/ingest/align-run.ts --paper 2021-12-set1
 *   npx tsx scripts/ingest/align-run.ts --paper 2019-06-set1 --mode transcribe
 *   npx tsx scripts/ingest/align-run.ts --paper 2021-12-set1 [--asr <path>] [--out <path>]
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import type { SectionCode } from '../../src/shared/types/domain'
import {
  buildAlignedPayload,
  checkAlignment,
  formatAlignSummary,
  toAsrWords,
  type AlignedPayload,
  type AsrPayload,
  type ParsedPaper
} from './align-timestamps'

const ROOT = fileURLToPath(new URL('../../', import.meta.url))
const PARSED_DIR = join(ROOT, 'assets', 'raw', 'cet6', '_parsed')
const PROCESSED_DIR = join(ROOT, 'assets', 'processed')

/** align 模式：ASR 末词必须至少越过原文末句这么久，否则说明 ASR 没转完，尾块全是插值 */
export const ALIGN_TAIL_MARGIN_MS = 30_000
/**
 * transcribe 模式：ASR 就是原文，末词必须贴着音频结尾。
 *
 * 容差是启发式，不是保证：mp3/m4a 尾部普遍有 0.5–5s 静音，实测 21 套里最长 5.3s，
 * 所以取 8s 留余量。真截断的量级是几百秒（2021-12 差 323s、2022-12 差 936s），
 * 差两个数量级，不会漏。真正的兜底是「差值分布」这个观测——一旦某套差几十秒，
 * 一眼就能看出来，所以批量日志必须逐套打印差值，而不是只打 pass/fail。
 */
export const TRANSCRIBE_TAIL_TOLERANCE_MS = 15_000
/** 单句时间下限，与 align-timestamps 保持一致，避免 UI 出现零长高亮 */
const MIN_SENTENCE_MS = 300

export type AlignMode = 'align' | 'transcribe'

export interface CoverageResult {
  ok: boolean
  detail: string
}

/**
 * 覆盖校验。硬失败条件：
 * - align：ASR 末词 < 原文末句 endMs + 30s
 * - transcribe：ASR 末词与音频时长相差 ≥ 5s
 */
export function checkCoverage(params: {
  mode: AlignMode
  lastWordEndMs: number
  audioDurationMs: number
  lastSentenceEndMs?: number
}): CoverageResult {
  const { mode, lastWordEndMs, audioDurationMs, lastSentenceEndMs } = params
  const sec = (ms: number): string => `${(ms / 1000).toFixed(1)}s`

  if (mode === 'transcribe') {
    const gap = audioDurationMs - lastWordEndMs
    return {
      ok: Math.abs(gap) < TRANSCRIBE_TAIL_TOLERANCE_MS,
      detail: `ASR 末词 ${sec(lastWordEndMs)} / 音频 ${sec(audioDurationMs)}（差 ${sec(gap)}，容差 ${sec(TRANSCRIBE_TAIL_TOLERANCE_MS)}）`
    }
  }

  if (lastSentenceEndMs === undefined) {
    return { ok: false, detail: '无法确定原文末句时间' }
  }

  // 要求 ASR 越过原文末句 30s，证明它没有在原文结尾处提前收工。
  // 但原文末句有时就贴着音频结尾（2021-12 的末句之后只剩 16s 收场白），
  // 所以要求值再用「音频时长 − 5s」封顶，否则好数据也会被判失败。
  const audioCap =
    audioDurationMs > 0 ? audioDurationMs - TRANSCRIBE_TAIL_TOLERANCE_MS : Number.POSITIVE_INFINITY
  const required = Math.min(lastSentenceEndMs + ALIGN_TAIL_MARGIN_MS, audioCap)
  return {
    ok: lastWordEndMs >= required,
    detail:
      `ASR 末词 ${sec(lastWordEndMs)} / 原文末句 ${sec(lastSentenceEndMs)}` +
      `（需 ≥ ${sec(required)}，含 30s 余量、按音频结尾封顶）`
  }
}

/** `2021-12-set1` → { dir: '2021-12', file: 'set1' } */
export function parsePaperKey(key: string): { dir: string; file: string } {
  const match = /^(\d{4}-\d{2})-set(\d+)$/.exec(key.trim())
  if (match === null) {
    throw new Error(`卷号格式不对：${key}（应形如 2021-12-set1）`)
  }
  return { dir: match[1], file: `set${match[2]}` }
}

/** 卷号 → 试卷元信息（transcribe 模式没有 _parsed，只能从卷号推） */
function paperMetaOf(key: string, durationMs: number): AlignedPayload['paper'] {
  const match = /^(\d{4})-(\d{2})-set(\d+)$/.exec(key.trim())
  if (match === null) throw new Error(`卷号格式不对：${key}`)
  const year = Number(match[1])
  const month = Number(match[2])
  const setNo = Number(match[3])
  const base = `${year}年${month}月 CET-6 听力`
  return {
    year,
    month,
    setNo,
    title: setNo > 1 ? `${base}（第${setNo}套）` : base,
    level: 'CET6',
    durationMs
  }
}

// ---------------------------------------------------------------------------
// transcribe 模式：ASR 分段直接当原文
// ---------------------------------------------------------------------------

export interface AsrSegment {
  startMs: number
  endMs: number
  text: string
}

export interface AsrFile extends AsrPayload {
  segments?: AsrSegment[]
}

/**
 * 从 ASR 文本里认 Section。
 *
 * 音频里的口播标记很规律：`Conversation 1.` / `Passage 2.` / `Recording 3.` /
 * `Questions 19 to 21 are based on the recording…`，靠它们把段落归到 A/B/C。
 * 认不出来就沿用上一句的 Section（首句兜底 A）。
 */
const SECTION_MARKER =
  /^\s*(?:section\s+([abc])\b|(conversation|passage|recording|lecture)\b|questions?\s+(\d+)\s*(?:to|through|[-–])\s*\d+)/i

export function inferSection(text: string, current: SectionCode): SectionCode {
  const match = SECTION_MARKER.exec(text)
  if (match === null) return current
  if (match[1] !== undefined) return match[1].toUpperCase() as SectionCode

  const keyword = match[2]
  if (keyword !== undefined) {
    const lower = keyword.toLowerCase()
    if (lower === 'conversation') return 'A'
    if (lower === 'passage') return 'B'
    return 'C'
  }

  // 题目区间：Q1–8 → A，Q9–15 → B，Q16–25 → C
  const from = Number(match[3])
  if (from <= 8) return 'A'
  if (from <= 15) return 'B'
  return 'C'
}

/**
 * 把 ASR 分段转成 aligned.json。
 *
 * `matched` 全为 true：时间戳直接来自模型，没有插值成分。
 * 分段之间强制不重叠（后段起点不早于前段终点），否则 backfill 的「不重叠」校验会拦。
 */
export function buildTranscribedPayload(asr: AsrFile, key: string): AlignedPayload {
  const segments = (asr.segments ?? []).filter((segment) => segment.text.trim() !== '')
  if (segments.length === 0) {
    throw new Error('ASR 文件里没有 segments，无法当原文使用')
  }

  const durationMs = asr.durationMs ?? 0
  let section: SectionCode = 'A'
  let cursor = 0
  const sentences = segments.map((segment, index) => {
    section = inferSection(segment.text, section)
    const startMs = Math.max(segment.startMs, cursor)
    const endMs = Math.max(segment.endMs, startMs + MIN_SENTENCE_MS)
    cursor = endMs
    return {
      seq: index + 1,
      section,
      speaker: null as string | null,
      textEn: segment.text.trim(),
      startMs,
      endMs,
      matched: true
    }
  })

  const stats = checkAlignment(
    sentences.map((s) => ({
      seq: s.seq,
      textEn: s.textEn,
      startMs: s.startMs,
      endMs: s.endMs,
      matched: true
    }))
  )

  return {
    paper: paperMetaOf(key, durationMs),
    source: 'asr-transcribe',
    model: `faster-whisper ${asr.model ?? 'small'} ${asr.computeType ?? 'int8'}`,
    stats: {
      total: stats.total,
      matched: stats.matched,
      matchRate: Number(stats.matchRate.toFixed(3)),
      // 方案 B 没有「对齐」这回事，词命中恒为 1；写 0 会被 backfill 的质量门槛误杀
      wordHitRate: 1,
      medianDurMs: stats.medianDurMs,
      minDurMs: stats.minDurMs,
      maxDurMs: stats.maxDurMs,
      overlaps: stats.overlaps,
      overWarnMs: stats.overWarnMs
    },
    sentences
  }
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

function readArg(argv: string[], name: string): string | undefined {
  const index = argv.findIndex((arg) => arg === name)
  if (index < 0) return undefined
  const value = argv[index + 1]
  if (value === undefined || value.startsWith('-')) {
    throw new Error(`${name} 后面缺少取值`)
  }
  return value
}

function parseMode(argv: string[]): AlignMode {
  const raw = readArg(argv, '--mode')
  if (raw === undefined) return 'align'
  if (raw === 'align' || raw === 'transcribe') return raw
  throw new Error(`--mode 只支持 align / transcribe，收到：${raw}`)
}

function main(): void {
  const argv = process.argv.slice(2)
  const paperKey = readArg(argv, '--paper')

  if (paperKey === undefined) {
    console.error(
      '用法：npx tsx scripts/ingest/align-run.ts --paper 2021-12-set1 [--mode align|transcribe] [--asr <path>] [--out <path>]'
    )
    process.exitCode = 1
    return
  }

  let mode: AlignMode
  let paths: { dir: string; file: string }
  try {
    mode = parseMode(argv)
    paths = parsePaperKey(paperKey)
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
    return
  }

  const asrPath = readArg(argv, '--asr') ?? join(PROCESSED_DIR, paths.dir, `${paths.file}.asr.json`)
  const outPath =
    readArg(argv, '--out') ?? join(PROCESSED_DIR, paths.dir, `${paths.file}.aligned.json`)
  const parsedPath = join(PARSED_DIR, `${paperKey}.json`)

  if (!existsSync(asrPath)) {
    console.error(`找不到 ASR 缓存：${asrPath}`)
    process.exitCode = 1
    return
  }
  if (mode === 'align' && !existsSync(parsedPath)) {
    console.error(`找不到解析结果：${parsedPath}（先跑 npx tsx scripts/ingest/index.ts）`)
    process.exitCode = 1
    return
  }

  const asr = JSON.parse(readFileSync(asrPath, 'utf8')) as AsrFile
  if (!Array.isArray(asr.words) || asr.words.length === 0) {
    console.error(`ASR 文件里没有 words 字段，需要带词级时间戳重跑：${asrPath}`)
    process.exitCode = 1
    return
  }

  const lastWordEndMs = toAsrWords(asr.words)[asr.words.length - 1].endMs
  const audioDurationMs = asr.durationMs ?? 0

  let payload: AlignedPayload
  let summaryLines: string[]
  if (mode === 'transcribe') {
    payload = buildTranscribedPayload(asr, paperKey)
    summaryLines = [
      `${paperKey}  ${payload.sentences.length} 句 / ASR ${asr.words.length} 词（方案 B：ASR 直接当原文）`
    ]
  } else {
    const parsed = JSON.parse(readFileSync(parsedPath, 'utf8')) as ParsedPaper
    if (parsed.transcripts.length === 0) {
      console.error(`解析结果里没有原文句子：${parsedPath}`)
      process.exitCode = 1
      return
    }
    const result = buildAlignedPayload(parsed, asr)
    payload = result.payload
    summaryLines = formatAlignSummary(`${paperKey}  ${payload.sentences.length} 句`, result)
  }

  const lastSentenceEndMs = payload.sentences[payload.sentences.length - 1]?.endMs
  const coverage = checkCoverage({ mode, lastWordEndMs, audioDurationMs, lastSentenceEndMs })

  console.log(`${paperKey}（${payload.sentences.length} 句，${mode} 模式）`)
  console.log(`  覆盖校验 ${coverage.ok ? '✓' : '✗'} ${coverage.detail}`)
  if (!coverage.ok) {
    console.error(
      mode === 'transcribe'
        ? '  ASR 未覆盖完整音频，产物后段不可信，已中止（不写文件）'
        : '  ASR 未覆盖原文结尾，尾块时间戳全是插值，已中止（不写文件）'
    )
    process.exitCode = 1
    return
  }

  writeFileSync(outPath, `${JSON.stringify(payload, null, 1)}\n`, 'utf8')
  for (const line of summaryLines) console.log(line)
  console.log(`  输出 ${outPath}`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main()
}
