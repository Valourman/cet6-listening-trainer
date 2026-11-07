/**
 * 从 ASR 转写里还原题干。
 *
 * CET6 听力的题干不印在试卷上，而是音频里念出来的。所以转写本身就是题干来源，
 * 不需要外部素材（也不该去抓别人的精讲视频——那是剽窃，且错配后很难发现）。
 *
 *   seq 45 @ 158.1s | Questions one to four are based on the conversation...   ← 分组标题
 *   seq 46 @ 163.6s | Question one.                                            ← 题号标记
 *   seq 48 @ 165.1s | What did Kathy and Brenda finish doing last week?        ← 题干本体
 *   seq 49 @ 181.6s | Question Two.                                            ← 下一题
 *
 * ASR 输出不规整，实际遇到四种形态，都必须认：
 *   1. `Question twelve.`            —— 标准形态
 *   2. `12. What happens to...`      —— 题号退化成裸序数（后面跟 13 秒答题停顿）
 *   3. `...about question three what has changed...`  —— 两题粘成一句
 *   4. `...question for what is...`  —— "Question four" 被听成 "question for"
 *
 * 顺带产出每题的音频区间：`audio_start_ms` 取题号标记的起点，`audio_end_ms` 取题干末句的终点。
 * 有了它，「跳到第 17 题」才能真正定位，而不是靠估算。
 *
 * 用法：
 *   npx tsx scripts/ingest/extract-stems.ts [--db <path>] [--dry-run] [--only <key>] [--force] [--samples N]
 *
 * 纯 Node 运行，不 import electron。
 */
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import Database from 'better-sqlite3'

const DEFAULT_DB = join(homedir(), 'AppData', 'Roaming', 'cet6-listening-trainer', 'cet6.db')
const ROOT = fileURLToPath(new URL('../../', import.meta.url))

interface Options {
  dbPath: string
  dryRun: boolean
  onlyKeys: string[]
  force: boolean
  samples: number
  /** 单套产出率低于此值就整卷放弃，防止把误匹配写进库 */
  minYield: number
  /** 从 asr.json 的 whisper segments 取原文，而不是从 transcripts 表（OCR 卷用） */
  fromAsr: boolean
}

interface TranscriptRow {
  seq: number
  start_ms: number
  end_ms: number
  text_en: string
}

interface QuestionRow {
  id: number
  q_no: number
  stem: string | null
}

interface Extracted {
  qNo: number
  stem: string
  startMs: number
  endMs: number
}

interface Segment {
  startMs: number
  endMs: number
  text: string
}

const UNITS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20
}

/** 「Question four」常被听成这些同音词，只用于清洗污染，不用于识别题号 */
const HOMOPHONES = '(?:for|fore|to|too|two|won|ate|tree|sick)'

const NUMBER_WORD =
  '(?:twenty[\\s-]?)?(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen)'

/** 题号可能是阿拉伯数字、英文单词、或「twenty one / twenty-one / twentyone」 */
function parseSpokenNumber(raw: string): number | null {
  const s = raw.toLowerCase().replace(/[-\s]+/g, ' ').trim()
  if (/^\d{1,2}$/.test(s)) return Number(s)
  if (UNITS[s] !== undefined) return UNITS[s]

  const split = /^twenty\s+(\w+)$/.exec(s)
  if (split) {
    const unit = UNITS[split[1]]
    if (unit !== undefined && unit <= 9) return 20 + unit
  }

  const glued = /^twenty(one|two|three|four|five|six|seven|eight|nine)$/.exec(s)
  if (glued) return 20 + UNITS[glued[1]]

  return null
}

/**
 * 题号标记。
 *
 * 用 `questions?` 匹配单复数：ASR 偶尔把「Question 17」听成「Questions 17. Why do...」。
 * 真正的分组标题（"Questions 1 to 4 are based on..."）由 RANGE_TAIL 挡掉，
 * 不能简单粗暴地「复数一律不算题号」。
 */
const QUESTION_MARKER = new RegExp(
  `^questions?\\s+(${NUMBER_WORD}|\\d{1,2})\\b\\s*[.,:;]?\\s*([\\s\\S]*)$`,
  'i'
)

/** 裸序数：「12. What happens to guinea pigs...」 */
const ORDINAL_MARKER = /^(\d{1,2})\s*[.、)]\s+(\S[\s\S]*)$/

/**
 * 分组标题的尾巴：「Questions 1 to 4 are based on...」。
 *
 * 数字可能是阿拉伯数字也可能是英文词（ASR 常输出 `to four` / `to eight`），
 * 只认 `to \d+` 会漏，漏了就会把 "to four are based on..." 当成第 1 题的题干。
 * 曾因此污染 21 道题，且聚合质量指标没抓到，是看界面截图才发现的。
 */
const RANGE_TAIL = new RegExp(
  `^(?:to|through|until|-|–)\\s*(?:\\d{1,2}|${NUMBER_WORD})\\b`,
  'i'
)

/** 内容兜底：不管题号怎么被听错，分组标题的这些字样都不该出现在题干里 */
const GROUP_HEADER_TEXT =
  /\b(?:are based on|based on the|you have just heard|you've just heard|you will hear)\b/i

/** 板块口播与指令语：题干必须在此终止 */
const BOUNDARY =
  /^(?:[a-d][.)]\s*)?(?:questions?\b|conversation\s|passage\s|recording\s|section\s|directions\b|part\s|in this section|you will hear|you will see|the recordings will be played|after you hear|then mark|this is the end|that is the end)/i

/** 句中出现的边界语，需要把句子切开（"video. Recording 2. Every summer..."） */
const BOUNDARY_SPLIT =
  /\b(?:in this section|you will hear|you will see|the recordings will be played|after you hear|then mark|directions|(?:recording|passage|conversation|section)\s+\d+)\b/gi

/** 句中夹着的题号标记（含同音误识别） */
const MID_MARKER = new RegExp(
  `\\bquestions?\\s+(${NUMBER_WORD}|${HOMOPHONES}|\\d{1,2})\\b`,
  'gi'
)

/** 题干里若混进题号残留，从这里截断 */
const CONTAMINATION = new RegExp(
  `\\bquestions?\\s+(?:${NUMBER_WORD}|${HOMOPHONES}|\\d{1,2})\\b`,
  'i'
)

/** 单独一个数字词或 "number one"，是 ASR 的重复/噪声 */
const NUMBER_ONLY = new RegExp(
  `^(?:number\\s+)?(?:${NUMBER_WORD}|\\d{1,2})[.,]?$`,
  'i'
)

function clean(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

function matchMarker(text: string): { qNo: number; inline: string } | null {
  const question = QUESTION_MARKER.exec(text)
  if (question) {
    const qNo = parseSpokenNumber(question[1])
    if (qNo !== null && qNo >= 1 && qNo <= 30) return { qNo, inline: clean(question[2]) }
    return null
  }

  const ordinal = ORDINAL_MARKER.exec(text)
  if (ordinal) {
    const qNo = Number(ordinal[1])
    if (qNo >= 1 && qNo <= 30) return { qNo, inline: clean(ordinal[2]) }
  }

  return null
}

/** 把粘在一起的句子按「句中题号」和「边界语」切开，时间戳按字符比例插值 */
function splitSegments(rows: TranscriptRow[]): Segment[] {
  const out: Segment[] = []

  for (const row of rows) {
    const text = clean(row.text_en)
    if (!text) continue

    const cuts = new Set<number>()
    for (const match of text.matchAll(MID_MARKER)) {
      const index = match.index ?? 0
      if (index > 0) cuts.add(index)
    }
    for (const match of text.matchAll(BOUNDARY_SPLIT)) {
      const index = match.index ?? 0
      if (index > 0) cuts.add(index)
    }

    const bounds = [0, ...[...cuts].sort((a, b) => a - b), text.length]
    const at = (offset: number): number =>
      Math.round(row.start_ms + ((row.end_ms - row.start_ms) * offset) / text.length)

    for (let k = 0; k < bounds.length - 1; k++) {
      const piece = text.slice(bounds[k], bounds[k + 1]).trim()
      if (!piece) continue
      out.push({ startMs: at(bounds[k]), endMs: at(bounds[k + 1]), text: piece })
    }
  }

  return out
}

/** 清洗题干：截掉混进来的题号残留，去掉结尾孤零零的 question 单词 */
function cleanStem(raw: string): string {
  let text = clean(raw)

  const hit = CONTAMINATION.exec(text)
  if (hit && (hit.index ?? 0) > 0) text = text.slice(0, hit.index)

  text = text.replace(/\s*\bquestions?[.,]?\s*$/i, '')
  return clean(text)
}

/** 从一套卷的句流里切出每题题干 */
export function extractFromPaper(rows: TranscriptRow[]): Extracted[] {
  const segments = splitSegments(rows)
  const out: Extracted[] = []

  for (let i = 0; i < segments.length; i++) {
    const segment = segments[i]
    const marker = matchMarker(segment.text)
    if (!marker) continue
    if (RANGE_TAIL.test(marker.inline)) continue
    // 裸序数偶尔会把板块指令语当题干（"15. In this section, you will hear..."），挡掉
    if (BOUNDARY.test(marker.inline)) continue

    const parts: string[] = []
    let endMs = segment.endMs
    let done = false

    const push = (text: string): void => {
      parts.push(text)
      // 题干就是一句话，问完即止。没有这条规则，遇到对话体开头（"Hi there! I've come to..."）
      // 会把整段文章都吞进题干。
      if (/\?["'”’)\]]?\s*$/.test(text)) done = true
    }

    if (marker.inline && !NUMBER_ONLY.test(marker.inline)) push(marker.inline)

    // 往后收，直到问完、撞上下一题、分组标题或板块口播
    for (let j = i + 1; j < segments.length && !done; j++) {
      const next = segments[j]
      if (matchMarker(next.text) || BOUNDARY.test(next.text)) break
      if (NUMBER_ONLY.test(next.text)) continue
      push(next.text)
      endMs = next.endMs
      // 兜底：极少数题干没有问号，最多收三句
      if (parts.length >= 3) break
    }

    const stem = cleanStem(parts.join(' '))
    // 少于 3 个词、或仍是分组标题残片，宁可留空也不写脏数据
    if (stem.split(/\s+/).length < 3 || GROUP_HEADER_TEXT.test(stem)) continue

    out.push({ qNo: marker.qNo, stem, startMs: segment.startMs, endMs })
  }

  // 同一题号可能被重复念到，取第一次出现
  const seen = new Map<number, Extracted>()
  for (const item of out) if (!seen.has(item.qNo)) seen.set(item.qNo, item)
  return [...seen.values()].sort((a, b) => a.qNo - b.qNo)
}

function parseArgs(argv: string[]): Options {
  const options: Options = {
    dbPath: DEFAULT_DB,
    dryRun: false,
    onlyKeys: [],
    force: false,
    samples: 3,
    minYield: 0.3,
    fromAsr: false
  }

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--db') options.dbPath = argv[++i]
    else if (arg === '--dry-run') options.dryRun = true
    else if (arg === '--only') options.onlyKeys = (argv[++i] ?? '').split(',').filter(Boolean)
    else if (arg === '--force') options.force = true
    else if (arg === '--from-asr') options.fromAsr = true
    else if (arg === '--samples') options.samples = Number(argv[++i])
    else if (arg === '--min-yield') options.minYield = Number(argv[++i])
    else if (arg === '--help' || arg === '-h') {
      console.log(
        '用法：npx tsx scripts/ingest/extract-stems.ts [--db <path>] [--dry-run]\n' +
          '       [--only <key[,key...]>] [--force] [--samples N] [--min-yield 0.4] [--from-asr]\n\n' +
          '默认从 transcripts 表取原文。--from-asr 改从 assets/processed/<ym>/set<N>.asr.json\n' +
          '的 whisper segments 取，用于那几套原文是 OCR 印刷体、不含题干口播的卷。'
      )
      process.exit(0)
    } else {
      console.error(`未知参数：${arg}`)
      process.exit(2)
    }
  }

  return options
}

/** 把 whisper 自带的 segments 转成提取器要的 TranscriptRow 形态 */
function loadAsrSegments(
  year: number,
  month: number,
  setNo: number
): TranscriptRow[] {
  const key = `${year}-${String(month).padStart(2, '0')}`
  const file = join(ROOT, 'assets', 'processed', key, `set${setNo}.asr.json`)
  if (!existsSync(file)) return []

  const payload = JSON.parse(readFileSync(file, 'utf8')) as {
    segments?: { startMs: number; endMs: number; text: string }[]
  }
  const segments = payload.segments ?? []
  return segments
    .filter((s) => typeof s.text === 'string' && s.text.trim())
    .map((s, index) => ({
      seq: index + 1,
      start_ms: Math.round(s.startMs),
      end_ms: Math.round(s.endMs),
      text_en: s.text
    }))
}

function main(): void {
  const options = parseArgs(process.argv.slice(2))
  if (!existsSync(options.dbPath)) {
    console.error(`数据库不存在：${options.dbPath}`)
    process.exit(1)
  }

  const db = new Database(options.dbPath)
  db.pragma('foreign_keys = ON')

  const allPapers = db
    .prepare('SELECT id, year, month, set_no FROM papers ORDER BY year DESC, month DESC, set_no')
    .all() as {
    id: number
    year: number
    month: number
    set_no: number
  }[]

  const papers =
    options.onlyKeys.length > 0
      ? allPapers.filter((p) =>
          options.onlyKeys.includes(
            `${p.year}-${String(p.month).padStart(2, '0')}-set${p.set_no}`
          )
        )
      : allPapers

  if (papers.length === 0) {
    console.error(
      options.onlyKeys.length > 0
        ? `找不到试卷 ${options.onlyKeys.join(', ')}`
        : '库里没有试卷'
    )
    process.exit(1)
  }

  const transcriptStmt = db.prepare(
    'SELECT seq, start_ms, end_ms, text_en FROM transcripts WHERE paper_id = ? ORDER BY seq'
  )
  const questionStmt = db.prepare(
    'SELECT id, q_no, stem FROM questions WHERE paper_id = ? ORDER BY q_no'
  )
  const updateStmt = db.prepare(
    `UPDATE questions SET stem = ?, stem_source = 'asr', audio_start_ms = ?, audio_end_ms = ?
      WHERE id = ?`
  )

  let totalFilled = 0
  let totalMissing = 0
  let totalSkipped = 0
  const dirty: { key: string; qNo: number; stem: string }[] = []

  const write = db.transaction(() => {
    for (const paper of papers) {
      const key = `${paper.year}-${String(paper.month).padStart(2, '0')}-set${paper.set_no}`
      const rows = options.fromAsr
        ? loadAsrSegments(paper.year, paper.month, paper.set_no)
        : (transcriptStmt.all(paper.id) as TranscriptRow[])
      const questions = questionStmt.all(paper.id) as QuestionRow[]

      if (rows.length === 0) {
        console.log(`  ${key.padEnd(18)} ${options.fromAsr ? '无 ASR 缓存' : '无原文'}，跳过`)
        totalMissing += questions.length
        continue
      }

      // --force 时先清空该卷题干，否则上一轮没命中的脏数据会留下来
      if (options.force && !options.dryRun) {
        db.prepare(
          `UPDATE questions SET stem = NULL, stem_source = NULL,
                  audio_start_ms = NULL, audio_end_ms = NULL
            WHERE paper_id = ?`
        ).run(paper.id)
      }

      const extracted = extractFromPaper(rows)

      /**
       * 产出率门槛。
       *
       * 三套卷的原文来自 OCR（印在纸上的文章，本就不含题干口播），
       * 从里面抽题号只能撞出零星几条误匹配，比如
       *   ") We certainly do. I read your new book, and it's fabulous..."
       * 这种宁可留空——错的题干比没有更糟，而且用户很难发现是错的。
       */
      const yieldRate = questions.length > 0 ? extracted.length / questions.length : 0
      if (yieldRate < options.minYield) {
        console.log(
          `  ${key.padEnd(18)} 题 ${String(questions.length).padStart(2)} | 产出 ${extracted.length} 条（${(yieldRate * 100).toFixed(0)}%）低于门槛，整卷跳过`
        )
        totalMissing += questions.length
        continue
      }

      const byQNo = new Map(extracted.map((e) => [e.qNo, e]))
      const missing: number[] = []
      let filled = 0
      let skipped = 0

      for (const question of questions) {
        const hit = byQNo.get(question.q_no)
        if (!hit) {
          missing.push(question.q_no)
          continue
        }
        if (question.stem && !options.force) {
          skipped += 1
          continue
        }
        if (!options.dryRun) {
          updateStmt.run(hit.stem, hit.startMs, hit.endMs, question.id)
        }
        filled += 1
        // 只标真正的污染（题号残留、分组标题残片），不要因为题干里正常出现 "question" 就报警
        if (
          hit.stem.split(/\s+/).length < 4 ||
          CONTAMINATION.test(hit.stem) ||
          GROUP_HEADER_TEXT.test(hit.stem)
        ) {
          dirty.push({ key, qNo: question.q_no, stem: hit.stem })
        }
      }

      totalFilled += filled
      totalMissing += missing.length
      totalSkipped += skipped

      console.log(
        `  ${key.padEnd(18)} 题 ${String(questions.length).padStart(2)} | 填充 ${String(filled).padStart(2)} | ${missing.length === 0 ? '✓' : `缺 ${missing.join(',')}`}`
      )

      if (options.samples > 0) {
        for (const sample of extracted.slice(0, options.samples)) {
          console.log(
            `      Q${String(sample.qNo).padStart(2)} @ ${(sample.startMs / 1000).toFixed(1).padStart(7)}s  ${sample.stem.slice(0, 86)}`
          )
        }
      }
    }
  })

  console.log(options.dryRun ? '=== 预演（不写库） ===' : '=== 提取题干 ===')
  write()
  db.close()

  console.log('\n=== 汇总 ===')
  console.log(`试卷 ${papers.length} 套`)
  console.log(`填充题干 ${totalFilled} 题`)
  console.log(`未匹配   ${totalMissing} 题`)
  console.log(`已存在跳过 ${totalSkipped} 题`)

  if (dirty.length > 0) {
    console.log(`\n⚠ 可疑题干 ${dirty.length} 条（含题号残留或过短）：`)
    for (const item of dirty.slice(0, 12)) console.log(`  ${item.key} Q${item.qNo}: ${item.stem}`)
  }

  if (totalFilled === 0 && !options.dryRun) {
    console.error('\n没有填充任何题干，请检查原文是否包含题号口播')
    process.exit(1)
  }
}

main()
