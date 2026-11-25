/**
 * 句级时间戳对齐（docs/06 §3 方案 A，词级实现）
 *
 * 为什么是词级而不是段级：ASR 的分段边界和原文的句子边界不是一回事。
 * 一个 ASR 段里经常装着两句原文，段级匹配时前一句会把整段时间吃掉，
 * 后一句就永远找不到锚点。实测段级只能锚定 12.5%，词级能到 97%。
 *
 * 算法：
 *   1. 原文按句拆词，拼成一条「原文词流」，记录每个词属于第几句
 *   2. 与 ASR 词流做单调 LCS（DP + 回溯，天然不允许时间回退）
 *   3. 匹配上的词继承 ASR 的 startMs / endMs；句内未匹配的词用相邻词插值
 *   4. 整句零命中 → 用前后句线性插值，matched = false
 *   5. 相邻句不重叠：后句 startMs 若早于前句 endMs，截断为前句 endMs
 *
 * 用法：
 *   npx tsx scripts/ingest/align-timestamps.ts <parsed.json> <asr.json> [-o out.json]
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { basename, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

export interface AsrWord {
  word: string
  startMs: number
  endMs: number
}

export interface AlignedSentence {
  seq: number
  textEn: string
  startMs: number
  endMs: number
  matched: boolean
}

export interface AlignOptions {
  /** 句内未匹配词的默认时长，用于首尾外推 */
  fallbackWordMs?: number
  /** 音频总时长（ms），用于尾部插值封顶 */
  audioDurationMs?: number
  /** 出参：词级命中率，比「句命中率」更能反映对齐质量 */
  metrics?: AlignMetrics
}

export interface AlignMetrics {
  totalWords: number
  matchedWords: number
  wordHitRate: number
}

const DEFAULT_WARN_MS = 15000
const DEFAULT_WORD_MS = 320
/** 单句时间下限，防止 UI 出现零长高亮 */
const MIN_SENTENCE_MS = 300
/** 插值句的时长上限，避免一句吃掉整段空档 */
const MAX_INTERPOLATED_MS = 8000

/** 归一化成可比较的词：小写、去标点、去空 */
export function normalizeWord(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9']/g, '')
    .replace(/^'+|'+$/g, '')
}

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9']+/g, ' ')
    .trim()
    .split(' ')
    .map(normalizeWord)
    .filter((w) => w !== '')
}

interface TimedWord {
  startMs: number
  endMs: number
}

/**
 * 句内补时间：已知若干 (词下标 → 时间)，中间的洞线性插值，首尾按平均词长外推。
 */
function fillSentenceTimes(
  count: number,
  known: Map<number, TimedWord>,
  fallbackWordMs: number
): TimedWord[] | null {
  if (known.size === 0) return null

  const keys = [...known.keys()].sort((a, b) => a - b)
  const first = keys[0]
  const last = keys[keys.length - 1]
  const out: (TimedWord | null)[] = new Array(count).fill(null)

  for (const k of keys) out[k] = { ...known.get(k)! }

  // 中间：在两个已匹配词之间按词序线性插值
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i]
    const b = keys[i + 1]
    if (b - a <= 1) continue
    const from = out[a]!.endMs
    const to = out[b]!.startMs
    const gap = b - a
    const step = (to - from) / gap
    for (let k = a + 1; k < b; k++) {
      const startMs = Math.round(from + step * (k - a))
      const endMs = Math.round(from + step * (k - a + 1))
      out[k] = { startMs, endMs: Math.max(endMs, startMs + 1) }
    }
  }

  // 句首未匹配：按平均词长往前外推，不越过 0
  const avg = fallbackWordMs
  for (let k = first - 1; k >= 0; k--) {
    const next = out[k + 1]!
    const startMs = Math.max(0, next.startMs - avg)
    out[k] = { startMs, endMs: Math.max(startMs + 1, next.startMs) }
  }

  // 句尾未匹配：往后外推
  for (let k = last + 1; k < count; k++) {
    const prev = out[k - 1]!
    out[k] = { startMs: prev.endMs, endMs: prev.endMs + avg }
  }

  return out as TimedWord[]
}

/** 前后句线性插值，给整句零命中的句子兜底 */
function interpolateMissing(
  result: AlignedSentence[],
  sentenceWordCounts: number[],
  audioDurationMs?: number
): void {
  const known: number[] = []
  result.forEach((s, i) => {
    if (s.matched) known.push(i)
  })
  if (known.length === 0) {
    // 一句都没锚上：按字数均分，全部标记未匹配
    const total = audioDurationMs ?? result.length * 4000
    const weightSum = sentenceWordCounts.reduce((a, b) => a + b, 0) || result.length
    let cursor = 0
    result.forEach((s, i) => {
      const dur = Math.max(400, Math.round((total * sentenceWordCounts[i]) / weightSum))
      s.startMs = cursor
      s.endMs = cursor + dur
      cursor += dur
    })
    return
  }

  const fillRun = (fromIdx: number, toIdx: number, startMs: number, endMs: number): void => {
    const count = toIdx - fromIdx
    if (count <= 0) return
    const weightSum = sentenceWordCounts.slice(fromIdx, toIdx).reduce((a, b) => a + b, 0) || count
    const span = Math.max(0, endMs - startMs)
    let cursor = startMs
    for (let i = fromIdx; i < toIdx; i++) {
      // 单句插值不超过 8s：原文残缺时锚点之间可能隔着一两分钟，
      // 硬摊会让一句占掉整段空档，UI 上就是一条两分钟的高亮
      const dur = Math.min(
        MAX_INTERPOLATED_MS,
        Math.max(400, Math.round((span * sentenceWordCounts[i]) / weightSum))
      )
      result[i].startMs = cursor
      result[i].endMs = cursor + dur
      cursor += dur
    }
  }

  // 首部：从第一句锚点往前推，最多回退 4s/句
  const firstIdx = known[0]
  if (firstIdx > 0) {
    fillRun(
      0,
      firstIdx,
      Math.max(0, result[firstIdx].startMs - firstIdx * 4000),
      result[firstIdx].startMs
    )
  }

  // 中间空洞
  for (let k = 0; k < known.length - 1; k++) {
    const left = known[k]
    const right = known[k + 1]
    if (right - left <= 1) continue
    fillRun(left + 1, right, result[left].endMs, result[right].startMs)
  }

  // 尾部：不拉到音频结尾（后面常是答题说明或静音），只按 8s/句 估
  const lastIdx = known[known.length - 1]
  const tail = result.length - lastIdx - 1
  if (tail > 0) {
    const fromMs = result[lastIdx].endMs
    fillRun(lastIdx + 1, result.length, fromMs, fromMs + tail * MAX_INTERPOLATED_MS)
  }
}

export function alignTimestamps(
  transcriptSentences: string[],
  asrWords: AsrWord[],
  options: AlignOptions = {}
): AlignedSentence[] {
  const fallbackWordMs = options.fallbackWordMs ?? DEFAULT_WORD_MS

  const sentences = transcriptSentences.map((s) => s.trim()).filter((s) => s !== '')
  if (sentences.length === 0) return []

  const asr = asrWords
    .map((w) => ({ word: normalizeWord(w.word), startMs: w.startMs, endMs: w.endMs }))
    .filter((w) => w.word !== '' && w.endMs > w.startMs)
    .sort((a, b) => a.startMs - b.startMs)

  if (asr.length === 0) {
    return sentences.map((textEn, i) => ({
      seq: i + 1,
      textEn,
      startMs: 0,
      endMs: 0,
      matched: false
    }))
  }

  // ---- 1. 原文词流（同时记录每个词在句内的下标，用于句内插值）----
  const sentenceWords: string[][] = sentences.map(tokenize)
  const flat: { w: string; si: number; localIdx: number }[] = []
  sentenceWords.forEach((words, si) => {
    words.forEach((w, localIdx) => flat.push({ w, si, localIdx }))
  })

  // ---- 2. 单调 LCS ----
  const n = flat.length
  const m = asr.length
  const width = m + 1
  const dp = new Uint16Array((n + 1) * width)

  for (let i = 1; i <= n; i++) {
    const tw = flat[i - 1].w
    const rowBase = i * width
    const prevBase = (i - 1) * width
    for (let j = 1; j <= m; j++) {
      if (tw === asr[j - 1].word) {
        dp[rowBase + j] = dp[prevBase + j - 1] + 1
      } else {
        const up = dp[prevBase + j]
        const left = dp[rowBase + j - 1]
        dp[rowBase + j] = up >= left ? up : left
      }
    }
  }

  // ---- 3. 回溯，得到「原文词 → ASR 词」的匹配 ----
  const matchedTimes: Map<number, TimedWord>[] = sentences.map(() => new Map())

  let i = n
  let j = m
  while (i > 0 && j > 0) {
    if (flat[i - 1].w === asr[j - 1].word) {
      const { si, localIdx } = flat[i - 1]
      const w = asr[j - 1]
      const cur = matchedTimes[si].get(localIdx)
      if (cur === undefined) {
        matchedTimes[si].set(localIdx, { startMs: w.startMs, endMs: w.endMs })
      } else {
        cur.startMs = Math.min(cur.startMs, w.startMs)
        cur.endMs = Math.max(cur.endMs, w.endMs)
      }
      i--
      j--
    } else if (dp[(i - 1) * width + j] >= dp[i * width + j - 1]) {
      i--
    } else {
      j--
    }
  }

  // ---- 4. 每句定时间范围 ----
  const matchedWordCount = matchedTimes.reduce((acc, m) => acc + m.size, 0)
  if (options.metrics) {
    options.metrics.totalWords = flat.length
    options.metrics.matchedWords = matchedWordCount
    options.metrics.wordHitRate = flat.length ? matchedWordCount / flat.length : 0
  }

  const result: AlignedSentence[] = sentences.map((textEn, si) => {
    const times = fillSentenceTimes(sentenceWords[si].length, matchedTimes[si], fallbackWordMs)
    if (times === null) return { seq: si + 1, textEn, startMs: 0, endMs: 0, matched: false }
    const startMs = times[0].startMs
    const endMs = times[times.length - 1].endMs
    return { seq: si + 1, textEn, startMs, endMs: Math.max(endMs, startMs + 1), matched: true }
  })

  // ---- 4.5 合理性闸门 ----
  // 只要句内有一个常见词（the / a / you）撞上，整句就会被标成 matched，
  // 但首尾匹配词可能隔着几分钟。按词数估一个合理时长，超出太多就判定为假锚点。
  const avgWordMs =
    asr.length > 1
      ? Math.max(120, Math.min(900, (asr[asr.length - 1].endMs - asr[0].startMs) / asr.length))
      : fallbackWordMs

  result.forEach((s, si) => {
    if (!s.matched) return
    const expected = Math.max(600, sentenceWords[si].length * avgWordMs)
    const dur = s.endMs - s.startMs
    const tooLong = dur > Math.max(DEFAULT_WARN_MS, expected * 2.5)
    const tooShort = dur < expected * 0.35
    if (tooLong) {
      s.endMs = s.startMs + Math.round(expected * 1.2)
      s.matched = false
    } else if (tooShort) {
      s.endMs = s.startMs + Math.round(expected * 0.8)
      s.matched = false
    }
  })

  // ---- 5. 零命中句插值 ----
  interpolateMissing(
    result,
    sentenceWords.map((w) => Math.max(1, w.length)),
    options.audioDurationMs
  )

  // ---- 6. 单调性收口：不允许回退、不允许重叠，句长给个下限 ----
  for (let k = 1; k < result.length; k++) {
    if (result[k].startMs < result[k - 1].endMs) {
      result[k].startMs = result[k - 1].endMs
    }
    // 被前句挤掉时留 300ms，否则 UI 上会出现零长高亮
    if (result[k].endMs - result[k].startMs < MIN_SENTENCE_MS) {
      result[k].endMs = result[k].startMs + MIN_SENTENCE_MS
    }
  }

  return result.map((r, k) => ({ ...r, seq: k + 1 }))
}

export interface AlignStats {
  total: number
  matched: number
  matchRate: number
  medianDurMs: number
  minDurMs: number
  maxDurMs: number
  overlaps: number
  overWarnMs: number
  /** 句长超过 15s 的句子序号，大概率锚点错位 */
  overWarnSeqs: number[]
}

export function checkAlignment(aligned: AlignedSentence[], warnMs = DEFAULT_WARN_MS): AlignStats {
  const durations = aligned.map((a) => a.endMs - a.startMs)
  const sorted = [...durations].sort((a, b) => a - b)
  const median = sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0
  let overlaps = 0
  for (let i = 1; i < aligned.length; i++) {
    if (aligned[i].startMs < aligned[i - 1].endMs) overlaps++
  }
  const overWarn = aligned.filter((a) => a.endMs - a.startMs > warnMs)
  const matched = aligned.filter((a) => a.matched).length
  return {
    total: aligned.length,
    matched,
    matchRate: aligned.length ? matched / aligned.length : 0,
    medianDurMs: median,
    minDurMs: sorted[0] ?? 0,
    maxDurMs: sorted[sorted.length - 1] ?? 0,
    overlaps,
    overWarnMs: overWarn.length,
    overWarnSeqs: overWarn.map((a) => a.seq)
  }
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

export interface ParsedPaper {
  paper: {
    year: number
    month: number
    setNo: number
    title?: string
    level?: string
    durationMs?: number | null
  }
  transcripts: { seq: number; section: string | null; speaker: string | null; textEn: string }[]
}

export interface AsrPayload {
  model?: string
  computeType?: string
  durationMs?: number
  /** 兼容两种写法：{startMs,endMs}（本项目）与 {start,end}（秒或毫秒） */
  words: (AsrWord | { word: string; start: number; end: number })[]
}

/** 把 ASR JSON 里的词统一成毫秒 */
export function toAsrWords(raw: AsrPayload['words']): AsrWord[] {
  return raw.map((w) => {
    if ('startMs' in w && typeof w.startMs === 'number') {
      return { word: w.word, startMs: w.startMs, endMs: w.endMs }
    }
    const legacy = w as { word: string; start: number; end: number }
    // 秒级时间戳（< 100000）自动乘 1000
    const scale = legacy.end < 100000 ? 1000 : 1
    return {
      word: legacy.word,
      startMs: Math.round(legacy.start * scale),
      endMs: Math.round(legacy.end * scale)
    }
  })
}

export interface AlignedPayload {
  paper: ParsedPaper['paper']
  source: string
  model: string
  stats: {
    total: number
    matched: number
    matchRate: number
    wordHitRate: number
    medianDurMs: number
    minDurMs: number
    maxDurMs: number
    overlaps: number
    overWarnMs: number
  }
  sentences: {
    seq: number
    section: string | null
    speaker: string | null
    textEn: string
    textZh?: string | null
    startMs: number
    endMs: number
    matched: boolean
  }[]
}

/**
 * 组装 `.aligned.json` 的完整内容。CLI 与 `align-run.ts` 共用，保证两边输出结构一致。
 */
export function buildAlignedPayload(
  parsed: ParsedPaper,
  asr: AsrPayload
): { payload: AlignedPayload; stats: AlignStats; metrics: AlignMetrics; asrWordCount: number } {
  const sentences = parsed.transcripts.map((t) => t.textEn)
  const asrWords = toAsrWords(asr.words)
  const metrics: AlignMetrics = { totalWords: 0, matchedWords: 0, wordHitRate: 0 }
  const aligned = alignTimestamps(sentences, asrWords, { audioDurationMs: asr.durationMs, metrics })
  const stats = checkAlignment(aligned)

  const payload: AlignedPayload = {
    paper: parsed.paper,
    source: 'forced-alignment',
    model: `faster-whisper ${asr.model ?? 'small'} ${asr.computeType ?? 'int8'}`,
    stats: {
      total: stats.total,
      matched: stats.matched,
      matchRate: Number(stats.matchRate.toFixed(3)),
      wordHitRate: Number(metrics.wordHitRate.toFixed(3)),
      medianDurMs: stats.medianDurMs,
      minDurMs: stats.minDurMs,
      maxDurMs: stats.maxDurMs,
      overlaps: stats.overlaps,
      overWarnMs: stats.overWarnMs
    },
    sentences: aligned.map((a, i) => ({
      seq: parsed.transcripts[i].seq,
      section: parsed.transcripts[i].section,
      speaker: parsed.transcripts[i].speaker,
      textEn: a.textEn,
      startMs: a.startMs,
      endMs: a.endMs,
      matched: a.matched
    }))
  }

  return { payload, stats, metrics, asrWordCount: asrWords.length }
}

/** 对齐结果的人类可读摘要，CLI 共用 */
export function formatAlignSummary(
  label: string,
  result: ReturnType<typeof buildAlignedPayload>
): string[] {
  const { stats, metrics, asrWordCount } = result
  const lines = [
    label,
    `  原文 ${stats.total} 句 / ASR ${asrWordCount} 词`,
    `  锚定 ${stats.matched} 句（${(stats.matchRate * 100).toFixed(1)}%），词命中 ${(metrics.wordHitRate * 100).toFixed(1)}%（${metrics.matchedWords}/${metrics.totalWords}），重叠 ${stats.overlaps} 处，超 15s ${stats.overWarnMs} 句`,
    `  句长 中位 ${(stats.medianDurMs / 1000).toFixed(1)}s / 最短 ${(stats.minDurMs / 1000).toFixed(1)}s / 最长 ${(stats.maxDurMs / 1000).toFixed(1)}s`
  ]
  if (stats.overWarnSeqs.length)
    lines.push(`  ⚠ 超长句：${stats.overWarnSeqs.slice(0, 12).join(', ')}`)
  return lines
}

function main(): void {
  const argv = process.argv.slice(2)
  const positional = argv.filter((a) => !a.startsWith('-'))
  const outIdx = argv.findIndex((a) => a === '-o' || a === '--out')
  const outArg = outIdx >= 0 ? argv[outIdx + 1] : undefined

  if (positional.length < 2) {
    console.error(
      '用法：npx tsx scripts/ingest/align-timestamps.ts <parsed.json> <asr.json> [-o out.json]'
    )
    process.exitCode = 1
    return
  }

  const parsedPath = resolve(positional[0])
  const asrPath = resolve(positional[1])
  const parsed = JSON.parse(readFileSync(parsedPath, 'utf8')) as ParsedPaper
  const asr = JSON.parse(readFileSync(asrPath, 'utf8')) as AsrPayload

  if (!Array.isArray(asr.words) || asr.words.length === 0) {
    console.error(`ASR 文件里没有 words 字段，需要带词级时间戳重跑：${asrPath}`)
    process.exitCode = 1
    return
  }

  const result = buildAlignedPayload(parsed, asr)
  const outPath = outArg ?? asrPath.replace(/\.asr\.json$/, '.aligned.json')
  writeFileSync(outPath, JSON.stringify(result.payload, null, 1) + '\n', 'utf8')

  const paper = `${parsed.paper.year}-${String(parsed.paper.month).padStart(2, '0')} set${parsed.paper.setNo}`
  for (const line of formatAlignSummary(`${paper}（${basename(parsedPath)}）`, result))
    console.log(line)
  console.log(`  输出 ${outPath}`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main()
}
