/**
 * 句级时间戳对齐（docs/06 §3 方案 A）
 *
 * 输入：
 *   - transcriptSentences：已知原文的句子（文字准、无时间），来自 parse-transcript.ts
 *   - asrSegments：ASR 分段（时间准、文字可能有错），来自 faster-whisper
 * 输出：
 *   - AlignedSentence[]：把 ASR 的时间边界「搬运」到原文句子上
 *
 * 核心约束：
 *   1. 锚点用字符级 LCS 相似度（等价 difflib.SequenceMatcher.ratio），阈值默认 0.5，容忍错词
 *   2. 单调性：只在游标之后找锚点，且第 N 句 startMs ≥ 第 N-1 句 endMs，杜绝时间回退
 *   3. 找不到锚点的句子按前后已知句线性插值，matched = false
 *
 * 用法：
 *   npx tsx scripts/ingest/align-timestamps.ts <transcript.txt> <asr.json> [-o out.json]
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { basename, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseTranscript } from './parse-transcript'

export interface AsrSegment {
  startMs: number
  endMs: number
  text: string
}

export interface AlignedSentence {
  seq: number
  textEn: string
  startMs: number
  endMs: number
  matched: boolean
}

export interface AlignOptions {
  /** 相似度阈值，低于此值视为未匹配 */
  threshold?: number
  /** 在游标之后最多向后看多少个 ASR 段 */
  lookahead?: number
  /** 一个锚点最多合并多少个连续 ASR 段 */
  maxWindow?: number
  /** 单句最小时长（ms），用于兜底防止零长区间 */
  minSentenceMs?: number
  /** 音频总时长（ms），用于尾部插值封顶 */
  audioDurationMs?: number
}

const DEFAULT_THRESHOLD = 0.5
const DEFAULT_LOOKAHEAD = 60
const DEFAULT_MAX_WINDOW = 4
const DEFAULT_MIN_SENTENCE_MS = 300
/** 插值时的单句时长估算上限，避免把一句摊到几十秒的背景音乐上 */
const MAX_INTERPOLATED_MS = 8000

/** 归一化：小写 + 非字母数字转空格 + 折叠空白。OCR 常见的粘连词在这里被打散 */
export function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

function tokenSet(normalized: string): Set<string> {
  return new Set(normalized.split(' ').filter((w) => w !== ''))
}

/** 字符级 LCS 长度，两行滚动 DP，O(len(a)*len(b)) 时间 / O(min) 空间 */
export function lcsLength(a: string, b: string): number {
  if (a === '' || b === '') return 0
  const short = a.length <= b.length ? a : b
  const long = a.length <= b.length ? b : a
  const n = short.length
  let prev = new Uint16Array(n + 1)
  let curr = new Uint16Array(n + 1)
  for (let i = 1; i <= long.length; i++) {
    const ch = long.charCodeAt(i - 1)
    for (let j = 1; j <= n; j++) {
      curr[j] = short.charCodeAt(j - 1) === ch ? prev[j - 1] + 1 : prev[j] >= curr[j - 1] ? prev[j] : curr[j - 1]
    }
    const tmp = prev
    prev = curr
    curr = tmp
    curr.fill(0)
  }
  return prev[n]
}

/** difflib.SequenceMatcher.ratio 的等价式：2*M/(len(a)+len(b)) */
export function similarity(a: string, b: string): number {
  if (a === '' || b === '') return 0
  return (2 * lcsLength(a, b)) / (a.length + b.length)
}

interface Match {
  score: number
  /** 命中的 ASR 段区间 [from, to)，to 为开区间 */
  from: number
  to: number
}

/** 在 asr 的 [cursor, cursor+lookahead) 内为一句原文找最佳锚点 */
function findAnchor(
  sentence: string,
  sentenceTokens: Set<string>,
  asrNorm: string[],
  asrTokens: Set<string>[],
  cursor: number,
  lookahead: number,
  maxWindow: number
): Match | null {
  const limit = Math.min(asrNorm.length, cursor + lookahead)
  let best: Match | null = null

  for (let from = cursor; from < limit; from++) {
    for (let to = from + 1; to <= Math.min(limit, from + maxWindow); to++) {
      // 便宜的预筛：词重叠率太低直接跳过，省掉 LCS 的 DP
      let hit = 0
      for (let k = from; k < to; k++) {
        for (const token of asrTokens[k]) {
          if (sentenceTokens.has(token)) hit++
        }
      }
      if (hit / Math.max(1, sentenceTokens.size) < 0.25) continue

      const windowText = asrNorm.slice(from, to).join(' ')
      const score = similarity(sentence, windowText)
      if (best === null || score > best.score) best = { score, from, to }
    }
  }

  return best
}

/** 按文本长度权重把 [fromMs, toMs] 分给 count 句 */
function distribute(fromMs: number, toMs: number, weights: number[], minMs: number): { startMs: number; endMs: number }[] {
  const count = weights.length
  if (count === 0) return []
  const total = Math.max(0, toMs - fromMs)
  const weightSum = weights.reduce((a, b) => a + b, 0) || count
  const out: { startMs: number; endMs: number }[] = []
  let cursor = fromMs

  for (let i = 0; i < count; i++) {
    const remaining = count - i
    let duration: number
    if (i === count - 1) {
      duration = Math.max(minMs, toMs - cursor)
    } else {
      const share = total > 0 ? (total * weights[i]) / weightSum : total / count
      duration = Math.min(Math.max(share, minMs), MAX_INTERPOLATED_MS)
      // 给后面的句子留出 minMs，避免最后几句被压成零长
      const maxAllowed = toMs - cursor - (remaining - 1) * minMs
      if (maxAllowed > minMs) duration = Math.min(duration, maxAllowed)
      duration = Math.max(minMs, duration)
    }
    out.push({ startMs: Math.round(cursor), endMs: Math.round(cursor + duration) })
    cursor += duration
  }

  return out
}

export function alignTimestamps(
  transcriptSentences: string[],
  asrSegments: AsrSegment[],
  options: AlignOptions = {}
): AlignedSentence[] {
  const threshold = options.threshold ?? DEFAULT_THRESHOLD
  const lookahead = options.lookahead ?? DEFAULT_LOOKAHEAD
  const maxWindow = options.maxWindow ?? DEFAULT_MAX_WINDOW
  const minSentenceMs = options.minSentenceMs ?? DEFAULT_MIN_SENTENCE_MS

  const sentences = transcriptSentences.map((s) => s.trim()).filter((s) => s !== '')
  if (sentences.length === 0) return []

  const asr = asrSegments
    .filter((s) => s.text.trim() !== '' && s.endMs > s.startMs)
    .sort((a, b) => a.startMs - b.startMs)
  if (asr.length === 0) {
    return sentences.map((textEn, i) => ({ seq: i + 1, textEn, startMs: 0, endMs: 0, matched: false }))
  }

  const asrNorm = asr.map((s) => normalizeText(s.text))
  const asrTokens = asrNorm.map(tokenSet)

  // ---- 第一步：单调推进找锚点 ----
  const anchors: (AlignedSentence | null)[] = []
  let cursor = 0
  let prevEnd = 0

  sentences.forEach((textEn, i) => {
    const norm = normalizeText(textEn)
    const match = findAnchor(norm, tokenSet(norm), asrNorm, asrTokens, cursor, lookahead, maxWindow)

    if (match === null || match.score < threshold) {
      anchors.push(null)
      return
    }

    const startMs = Math.max(asr[match.from].startMs, prevEnd)
    const endMs = Math.max(asr[match.to - 1].endMs, startMs + minSentenceMs)
    anchors.push({ seq: i + 1, textEn, startMs, endMs, matched: true })
    prevEnd = endMs
    cursor = match.to
  })

  const matchedCount = anchors.filter((a) => a !== null).length
  if (matchedCount === 0) {
    // 一句都没锚上：按字数均分整段音频，全部标记未匹配
    const weights = sentences.map((s) => s.length)
    const total = options.audioDurationMs ?? sentences.length * 4000
    const spans = distribute(0, total, weights, minSentenceMs)
    return sentences.map((textEn, i) => ({ seq: i + 1, textEn, ...spans[i], matched: false }))
  }

  // ---- 第二步：未匹配句按前后锚点插值 ----
  const result: AlignedSentence[] = new Array(sentences.length)
  const matchedIdx: number[] = []
  anchors.forEach((a, i) => {
    if (a !== null) {
      result[i] = a
      matchedIdx.push(i)
    }
  })

  const weightsOf = (from: number, to: number): number[] => sentences.slice(from, to).map((s) => s.length)

  // 首部：从第一句锚点往前推，最多回退 count*4s，避免摊到开头的试音/说明上
  const firstIdx = matchedIdx[0]
  if (firstIdx > 0) {
    const anchorStart = result[firstIdx].startMs
    const fromMs = Math.max(0, anchorStart - firstIdx * 4000)
    const spans = distribute(fromMs, anchorStart, weightsOf(0, firstIdx), minSentenceMs)
    for (let i = 0; i < firstIdx; i++) {
      result[i] = { seq: i + 1, textEn: sentences[i], ...spans[i], matched: false }
    }
  }

  // 中间空洞：把两个锚点之间的空档按字数分给中间的句子
  for (let k = 0; k < matchedIdx.length - 1; k++) {
    const left = matchedIdx[k]
    const right = matchedIdx[k + 1]
    const gap = right - left - 1
    if (gap <= 0) continue
    const fromMs = result[left].endMs
    const toMs = result[right].startMs
    const spans = distribute(fromMs, Math.max(fromMs, toMs), weightsOf(left + 1, right), minSentenceMs)
    for (let i = 0; i < gap; i++) {
      result[left + 1 + i] = { seq: left + 2 + i, textEn: sentences[left + 1 + i], ...spans[i], matched: false }
    }
  }

  // 尾部：有音频总时长就按它封顶，否则按每句 4s 估算
  const lastIdx = matchedIdx[matchedIdx.length - 1]
  const tail = sentences.length - lastIdx - 1
  if (tail > 0) {
    const fromMs = result[lastIdx].endMs
    const estimate = options.audioDurationMs
      ? Math.max(fromMs + tail * 1000, Math.min(options.audioDurationMs, fromMs + tail * MAX_INTERPOLATED_MS))
      : fromMs + tail * 4000
    const spans = distribute(fromMs, estimate, weightsOf(lastIdx + 1, sentences.length), minSentenceMs)
    for (let i = 0; i < tail; i++) {
      result[lastIdx + 1 + i] = { seq: lastIdx + 2 + i, textEn: sentences[lastIdx + 1 + i], ...spans[i], matched: false }
    }
  }

  // ---- 第三步：全局单调性收口，消除插值/锚点之间的重叠 ----
  for (let i = 1; i < result.length; i++) {
    if (result[i].startMs < result[i - 1].endMs) {
      result[i].startMs = result[i - 1].endMs
      if (result[i].endMs < result[i].startMs + minSentenceMs) {
        result[i].endMs = result[i].startMs + minSentenceMs
      }
    }
  }
  for (let i = 0; i < result.length - 1; i++) {
    if (result[i].endMs > result[i + 1].startMs) {
      const trimmed = result[i + 1].startMs
      if (trimmed - result[i].startMs >= minSentenceMs) result[i].endMs = trimmed
    }
  }

  return result.map((r, i) => ({ ...r, seq: i + 1 }))
}

export interface AlignStats {
  total: number
  matched: number
  matchRate: number
  monotonic: boolean
  overlaps: number
  tooShort: number
  tooLong: number
  medianDurationMs: number
  coverage: number
}

/** 质量自检：docs/06 §8 第 6/7 条的落地版 */
export function checkAlignment(aligned: AlignedSentence[], audioDurationMs?: number): AlignStats {
  const durations = aligned.map((a) => a.endMs - a.startMs).sort((a, b) => a - b)
  const median = durations.length ? durations[Math.floor(durations.length / 2)] : 0
  let overlaps = 0
  let monotonic = true
  for (let i = 1; i < aligned.length; i++) {
    if (aligned[i].startMs < aligned[i - 1].endMs) {
      monotonic = false
      overlaps++
    }
  }
  const last = aligned[aligned.length - 1]
  return {
    total: aligned.length,
    matched: aligned.filter((a) => a.matched).length,
    matchRate: aligned.length ? aligned.filter((a) => a.matched).length / aligned.length : 0,
    monotonic,
    overlaps,
    tooShort: durations.filter((d) => d < 1500).length,
    tooLong: durations.filter((d) => d > 15000).length,
    medianDurationMs: median,
    coverage: last && audioDurationMs ? last.endMs / audioDurationMs : 0
  }
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

function main(): void {
  const argv = process.argv.slice(2)
  const positional = argv.filter((a) => !a.startsWith('-'))
  const outIdx = argv.findIndex((a) => a === '-o' || a === '--out')
  const outArg = outIdx >= 0 ? argv[outIdx + 1] : undefined

  if (positional.length < 2) {
    console.error('用法：npx tsx scripts/ingest/align-timestamps.ts <transcript.txt> <asr.json> [-o out.json]')
    process.exitCode = 1
    return
  }

  const transcriptPath = resolve(positional[0])
  const asrPath = resolve(positional[1])
  const asrPayload = JSON.parse(readFileSync(asrPath, 'utf8')) as
    | { segments: AsrSegment[]; durationMs?: number }
    | AsrSegment[]

  const segments = Array.isArray(asrPayload) ? asrPayload : asrPayload.segments
  const audioDurationMs = Array.isArray(asrPayload) ? undefined : asrPayload.durationMs

  // 分句复用 parse-transcript.ts，避免两套分句规则
  const sentences = parseTranscript(readFileSync(transcriptPath, 'utf8')).map((l) => l.textEn)

  const aligned = alignTimestamps(sentences, segments, { audioDurationMs })
  const stats = checkAlignment(aligned, audioDurationMs)

  const outPath = outArg ?? asrPath.replace(/\.asr\.json$/, '.aligned.json')
  writeFileSync(outPath, JSON.stringify({ source: basename(transcriptPath), stats, sentences: aligned }, null, 2) + '\n', 'utf8')

  console.log(`原文 ${stats.total} 句，ASR ${segments.length} 段`)
  console.log(
    `锚定 ${stats.matched} 句（${(stats.matchRate * 100).toFixed(1)}%），单调 ${stats.monotonic ? '✅' : '❌'}，重叠 ${stats.overlaps} 处`
  )
  console.log(
    `句长中位数 ${(stats.medianDurationMs / 1000).toFixed(1)}s，<1.5s ${stats.tooShort} 句，>15s ${stats.tooLong} 句，尾部覆盖 ${(stats.coverage * 100).toFixed(1)}%`
  )
  console.log(`\n输出 ${outPath}`)

  const preview = aligned.filter((a) => a.matched).slice(0, 8)
  console.log('\n前 8 句已锚定样例：')
  for (const a of preview) {
    console.log(
      `  #${String(a.seq).padStart(3)} ${(a.startMs / 1000).toFixed(2).padStart(7)}s → ${(a.endMs / 1000).toFixed(2).padStart(7)}s  ${a.textEn.slice(0, 70)}`
    )
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main()
}
