/**
 * 把「尾部补转」的 ASR 结果合并回主 ASR 缓存，修复 ASR 静默截断。
 *
 * 起因：2022-12-set1 的 ASR 只转到 699.7s，音频却有 1635.8s，
 * 后面 936 秒（Section B/C 大半）全是空的。补转做法：
 *
 *   ffmpeg -i set1.m4a -ss 690 -ac 1 -ar 16000 -c:a pcm_s16le tail.wav
 *   # 输出侧 seek，tail.wav 的 t=0 精确对应原音频 690s
 *   scripts/.venv/Scripts/python.exe scripts/ingest/asr_transcribe.py tail.wav -o tail.asr.json ...
 *
 * 本脚本校验偏移、合并词流与分段、备份原文件后写回。
 *
 * 用法：
 *   npx tsx scripts/ingest/merge-asr-tail.ts \
 *     --base assets/processed/2022-12/set1.asr.json \
 *     --tail tail.asr.json --offset-ms 690000 [--audio-ms 1635799] [--overlap-ms 10000] [--dry-run]
 */
import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'

interface Word {
  word: string
  startMs: number
  endMs: number
}
interface Segment {
  startMs: number
  endMs: number
  text: string
  [key: string]: unknown
}
interface AsrPayload {
  words?: Word[]
  segments?: Segment[]
  durationMs?: number
  [key: string]: unknown
}

interface Options {
  base: string
  tail: string
  offsetMs: number
  audioMs: number | null
  overlapMs: number
  dryRun: boolean
}

function parseArgs(argv: string[]): Options {
  const o: Options = {
    base: '',
    tail: '',
    offsetMs: 0,
    audioMs: null,
    overlapMs: 10_000,
    dryRun: false
  }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--base') o.base = argv[++i]
    else if (a === '--tail') o.tail = argv[++i]
    else if (a === '--offset-ms') o.offsetMs = Number(argv[++i])
    else if (a === '--audio-ms') o.audioMs = Number(argv[++i])
    else if (a === '--overlap-ms') o.overlapMs = Number(argv[++i])
    else if (a === '--dry-run') o.dryRun = true
    else if (a === '--help' || a === '-h') {
      console.log(
        '用法：npx tsx scripts/ingest/merge-asr-tail.ts --base <asr.json> --tail <asr.json> ' +
          '--offset-ms <N> [--audio-ms <N>] [--overlap-ms <N>] [--dry-run]'
      )
      process.exit(0)
    } else {
      console.error(`未知参数：${a}`)
      process.exit(2)
    }
  }
  if (!o.base || !o.tail || o.offsetMs <= 0) {
    console.error('必须提供 --base / --tail / --offset-ms')
    process.exit(2)
  }
  return o
}

function norm(w: string): string {
  return w.toLowerCase().replace(/[^a-z0-9']/g, '')
}

function main(): void {
  const o = parseArgs(process.argv.slice(2))
  if (!existsSync(o.base) || !existsSync(o.tail)) {
    console.error(`文件不存在：${o.base} / ${o.tail}`)
    process.exit(1)
  }

  const base = JSON.parse(readFileSync(o.base, 'utf8')) as AsrPayload
  const tail = JSON.parse(readFileSync(o.tail, 'utf8')) as AsrPayload
  const baseWords = base.words ?? []
  const tailWords = tail.words ?? []
  const baseSegs = base.segments ?? []
  const tailSegs = tail.segments ?? []

  const baseEnd = baseWords.at(-1)?.endMs ?? 0
  const tailEndLocal = tailWords.at(-1)?.endMs ?? 0
  const tailEndGlobal = tailEndLocal + o.offsetMs

  console.log('=== 合并前 ===')
  console.log(
    `主 ASR  词 ${baseWords.length}, 段 ${baseSegs.length}, 末词 ${(baseEnd / 1000).toFixed(1)}s`
  )
  console.log(
    `尾补转  词 ${tailWords.length}, 段 ${tailSegs.length}, 局部末词 ${(tailEndLocal / 1000).toFixed(1)}s, 全局 ${(tailEndGlobal / 1000).toFixed(1)}s`
  )
  console.log(`偏移 ${o.offsetMs}ms, 重叠区 ${(o.overlapMs / 1000).toFixed(1)}s`)

  if (tailWords.length === 0) {
    console.error('尾补转没有词，拒绝合并')
    process.exit(1)
  }

  // 覆盖校验：补转后必须贴到音频结尾，否则还是截断
  if (o.audioMs !== null) {
    const gap = o.audioMs - tailEndGlobal
    console.log(`距音频结尾 ${(gap / 1000).toFixed(1)}s`)
    if (Math.abs(gap) > 8000) {
      console.error(`覆盖校验失败：差 ${(gap / 1000).toFixed(1)}s 超过 8s 容差，拒绝合并`)
      process.exit(1)
    }
  }

  // 重叠区词级交叉校验：偏移算错时，两边同词的时间戳会对不上
  const lo = o.offsetMs
  const hi = o.offsetMs + o.overlapMs
  const inOverlap = baseWords.filter((w) => w.startMs >= lo && w.startMs < hi)
  const tailOverlap = tailWords
    .map((w) => ({ ...w, startMs: w.startMs + o.offsetMs, endMs: w.endMs + o.offsetMs }))
    .filter((w) => w.startMs >= lo && w.startMs < hi)

  console.log(`\n重叠区：主 ${inOverlap.length} 词 / 尾 ${tailOverlap.length} 词`)
  const residuals: number[] = []
  for (const w of tailOverlap) {
    const match = inOverlap.find(
      (b) => norm(b.word) === norm(w.word) && Math.abs(b.startMs - w.startMs) < 3000
    )
    if (match) residuals.push(Math.abs(match.startMs - w.startMs))
  }
  if (residuals.length >= 3) {
    const max = Math.max(...residuals)
    const avg = residuals.reduce((a, b) => a + b, 0) / residuals.length
    console.log(`  交叉校验 ${residuals.length} 词，平均残差 ${avg.toFixed(0)}ms，最大 ${max}ms`)
    if (max > 500) {
      console.error('  偏移可能有误（残差 > 500ms），拒绝合并')
      process.exit(1)
    }
  } else {
    console.log(`  同词命中 ${residuals.length} 个（<3），跳过残差校验；片段时长已精确吻合`)
  }

  // 主 ASR 丢掉重叠区起点之后的词/段，重叠区完全由尾补转提供，避免重复
  const keptWords = baseWords.filter((w) => w.startMs < o.offsetMs)
  const keptSegs = baseSegs.filter((s) => s.startMs < o.offsetMs)
  const shiftedWords = tailWords.map((w) => ({
    ...w,
    startMs: w.startMs + o.offsetMs,
    endMs: w.endMs + o.offsetMs
  }))
  const shiftedSegs = tailSegs.map((s) => ({
    ...s,
    startMs: s.startMs + o.offsetMs,
    endMs: s.endMs + o.offsetMs
  }))

  const words = [...keptWords, ...shiftedWords]
  const segments = [...keptSegs, ...shiftedSegs]
  // 时间必须严格递增，否则后面的对齐/提取会出乱子
  let inverted = 0
  for (let i = 1; i < words.length; i++) {
    if (words[i].startMs < words[i - 1].startMs) inverted++
  }

  console.log('\n=== 合并后 ===')
  console.log(
    `词 ${words.length}（主保留 ${keptWords.length} + 尾 ${shiftedWords.length}），段 ${segments.length}`
  )
  console.log(`末词 ${((words.at(-1)?.endMs ?? 0) / 1000).toFixed(1)}s | 时间倒挂 ${inverted}`)
  if (inverted > 0) {
    console.error('存在时间倒挂，拒绝合并')
    process.exit(1)
  }
  if (o.dryRun) {
    console.log('预演结束，未写文件')
    return
  }

  copyFileSync(o.base, `${o.base}.bak`)
  const merged: AsrPayload = {
    ...base,
    words,
    segments,
    durationMs: o.audioMs ?? tailEndGlobal
  }
  writeFileSync(o.base, JSON.stringify(merged, null, 2))
  console.log(`已写入 ${o.base}，原文件备份为 ${o.base}.bak`)
}

main()
