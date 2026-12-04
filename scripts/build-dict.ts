/**
 * 构建高质量精简离线词典 `resources/dict-core.json` 并同步更新降级词典 `resources/dict-cet6.json`。
 *
 * 数据源：
 * 1. `.tmp/syllabus/cet-syllabus.json`（2016 修订版四六级考纲权威等级与短语基准）
 * 2. 开源 MIT 词典 ECDICT (`ecdict.csv`)
 * 3. `resources/seed.db`（86 套听力真题语料）与 `resources/reading-bank.json`（79 套阅读真题语料）
 * 4. 可选本地 `cet6_sentence.jsonl`（补充音标）
 *
 * 用法：`npx tsx scripts/build-dict.ts`
 */
import {
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { fileURLToPath } from 'node:url'
import Database from 'better-sqlite3'

type VocabLevel = 'basic' | 'cet4' | 'cet6' | 'advanced' | 'phrase'
type DictEntryTuple = [phonetic: string, translation: string, level: VocabLevel]

interface CoreDictPayload {
  v: 2
  entries: Record<string, DictEntryTuple>
  lemmas: Record<string, string>
}

interface SyllabusWordItem {
  word: string
  phonetic?: string
  pos?: string
  definition?: string
  exampleEn?: string
  exampleZh?: string
  isBasicCore?: boolean
  isStarred?: boolean
}

interface SyllabusPhraseItem {
  phrase: string
  definition: string
  level: 'cet4' | 'cet6' | 'all'
}

interface CetSyllabusPayload {
  generatedAt: string
  sources: Record<string, number>
  basicWords: string[]
  cet4: Record<string, SyllabusWordItem>
  cet6: Record<string, SyllabusWordItem>
  phrases: Record<string, SyllabusPhraseItem>
}

interface ReadingBankPayload {
  papers?: Array<{
    passages?: Array<{
      paragraphs?: Array<{ textEn?: string }>
      wordBank?: Array<{ word?: string }>
      questions?: Array<{
        stem?: string
        options?: Array<{ content?: string }>
      }>
    }>
  }>
}

interface CorpusData {
  tokens: Set<string>
  ngrams: Set<string>
  listeningTokens: string[]
  readingTokens: string[]
}

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const TMP_DIR = join(ROOT, '.tmp')
const CSV_PATH = join(TMP_DIR, 'ecdict.csv')
const SYLLABUS_PATH = join(TMP_DIR, 'syllabus', 'cet-syllabus.json')
const SEED_DB_PATH = join(ROOT, 'resources', 'seed.db')
const READING_BANK_PATH = join(ROOT, 'resources', 'reading-bank.json')
const CET6_SENTENCE_JSONL =
  'D:\\MCLDownload\\cet6_writing_translation_guide\\cet6_vocabulary\\raw\\cet6_sentence.jsonl'
const OUT_DICT_PATH = join(ROOT, 'resources', 'dict-core.json')
const OUT_LEGACY_CET6_PATH = join(ROOT, 'resources', 'dict-cet6.json')

const MIRRORS = [
  'https://raw.githubusercontent.com/skywind3000/ECDICT/master/ecdict.csv',
  'https://gh-proxy.com/https://raw.githubusercontent.com/skywind3000/ECDICT/master/ecdict.csv'
]

const VALID_WORD_RE = /^[a-zA-Z][a-zA-Z' -]{0,50}[a-zA-Z]$/
const NOISE_LINE_RE =
  /^\[(网络|人名|地名|计|医|法|经|化|生|物|数|军|体|音|建|农|矿|电|机|航|铁|邮|商|财|宗|语|史|哲|心|动|植|林|牧|渔|天|气|地|海|测|环|印|纺|食|轻|工|教|艺|影|戏|新闻|俚|缩|古|方|港|台|英|美|澳|加|德|法|日|俄|拉|希|西|意|荷|葡|阿)\]/

/** 明确剔除的非固定短语语法碎片 / 垃圾 2-gram */
const JUNK_PHRASES = new Set([
  'he is', 'she is', 'it is', 'there is', 'there are', 'there was', 'there were',
  'this is', 'that is', 'what is', 'who is', 'here is', 'here are', 'they are',
  'we are', 'you are', 'i am', 'has been', 'have been', 'had been', 'will be',
  'would be', 'can be', 'could be', 'may be', 'might be', 'must be', 'should be',
  'is not', 'are not', 'was not', 'were not', 'do not', 'does not', 'did not',
  'will not', 'would not', 'can not', 'could not', 'have to', 'has to', 'had to',
  'going to', 'want to', 'need to', 'ought to',
  'all the', 'the same', 'the world', 'the other', 'the first', 'the last',
  'the most', 'the best', 'the way', 'the time', 'the man', 'the people',
  'the day', 'the year', 'the end', 'the only', 'the one', 'the two', 'the whole',
  'lot of', 'a lot', 'one of', 'some of', 'many of', 'most of', 'all of',
  'each of', 'part of', 'rest of', 'half of', 'none of', 'both of',
  'of the', 'in the', 'on the', 'at the', 'to the', 'for the', 'from the',
  'with the', 'by the', 'as the', 'and the', 'or the', 'but the', 'that the',
  'into the', 'over the', 'under the', 'about the', 'after the', 'before the',
  'between the', 'through the', 'during the', 'around the', 'against the',
  'among the', 'without the', 'within the',
  'of a', 'in a', 'on a', 'at a', 'to a', 'for a', 'with a', 'by a', 'as a',
  'from a', 'like a', 'is a', 'was a', 'be a', 'have a', 'has a', 'had a',
  'to be', 'to do', 'to have', 'to get', 'to make', 'to go', 'to see', 'to say',
  'to know', 'to take', 'to come', 'to think', 'to give', 'to work', 'to find',
  'to use', 'in this', 'in that', 'of this', 'of that', 'on this', 'on that',
  'at this', 'at that', 'for this', 'for that', 'to this', 'to that',
  'and so', 'or so', 'if you', 'when you', 'as you', 'that you', 'for you',
  'with you', 'to you', 'of you', 'if not', 'or not', 'but not', 'and not',
  'news report', 'answer sheet', 'line through', 'a single', 'say about',
  'this section', 'each question'
])

/** 2-gram 结尾绝不允许出现的功能词（针对非考纲短语） */
const JUNK_2GRAM_TAILS = new Set([
  'the', 'a', 'an', 'is', 'am', 'are', 'was', 'were', 'be', 'been', 'being',
  'has', 'have', 'had', 'will', 'would', 'can', 'could', 'may', 'might',
  'must', 'shall', 'should', 'do', 'does', 'did', 'i', 'he', 'she', 'we', 'they'
])

/** 2-gram 开头为纯代词/指示词/冠词时极易产生语法碎片 */
const JUNK_2GRAM_HEADS = new Set([
  'the', 'i', 'he', 'she', 'we', 'they', 'there', 'here', 'this', 'that', 'these', 'those'
])

const PREP_HEADS = new Set(['of', 'in', 'on', 'at', 'for', 'from', 'with', 'by', 'to', 'as'])
const PRONOUN_TAILS = new Set([
  'this', 'that', 'these', 'those', 'it', 'him', 'her', 'them', 'us', 'you', 'me',
  'what', 'which', 'who', 'whom'
])

function isJunkNonSyllabusPhrase(phrase: string, words: string[]): boolean {
  if (JUNK_PHRASES.has(phrase)) return true
  if (phrase.includes("'")) return true
  if (words.length === 2) {
    const [w1, w2] = words
    if (JUNK_2GRAM_TAILS.has(w2)) return true
    if (JUNK_2GRAM_HEADS.has(w1)) return true
    if (PREP_HEADS.has(w1) && PRONOUN_TAILS.has(w2)) return true
  }
  return false
}

async function downloadCsvIfNeeded(): Promise<void> {
  if (existsSync(CSV_PATH) && statSync(CSV_PATH).size > 1_000_000) {
    console.log('[build-dict] 复用本地缓存：', CSV_PATH)
    return
  }
  mkdirSync(TMP_DIR, { recursive: true })

  let lastErr: unknown = null
  for (const url of MIRRORS) {
    try {
      console.log('[build-dict] 正在下载 ECDICT：', url)
      const res = await fetch(url, { signal: AbortSignal.timeout(120_000) })
      if (!res.ok || !res.body) {
        throw new Error(`HTTP ${res.status} ${res.statusText}`)
      }
      const nodeStream = Readable.fromWeb(res.body as unknown as import('node:stream/web').ReadableStream)
      await pipeline(nodeStream, createWriteStream(CSV_PATH))
      console.log('[build-dict] 下载完成')
      return
    } catch (err) {
      lastErr = err
      console.warn('[build-dict] 源下载失败：', url, err instanceof Error ? err.message : String(err))
      if (existsSync(CSV_PATH)) rmSync(CSV_PATH, { force: true })
    }
  }
  throw new Error(`所有 ECDICT 下载源均失败：${lastErr instanceof Error ? lastErr.message : String(lastErr)}`)
}

function normalizeWordKey(raw: string): string {
  return raw.toLowerCase().replace(/’/g, "'").replace(/\s+/g, ' ').trim()
}

function loadSyllabus(): {
  basicSet: Set<string>
  cet4Map: Map<string, SyllabusWordItem>
  cet6Map: Map<string, SyllabusWordItem>
  phraseMap: Map<string, SyllabusPhraseItem>
} {
  if (!existsSync(SYLLABUS_PATH)) {
    throw new Error(`缺失考纲清单 ${SYLLABUS_PATH}，请先等待 @syllabus-fetcher 生成或运行 fetch-syllabus.ts`)
  }
  const raw = JSON.parse(readFileSync(SYLLABUS_PATH, 'utf8')) as CetSyllabusPayload

  const basicSet = new Set<string>()
  for (const w of raw.basicWords ?? []) {
    const k = normalizeWordKey(w)
    if (k) basicSet.add(k)
  }

  const cet4Map = new Map<string, SyllabusWordItem>()
  for (const [k, item] of Object.entries(raw.cet4 ?? {})) {
    const key = normalizeWordKey(k || item.word)
    if (key) cet4Map.set(key, item)
  }

  const cet6Map = new Map<string, SyllabusWordItem>()
  for (const [k, item] of Object.entries(raw.cet6 ?? {})) {
    const key = normalizeWordKey(k || item.word)
    if (key) cet6Map.set(key, item)
  }

  const phraseMap = new Map<string, SyllabusPhraseItem>()
  for (const [k, item] of Object.entries(raw.phrases ?? {})) {
    const key = normalizeWordKey(k || item.phrase)
    if (key && key.includes(' ') && item.definition?.trim()) {
      phraseMap.set(key, {
        phrase: key,
        definition: item.definition.trim(),
        level: item.level
      })
    }
  }

  return { basicSet, cet4Map, cet6Map, phraseMap }
}

function pushTextToCorpus(
  text: string | null | undefined,
  tokens: Set<string>,
  ngrams: Set<string>,
  tokenBucket: string[]
): void {
  if (!text) return
  const cleaned = text.replace(/\{\{\d+\}\}|__\(\d+\)__/g, ' | ')
  const segments = cleaned.split(/[.!?\n;|]+/)
  for (const seg of segments) {
    const words = seg.toLowerCase().match(/[a-z]+(?:['’-][a-z]+)*/g) ?? []
    for (let i = 0; i < words.length; i++) {
      const w = words[i].replace(/’/g, "'")
      tokens.add(w)
      tokenBucket.push(w)
      if (i + 1 < words.length) {
        const w2 = words[i + 1].replace(/’/g, "'")
        ngrams.add(`${w} ${w2}`)
        if (i + 2 < words.length) {
          const w3 = words[i + 2].replace(/’/g, "'")
          ngrams.add(`${w} ${w2} ${w3}`)
        }
      }
    }
  }
}

function collectFullCorpus(): CorpusData {
  const tokens = new Set<string>()
  const ngrams = new Set<string>()
  const listeningTokens: string[] = []
  const readingTokens: string[] = []

  if (existsSync(SEED_DB_PATH)) {
    const db = new Database(SEED_DB_PATH, { readonly: true })
    try {
      for (const row of db.prepare('SELECT content FROM options').all() as { content: string }[]) {
        pushTextToCorpus(row.content, tokens, ngrams, listeningTokens)
      }
      for (const row of db.prepare('SELECT stem FROM questions WHERE stem IS NOT NULL').all() as {
        stem: string
      }[]) {
        pushTextToCorpus(row.stem, tokens, ngrams, listeningTokens)
      }
      for (const row of db.prepare('SELECT text_en FROM transcripts').all() as { text_en: string }[]) {
        pushTextToCorpus(row.text_en, tokens, ngrams, listeningTokens)
      }
    } finally {
      db.close()
    }
  }

  if (existsSync(READING_BANK_PATH)) {
    const rb = JSON.parse(readFileSync(READING_BANK_PATH, 'utf8')) as ReadingBankPayload
    for (const paper of rb.papers ?? []) {
      for (const passage of paper.passages ?? []) {
        for (const para of passage.paragraphs ?? []) {
          pushTextToCorpus(para.textEn, tokens, ngrams, readingTokens)
        }
        for (const wb of passage.wordBank ?? []) {
          pushTextToCorpus(wb.word, tokens, ngrams, readingTokens)
        }
        for (const q of passage.questions ?? []) {
          pushTextToCorpus(q.stem, tokens, ngrams, readingTokens)
          for (const opt of q.options ?? []) {
            pushTextToCorpus(opt.content, tokens, ngrams, readingTokens)
          }
        }
      }
    }
  }

  return { tokens, ngrams, listeningTokens, readingTokens }
}

async function loadSupplementalPhonetics(): Promise<Map<string, string>> {
  const map = new Map<string, string>()
  if (!existsSync(CET6_SENTENCE_JSONL)) return map

  const rl = createInterface({
    input: createReadStream(CET6_SENTENCE_JSONL, { encoding: 'utf8' }),
    crlfDelay: Infinity
  })
  for await (const line of rl) {
    if (!line.trim()) continue
    try {
      const obj = JSON.parse(line) as { word?: string; us?: string; uk?: string }
      const key = obj.word ? normalizeWordKey(obj.word) : ''
      const ph = cleanPhonetic(obj.us || obj.uk || '')
      if (key && ph && !map.has(key)) {
        map.set(key, ph)
      }
    } catch {
      // ignore malformed line
    }
  }
  return map
}

function parseCsvLine(line: string): string[] {
  const fields: string[] = []
  let cur = ''
  let inQuotes = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < line.length && line[i + 1] === '"') {
          cur += '"'
          i += 1
        } else {
          inQuotes = false
        }
      } else {
        cur += ch
      }
    } else if (ch === '"') {
      inQuotes = true
    } else if (ch === ',') {
      fields.push(cur)
      cur = ''
    } else {
      cur += ch
    }
  }
  fields.push(cur)
  return fields
}

function cleanTranslation(raw: string): string {
  const lines = raw
    .split(/\\n|\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean)
  if (lines.length === 0) return ''

  const filtered = lines.filter((l) => !NOISE_LINE_RE.test(l))
  const chosen = (filtered.length > 0 ? filtered : lines).slice(0, 3)
  let joined = chosen.join('；').replace(/\s+/g, ' ').trim()
  if (joined.length > 110) {
    joined = joined.slice(0, 108).replace(/[；;，,、\s]+$/, '') + '…'
  }
  return joined
}

function cleanPhonetic(raw: string): string {
  const s = raw.trim().replace(/^\/+|\/+$/g, '').trim()
  return s ? `/${s}/` : ''
}

function formatSyllabusDefinition(item: SyllabusWordItem): string {
  const def = (item.definition ?? '').replace(/\s+/g, ' ').trim()
  if (!def) return ''
  const pos = (item.pos ?? '').trim()
  const merged = pos && !def.startsWith(pos) ? `${pos} ${def}` : def
  if (merged.length > 110) {
    return merged.slice(0, 108).replace(/[；;，,、\s]+$/, '') + '…'
  }
  return merged
}

function classifyLevel(
  word: string,
  tag: string,
  bnc: number,
  basicSet: Set<string>,
  cet4Map: Map<string, SyllabusWordItem>,
  cet6Map: Map<string, SyllabusWordItem>
): VocabLevel {
  if (word.includes(' ')) return 'phrase'

  const isInCet6 = cet6Map.has(word)
  const isInCet4 = cet4Map.has(word)
  const isBasicWord = basicSet.has(word)

  // 1. 六级专属与进阶词（属于 syllabus.cet6 且不在 syllabus.cet4 / basicWords），绝不被 ECDICT 降级
  if (isInCet6 && !isInCet4 && !isBasicWord) {
    return 'cet6'
  }

  // 2. 四级考纲核心词（属于 syllabus.cet4 且不在 basicWords）
  if (isInCet4 && !isBasicWord) {
    return 'cet4'
  }

  // 3. 基础词：属于 basicWords 或极基础中考/前 1500 高频基础词（且非六级专属词）
  const tags = new Set(tag.toLowerCase().split(/\s+/).filter(Boolean))
  if (isBasicWord || tags.has('zk') || (bnc > 0 && bnc <= 1500)) {
    return 'basic'
  }

  // 4. 其余托福/雅思/考研/GRE/学术词
  return 'advanced'
}

/** 规则屈折还原候选词列表（与 src/main/services/vocab/dict.service.ts 对齐，用于本地覆盖率验证） */
function getStemCandidates(word: string): string[] {
  const candidates: string[] = []
  if (word.endsWith('ies') && word.length > 4) candidates.push(word.slice(0, -3) + 'y')
  if (word.endsWith('es') && word.length > 3) candidates.push(word.slice(0, -2))
  if (word.endsWith('s') && word.length > 2) candidates.push(word.slice(0, -1))
  if (word.endsWith('ied') && word.length > 4) candidates.push(word.slice(0, -3) + 'y')
  if (word.endsWith('ed') && word.length > 3) {
    const stem = word.slice(0, -2)
    candidates.push(stem, word.slice(0, -1))
    if (stem.length > 2 && stem[stem.length - 1] === stem[stem.length - 2]) {
      candidates.push(stem.slice(0, -1))
    }
  }
  if (word.endsWith('ing') && word.length > 4) {
    const stem = word.slice(0, -3)
    candidates.push(stem, stem + 'e')
    if (stem.length > 2 && stem[stem.length - 1] === stem[stem.length - 2]) {
      candidates.push(stem.slice(0, -1))
    }
  }
  if (word.endsWith('ier') && word.length > 4) candidates.push(word.slice(0, -3) + 'y')
  if (word.endsWith('er') && word.length > 3) {
    const stem = word.slice(0, -2)
    candidates.push(stem, word.slice(0, -1))
    if (stem.length > 2 && stem[stem.length - 1] === stem[stem.length - 2]) {
      candidates.push(stem.slice(0, -1))
    }
  }
  if (word.endsWith('iest') && word.length > 5) candidates.push(word.slice(0, -4) + 'y')
  if (word.endsWith('est') && word.length > 4) {
    const stem = word.slice(0, -3)
    candidates.push(stem, word.slice(0, -2))
    if (stem.length > 2 && stem[stem.length - 1] === stem[stem.length - 2]) {
      candidates.push(stem.slice(0, -1))
    }
  }
  if (word.endsWith('ily') && word.length > 4) candidates.push(word.slice(0, -3) + 'y')
  if (word.endsWith('ly') && word.length > 3) candidates.push(word.slice(0, -2))
  return Array.from(new Set(candidates))
}

async function main(): Promise<void> {
  const { basicSet, cet4Map, cet6Map, phraseMap } = loadSyllabus()
  console.log(
    `[build-dict] 加载考纲基准: basicWords=${basicSet.size}, cet4=${cet4Map.size}, cet6=${cet6Map.size}, phrases=${phraseMap.size}`
  )

  await downloadCsvIfNeeded()
  const corpus = collectFullCorpus()
  console.log(
    `[build-dict] 全科语料词形=${corpus.tokens.size} (听力词次=${corpus.listeningTokens.length}, 阅读词次=${corpus.readingTokens.length}), 2~3词组=${corpus.ngrams.size}`
  )

  const suppPhonetics = await loadSupplementalPhonetics()
  if (suppPhonetics.size > 0) {
    console.log(`[build-dict] 加载本地补充音标: ${suppPhonetics.size}`)
  }

  const entries: Record<string, DictEntryTuple> = {}
  const exchangePairs: Array<[base: string, exchange: string]> = []
  const skippedInflections: Array<[form: string, base: string]> = []

  const rl = createInterface({
    input: createReadStream(CSV_PATH, { encoding: 'utf8' }),
    crlfDelay: Infinity
  })

  let lineNo = 0
  for await (const rawLine of rl) {
    lineNo += 1
    if (lineNo === 1 || !rawLine) continue

    const cols = parseCsvLine(rawLine)
    if (cols.length < 11) continue

    const rawWord = cols[0].trim()
    if (!rawWord || !VALID_WORD_RE.test(rawWord)) continue

    const word = rawWord.toLowerCase().replace(/\s+/g, ' ')
    const isPhrase = word.includes(' ')
    const phraseWords = isPhrase ? word.split(' ') : []

    const inSyllabusWord = cet4Map.has(word) || cet6Map.has(word) || basicSet.has(word)
    const inSyllabusPhrase = isPhrase && phraseMap.has(word)

    // 垃圾短语剔除：非考纲短语严格过滤语法碎片与低质 2-gram
    if (isPhrase && !inSyllabusPhrase) {
      if (phraseWords.length > 3 || word.length > 28) continue
      if (isJunkNonSyllabusPhrase(word, phraseWords)) continue
    }

    const rawPhonetic = cols[1] ?? ''
    const rawTrans = cols[3] ?? ''
    const collins = Number(cols[5]) || 0
    const oxford = cols[6]?.trim() === '1'
    const tag = cols[7] ?? ''
    const bnc = Number(cols[8]) || 0
    const frq = Number(cols[9]) || 0
    const exchange = cols[10] ?? ''

    // 释义：考纲短语优先用考纲精准中文；其余单词先用 ECDICT，若缺失则用考纲定义兜底
    let translation: string
    if (inSyllabusPhrase) {
      translation = phraseMap.get(word)?.definition ?? cleanTranslation(rawTrans)
    } else {
      translation = cleanTranslation(rawTrans)
      if (!translation && inSyllabusWord) {
        const sItem = cet6Map.get(word) ?? cet4Map.get(word)
        if (sItem) translation = formatSyllabusDefinition(sItem)
      }
    }
    if (!translation) continue

    const hasExamTag = /\b(zk|gk|cet4|cet6|ky|toefl|ielts|gre)\b/i.test(tag)
    const inFrequency = (bnc > 0 && bnc <= 15000) || (frq > 0 && frq <= 15000)
    const inCorpus = isPhrase ? corpus.ngrams.has(word) : corpus.tokens.has(word)

    // 纯屈折变化行（无考纲/高频/柯林斯/牛津标记，且 exchange 含 0:原型）：移交 lemmas，避免无音标残缺释义污染词典
    const isPureInflection =
      !isPhrase &&
      !inSyllabusWord &&
      /(?:^|\/)0:/.test(exchange) &&
      !hasExamTag &&
      !oxford &&
      collins === 0 &&
      !inFrequency
    if (isPureInflection) {
      const m = exchange.match(/(?:^|\/)0:([^/]+)/)
      if (m?.[1]) {
        const base = m[1].trim().toLowerCase()
        if (base && base !== word && /^[a-z'-]{2,35}$/.test(base)) {
          skippedInflections.push([word, base])
        }
      }
      continue
    }

    if (isPhrase) {
      const keepPhrase =
        inSyllabusPhrase ||
        (inCorpus && !NOISE_LINE_RE.test(rawTrans.trim()) && (hasExamTag || oxford || collins >= 1))
      if (!keepPhrase) continue
    } else {
      const keepWord = inSyllabusWord || hasExamTag || oxford || collins >= 1 || inFrequency || inCorpus
      if (!keepWord) continue
    }

    let phonetic = cleanPhonetic(rawPhonetic)
    if (!phonetic && !isPhrase) {
      const sItem = cet6Map.get(word) ?? cet4Map.get(word)
      phonetic = cleanPhonetic(sItem?.phonetic ?? '') || suppPhonetics.get(word) || ''
    }

    const level = classifyLevel(word, tag, bnc, basicSet, cet4Map, cet6Map)
    if (!Object.prototype.hasOwnProperty.call(entries, word)) {
      entries[word] = [phonetic, translation, level]
    }
    if (exchange && !isPhrase) {
      exchangePairs.push([word, exchange])
    }
  }

  // 注入 100% syllabus.phrases（释义优先考纲精准中文，若 ECDICT 已存在且不含噪音释义保留其音标）
  let injectedPhrases = 0
  for (const [phrase, item] of phraseMap.entries()) {
    const def = item.definition.trim()
    if (!def) continue
    const existing = entries[phrase]
    const phonetic = existing?.[0] ?? ''
    entries[phrase] = [phonetic, def, 'phrase']
    if (!existing) injectedPhrases += 1
  }

  // 补齐 100% syllabus.cet4 与 syllabus.cet6 单词（确保不遗漏且补全音标与非空释义）
  let supplementedCet4 = 0
  for (const [word, item] of cet4Map.entries()) {
    if (word.includes(' ')) continue
    const targetLevel: VocabLevel = basicSet.has(word) ? 'basic' : 'cet4'
    const existing = entries[word]
    if (existing) {
      existing[2] = targetLevel
      if (!existing[0]) {
        existing[0] = cleanPhonetic(item.phonetic ?? '') || suppPhonetics.get(word) || ''
      }
      continue
    }
    const def = formatSyllabusDefinition(item)
    if (!def) continue
    const ph = cleanPhonetic(item.phonetic ?? '') || suppPhonetics.get(word) || ''
    entries[word] = [ph, def, targetLevel]
    supplementedCet4 += 1
  }

  let supplementedCet6 = 0
  for (const [word, item] of cet6Map.entries()) {
    if (word.includes(' ')) continue
    const targetLevel: VocabLevel =
      !cet4Map.has(word) && !basicSet.has(word)
        ? 'cet6'
        : basicSet.has(word)
          ? 'basic'
          : 'cet4'
    const existing = entries[word]
    if (existing) {
      existing[2] = targetLevel
      if (!existing[0]) {
        existing[0] = cleanPhonetic(item.phonetic ?? '') || suppPhonetics.get(word) || ''
      }
      continue
    }
    const def = formatSyllabusDefinition(item)
    if (!def) continue
    const ph = cleanPhonetic(item.phonetic ?? '') || suppPhonetics.get(word) || ''
    entries[word] = [ph, def, targetLevel]
    supplementedCet6 += 1
  }

  console.log(
    `[build-dict] 考纲补全注入: cet4=${supplementedCet4}, cet6=${supplementedCet6}, phrases新增=${injectedPhrases}`
  )

  // 解析 exchange 字段填充 lemmas
  const lemmas: Record<string, string> = {}
  for (const [base, exchange] of exchangePairs) {
    if (!Object.prototype.hasOwnProperty.call(entries, base)) continue
    for (const part of exchange.split('/')) {
      const idx = part.indexOf(':')
      if (idx <= 0) continue
      const kind = part.slice(0, idx)
      const form = part.slice(idx + 1).trim().toLowerCase()
      if (!form || form === base || !/^[a-z'-]{2,35}$/.test(form)) continue

      if (kind === '0') {
        if (Object.prototype.hasOwnProperty.call(entries, form)) {
          lemmas[base] = form
        }
      } else if (!Object.prototype.hasOwnProperty.call(entries, form)) {
        lemmas[form] = base
      }
    }
  }

  // 合并被跳过的纯屈折行映射（如 went -> go, abilities -> ability）
  for (const [form, base] of skippedInflections) {
    if (
      !Object.prototype.hasOwnProperty.call(entries, form) &&
      Object.prototype.hasOwnProperty.call(entries, base) &&
      !Object.prototype.hasOwnProperty.call(lemmas, form)
    ) {
      lemmas[form] = base
    }
  }

  // 为听读语料中的 's 所有格补充 lemmas 映射（如 people's -> people, children's -> children）
  for (const token of corpus.tokens) {
    if (Object.prototype.hasOwnProperty.call(entries, token)) continue
    if (Object.prototype.hasOwnProperty.call(lemmas, token)) continue
    if (token.endsWith("'s") && token.length > 3) {
      const stem = token.slice(0, -2)
      if (Object.prototype.hasOwnProperty.call(entries, stem)) {
        lemmas[token] = stem
      } else if (lemmas[stem] && Object.prototype.hasOwnProperty.call(entries, lemmas[stem])) {
        lemmas[token] = lemmas[stem]
      }
    }
  }

  // 英美拼写变体音标兜底（如 cosy -> cozy, jeopardise -> jeopardize）
  const phoneticVariants: Record<string, string> = {
    cosy: 'cozy',
    distil: 'distill'
  }
  for (const [word, tuple] of Object.entries(entries)) {
    if (tuple[0] || word.includes(' ')) continue
    const alt =
      phoneticVariants[word] ??
      (word.endsWith('ise') ? `${word.slice(0, -3)}ize` : '')
    if (alt && entries[alt]?.[0]) {
      tuple[0] = entries[alt][0]
    }
  }

  // 防御性校验：保证 0 空释义
  for (const [k, tuple] of Object.entries(entries)) {
    if (!tuple[1] || !tuple[1].trim()) {
      delete entries[k]
    }
  }

  const payload: CoreDictPayload = { v: 2, entries, lemmas }
  const serialized = JSON.stringify(payload)
  writeFileSync(OUT_DICT_PATH, serialized, 'utf8')

  // 同步按 syllabus.cet6 更新降级词典 resources/dict-cet6.json (Record<string, string>)
  const legacyCet6: Record<string, string> = {}
  const sortedCet6Words = Array.from(cet6Map.keys()).sort()
  for (const word of sortedCet6Words) {
    if (word.includes(' ')) continue
    const entryDef = entries[word]?.[1]
    const fallbackDef = formatSyllabusDefinition(cet6Map.get(word)!)
    const def = (entryDef || fallbackDef).trim()
    if (def) {
      legacyCet6[word] = def
    }
  }
  const legacySerialized = JSON.stringify(legacyCet6)
  writeFileSync(OUT_LEGACY_CET6_PATH, legacySerialized, 'utf8')

  // 统计与验证输出
  const levelCounts: Record<VocabLevel, number> = {
    basic: 0,
    cet4: 0,
    cet6: 0,
    advanced: 0,
    phrase: 0
  }
  let emptyDefCount = 0
  let missingPhoneticNonPhrase = 0
  let nonPhraseCount = 0
  for (const [, [ph, def, lvl]] of Object.entries(entries)) {
    levelCounts[lvl] += 1
    if (!def.trim()) emptyDefCount += 1
    if (lvl !== 'phrase') {
      nonPhraseCount += 1
      if (!ph) missingPhoneticNonPhrase += 1
    }
  }

  const entryCount = Object.keys(entries).length
  const lemmaCount = Object.keys(lemmas).length
  const sizeMb = (Buffer.byteLength(serialized) / 1024 / 1024).toFixed(2)
  const legacyCount = Object.keys(legacyCet6).length
  const legacySizeKb = (Buffer.byteLength(legacySerialized) / 1024).toFixed(1)

  console.log(
    `[build-dict] dict-core.json 完成: 总词条=${entryCount}, lemmas=${lemmaCount}, 体积=${sizeMb} MB, 空释义=${emptyDefCount}`
  )
  console.log('[build-dict] level 分布:', levelCounts)
  console.log(
    `[build-dict] 单词音标覆盖: ${nonPhraseCount - missingPhoneticNonPhrase}/${nonPhraseCount} (${(((nonPhraseCount - missingPhoneticNonPhrase) / Math.max(1, nonPhraseCount)) * 100).toFixed(2)}%)`
  )
  console.log(
    `[build-dict] dict-cet6.json 完成: 词条=${legacyCount}, 体积=${legacySizeKb} KB`
  )

  const lookupLocal = (raw: string): string | null => {
    const cleaned = raw
      .toLowerCase()
      .replace(/’/g, "'")
      .trim()
      .replace(/\s+/g, ' ')
      .replace(/^[^a-zA-Z]+|[^a-zA-Z]+$/g, '')
    if (!cleaned) return null
    if (Object.prototype.hasOwnProperty.call(entries, cleaned)) {
      return `${cleaned} -> ${entries[cleaned][0]} ${entries[cleaned][1]} (${entries[cleaned][2]})`
    }
    const mapped = lemmas[cleaned]
    if (mapped && Object.prototype.hasOwnProperty.call(entries, mapped)) {
      return `${cleaned}->${mapped} -> ${entries[mapped][0]} ${entries[mapped][1]} (${entries[mapped][2]})`
    }
    if (cleaned.includes(' ')) {
      const parts = cleaned.split(' ')
      const head = parts[0]
      const headCandidates = Array.from(
        new Set([...(lemmas[head] ? [lemmas[head]] : []), ...getStemCandidates(head)])
      )
      for (const h of headCandidates) {
        const phrase = [h, ...parts.slice(1)].join(' ')
        if (Object.prototype.hasOwnProperty.call(entries, phrase)) {
          return `${cleaned}->${phrase} -> ${entries[phrase][1]} (${entries[phrase][2]})`
        }
      }
      return null
    }
    for (const cand of getStemCandidates(cleaned)) {
      if (Object.prototype.hasOwnProperty.call(entries, cand)) {
        return `${cleaned}->${cand} -> ${entries[cand][0]} ${entries[cand][1]} (${entries[cand][2]})`
      }
    }
    return null
  }

  for (const sample of [
    'can',
    'box',
    'committed',
    'went',
    'alleviate',
    'mitigate',
    'account for',
    'cut down on'
  ]) {
    console.log(`[抽检] ${sample}:`, lookupLocal(sample) ?? 'NOT FOUND')
  }

  const measureCoverage = (label: string, bucket: string[]): void => {
    let hit = 0
    const missed = new Set<string>()
    for (const t of bucket) {
      if (lookupLocal(t)) {
        hit += 1
      } else {
        missed.add(t)
      }
    }
    const pct = bucket.length ? ((hit / bucket.length) * 100).toFixed(2) : '0.00'
    console.log(`[覆盖率] ${label}: 总词次=${bucket.length}, 命中=${hit} (${pct}%), 未命中独特词=${missed.size}`)
  }

  measureCoverage('听力真题 (seed.db)', corpus.listeningTokens)
  measureCoverage('阅读真题 (reading-bank.json)', corpus.readingTokens)
  measureCoverage('听+读全科真题', [...corpus.listeningTokens, ...corpus.readingTokens])
}

main().catch((err) => {
  console.error('[build-dict] 失败：', err)
  process.exit(1)
})
