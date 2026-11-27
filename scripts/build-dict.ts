/**
 * 构建高质量精简离线词典 `resources/dict-core.json`。
 *
 * 数据源：开源 MIT 词典 ECDICT (`ecdict.csv`) + `resources/seed.db` 真题语料 + `resources/dict-cet6.json` 补充。
 * 用法：`npx tsx scripts/build-dict.ts`
 */
import { createWriteStream, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { createInterface } from 'node:readline'
import { createReadStream } from 'node:fs'
import Database from 'better-sqlite3'

type VocabLevel = 'basic' | 'cet4' | 'cet6' | 'advanced' | 'phrase'
type DictEntryTuple = [phonetic: string, translation: string, level: VocabLevel]

interface CoreDictPayload {
  v: 2
  entries: Record<string, DictEntryTuple>
  lemmas: Record<string, string>
}

const ROOT = resolve(dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..')
const TMP_DIR = join(ROOT, '.tmp')
const CSV_PATH = join(TMP_DIR, 'ecdict.csv')
const SEED_DB_PATH = join(ROOT, 'resources', 'seed.db')
const OLD_DICT_PATH = join(ROOT, 'resources', 'dict-cet6.json')
const OUT_DICT_PATH = join(ROOT, 'resources', 'dict-core.json')

const MIRRORS = [
  'https://gh-proxy.com/https://raw.githubusercontent.com/skywind3000/ECDICT/master/ecdict.csv',
  'https://ghfast.top/https://raw.githubusercontent.com/skywind3000/ECDICT/master/ecdict.csv'
]

const VALID_WORD_RE = /^[a-zA-Z][a-zA-Z' -]{0,40}[a-zA-Z]$/
const NOISE_LINE_RE = /^\[(网络|人名|地名|计|医|法|经|化|生|物|数|军|体|音|建|农|矿|电|机|航|铁|邮|商|财|宗|语|史|哲|心|动|植|林|牧|渔|天|气|地|海|测|环|印|纺|食|轻|工|教|艺|影|戏|体|新闻|俚|缩|古|方|港|台|英|美|澳|加|德|法|日|俄|拉|希|西|意|荷|葡|印|阿)\]/

async function downloadCsvIfNeeded(): Promise<void> {
  if (existsSync(CSV_PATH)) {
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
      console.warn('[build-dict] 镜像失败：', url, err instanceof Error ? err.message : String(err))
      if (existsSync(CSV_PATH)) rmSync(CSV_PATH, { force: true })
    }
  }
  throw new Error(`所有 ECDICT 镜像均下载失败：${lastErr instanceof Error ? lastErr.message : String(lastErr)}`)
}

function collectSeedCorpus(): { tokens: Set<string>; ngrams: Set<string> } {
  const tokens = new Set<string>()
  const ngrams = new Set<string>()
  if (!existsSync(SEED_DB_PATH)) return { tokens, ngrams }

  const db = new Database(SEED_DB_PATH, { readonly: true })
  try {
    const pushText = (text: string | null): void => {
      if (!text) return
      const words = text.toLowerCase().match(/[a-z]+(?:['’-][a-z]+)*/g) ?? []
      for (let i = 0; i < words.length; i++) {
        const w = words[i].replace(/’/g, "'")
        tokens.add(w)
        if (i + 1 < words.length) {
          ngrams.add(`${w} ${words[i + 1].replace(/’/g, "'")}`)
        }
        if (i + 2 < words.length) {
          ngrams.add(`${w} ${words[i + 1].replace(/’/g, "'")} ${words[i + 2].replace(/’/g, "'")}`)
        }
      }
    }

    for (const row of db.prepare('SELECT content FROM options').all() as { content: string }[]) {
      pushText(row.content)
    }
    for (const row of db.prepare('SELECT stem FROM questions WHERE stem IS NOT NULL').all() as { stem: string }[]) {
      pushText(row.stem)
    }
    for (const row of db.prepare('SELECT text_en FROM transcripts').all() as { text_en: string }[]) {
      pushText(row.text_en)
    }
  } finally {
    db.close()
  }

  return { tokens, ngrams }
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
  let joined = chosen.join('；')
  if (joined.length > 110) {
    joined = joined.slice(0, 108).replace(/[；;，,、\s]+$/, '') + '…'
  }
  return joined
}

function cleanPhonetic(raw: string): string {
  const s = raw.trim().replace(/^\/+|\/+$/g, '')
  return s ? `/${s}/` : ''
}

function classifyLevel(word: string, tag: string, bnc: number): VocabLevel {
  if (word.includes(' ')) return 'phrase'
  const tags = new Set(tag.toLowerCase().split(/\s+/).filter(Boolean))
  if (tags.has('zk') || tags.has('gk') || (bnc > 0 && bnc <= 2000)) return 'basic'
  if (tags.has('cet4')) return 'cet4'
  if (tags.has('cet6')) return 'cet6'
  return 'advanced'
}

const COMMON_PHRASE_HEADS = new Set([
  'be', 'break', 'bring', 'call', 'carry', 'catch', 'check', 'come', 'cut', 'do', 'draw',
  'drop', 'fall', 'figure', 'fill', 'find', 'get', 'give', 'go', 'hand', 'hang', 'have',
  'hold', 'keep', 'knock', 'lay', 'lead', 'leave', 'let', 'live', 'look', 'make', 'pass',
  'pay', 'pick', 'play', 'point', 'pull', 'push', 'put', 'run', 'see', 'send', 'set',
  'show', 'shut', 'sit', 'stand', 'start', 'stay', 'stick', 'take', 'talk', 'think',
  'throw', 'try', 'turn', 'use', 'wait', 'wake', 'walk', 'wear', 'work', 'write',
  'in', 'on', 'at', 'by', 'for', 'out', 'up', 'off', 'over', 'under', 'with', 'without',
  'according', 'ahead', 'apart', 'aside', 'because', 'due', 'instead', 'rather', 'such'
])

async function main(): Promise<void> {
  await downloadCsvIfNeeded()
  const { tokens, ngrams } = collectSeedCorpus()
  console.log(`[build-dict] seed.db 语料词形: ${tokens.size}，2~3词组: ${ngrams.size}`)

  const entries: Record<string, DictEntryTuple> = {}
  const exchangePairs: Array<[base: string, exchange: string]> = []

  const rl = createInterface({
    input: createReadStream(CSV_PATH, { encoding: 'utf8' }),
    crlfDelay: Infinity
  })

  let lineNo = 0
  for await (const rawLine of rl) {
    lineNo += 1
    if (lineNo === 1) continue // header
    if (!rawLine) continue

    const cols = parseCsvLine(rawLine)
    if (cols.length < 11) continue

    const rawWord = cols[0].trim()
    if (!rawWord || !VALID_WORD_RE.test(rawWord)) continue

    const word = rawWord.toLowerCase().replace(/\s+/g, ' ')
    const rawPhonetic = cols[1] ?? ''
    const rawTrans = cols[3] ?? ''
    const collins = Number(cols[5]) || 0
    const oxford = cols[6]?.trim() === '1'
    const tag = cols[7] ?? ''
    const bnc = Number(cols[8]) || 0
    const frq = Number(cols[9]) || 0
    const exchange = cols[10] ?? ''

    const translation = cleanTranslation(rawTrans)
    if (!translation) continue

    const isPhrase = word.includes(' ')
    const phraseWords = isPhrase ? word.split(' ') : []
    if (isPhrase && (phraseWords.length > 3 || word.length > 28)) continue

    const hasExamTag = /\b(zk|gk|cet4|cet6|ky|toefl|ielts)\b/i.test(tag)
    const inFrequency = (bnc > 0 && bnc <= 15000) || (frq > 0 && frq <= 15000)
    const inCorpus = isPhrase ? ngrams.has(word) : tokens.has(word)
    const isCommonPhrase =
      isPhrase &&
      phraseWords.length >= 2 &&
      phraseWords.length <= 3 &&
      (ngrams.has(word) || COMMON_PHRASE_HEADS.has(phraseWords[0]))

    if (!(hasExamTag || oxford || collins >= 1 || inFrequency || inCorpus || isCommonPhrase)) {
      continue
    }

    // 防止小写重复词头覆盖已有大写专有名词或反之：仅保留首次/更常规词条
    if (!Object.prototype.hasOwnProperty.call(entries, word)) {
      entries[word] = [cleanPhonetic(rawPhonetic), translation, classifyLevel(word, tag, bnc)]
    }
    if (exchange && !isPhrase) {
      exchangePairs.push([word, exchange])
    }
  }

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

      // 0:base 表示当前词头就是屈折体、冒号后是原型；其余 p/d/i/3/r/t/s 表示冒号后是屈折体
      if (kind === '0') {
        if (Object.prototype.hasOwnProperty.call(entries, form)) {
          lemmas[base] = form
        }
      } else if (!Object.prototype.hasOwnProperty.call(entries, form)) {
        // 仅当屈折体本身不是独立词条时，才加入 lemmas；已有独立词条的查词时精确匹配优先
        lemmas[form] = base
      }
    }
  }

  // 用原 dict-cet6.json 补漏（绝不覆盖 ECDICT 已有常用义）
  if (existsSync(OLD_DICT_PATH)) {
    const oldDict = JSON.parse(readFileSync(OLD_DICT_PATH, 'utf8')) as Record<string, string>
    let supplemented = 0
    for (const [k, def] of Object.entries(oldDict)) {
      const key = k.toLowerCase().trim()
      if (!key || !def || Object.prototype.hasOwnProperty.call(entries, key)) continue
      entries[key] = ['', def.trim(), 'cet6']
      supplemented += 1
    }
    console.log(`[build-dict] 从 dict-cet6.json 补充缺失词条: ${supplemented}`)
  }

  const payload: CoreDictPayload = { v: 2, entries, lemmas }
  const serialized = JSON.stringify(payload)
  writeFileSync(OUT_DICT_PATH, serialized, 'utf8')

  const entryCount = Object.keys(entries).length
  const lemmaCount = Object.keys(lemmas).length
  console.log(
    `[build-dict] 已生成 ${OUT_DICT_PATH}: 词条=${entryCount}, lemmas=${lemmaCount}, 体积=${(Buffer.byteLength(serialized) / 1024 / 1024).toFixed(2)} MB`
  )

  // 清理临时 CSV
  if (existsSync(CSV_PATH)) {
    rmSync(CSV_PATH, { force: true })
  }

  // 验证 41 卷 4100 选项覆盖率与抽检词
  const lookupLocal = (raw: string): string | null => {
    const w = raw.toLowerCase().trim().replace(/^[^a-zA-Z]+|[^a-zA-Z]+$/g, '')
    if (!w) return null
    if (entries[w]) return `${w} -> ${entries[w][1]} (${entries[w][2]})`
    if (lemmas[w] && entries[lemmas[w]]) {
      const b = lemmas[w]
      return `${w}->${b} -> ${entries[b][1]} (${entries[b][2]})`
    }
    return null
  }

  for (const sample of ['can', 'box', 'way', 'people', 'committed', 'went', 'cut down on']) {
    console.log(`[抽检] ${sample}:`, lookupLocal(sample) ?? 'NOT FOUND')
  }

  if (existsSync(SEED_DB_PATH)) {
    const db = new Database(SEED_DB_PATH, { readonly: true })
    const opts = db.prepare('SELECT content FROM options').all() as { content: string }[]
    db.close()

    let totalTokens = 0
    let hitTokens = 0
    for (const { content } of opts) {
      const ws = content.toLowerCase().match(/[a-z]+(?:['’-][a-z]+)*/g) ?? []
      for (const w of ws) {
        totalTokens += 1
        if (lookupLocal(w.replace(/’/g, "'"))) {
          hitTokens += 1
        }
      }
    }
    const pct = totalTokens ? ((hitTokens / totalTokens) * 100).toFixed(2) : '0'
    console.log(`[覆盖率] 4,100 选项总词次=${totalTokens}, 命中=${hitTokens} (${pct}%)`)
  }
}

main().catch((err) => {
  console.error('[build-dict] 失败：', err)
  process.exit(1)
})
