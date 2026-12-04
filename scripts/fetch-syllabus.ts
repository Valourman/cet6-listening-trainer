#!/usr/bin/env tsx
/**
 * 拉取、缓存并清洗整合 2016 修订版四六级权威考纲数据，生成 `.tmp/syllabus/cet-syllabus.json`。
 *
 * 用法：
 *   npx tsx scripts/fetch-syllabus.ts [--refresh]
 */
import { createReadStream, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { createInterface } from 'node:readline'

export interface Cet4Entry {
  word: string
  phonetic?: string
  pos?: string
  definition?: string
  exampleEn?: string
  exampleZh?: string
  isBasicCore?: boolean
}

export interface Cet6Entry {
  word: string
  phonetic?: string
  pos?: string
  definition?: string
  exampleEn?: string
  exampleZh?: string
  isStarred?: boolean
}

export interface PhraseEntry {
  phrase: string
  definition: string
  level: 'cet4' | 'cet6' | 'all'
}

export interface CetSyllabusPayload {
  generatedAt: string
  sources: Record<string, number>
  basicWords: string[]
  cet4: Record<string, Cet4Entry>
  cet6: Record<string, Cet6Entry>
  phrases: Record<string, PhraseEntry>
}

interface CetFullListItem {
  单词?: string
  英式音标?: string | null
  释义?: string | null
  六级?: string | null
  CEFR等级?: string | null
  例句?: string | null
  例句翻译?: string | null
}

interface WordBookJsonItem {
  word?: string
  translations?: Array<{ translation?: string; type?: string }>
  phrases?: Array<{ phrase?: string; translation?: string }>
}

interface ParsedWordInfo {
  word: string
  phonetic?: string
  pos?: string
  definition?: string
  exampleEn?: string
  exampleZh?: string
}

const ROOT = resolve(dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..')
const CACHE_DIR = join(ROOT, '.tmp', 'syllabus')
const OUT_PATH = join(CACHE_DIR, 'cet-syllabus.json')

const LOCAL_CET6_BANK_JSON = join(ROOT, 'assets', 'raw', 'cet6', '_bank_4-CET6-顺序.json')
const LOCAL_CET6_BANK_TXT = join(ROOT, 'assets', 'raw', 'cet6', '_bank_4_六级-乱序.txt')
const OPTIONAL_CET6_SENTENCES =
  'D:\\MCLDownload\\cet6_writing_translation_guide\\cet6_vocabulary\\raw\\cet6_sentence.jsonl'

const REMOTE_SOURCES: ReadonlyArray<{ file: string; url: string; label: string }> = [
  {
    file: 'cet_full_list.json',
    url: 'https://raw.githubusercontent.com/exam-data/CETVocabulary/main/cet_full_list.json',
    label: '教育部2016四六级全量表'
  },
  {
    file: 'CET4_edited.txt',
    url: 'https://raw.githubusercontent.com/mahavivo/english-wordlists/master/CET4_edited.txt',
    label: '四级大纲词表'
  },
  {
    file: 'CET6_edited.txt',
    url: 'https://raw.githubusercontent.com/mahavivo/english-wordlists/master/CET6_edited.txt',
    label: '六级大纲词表'
  },
  {
    file: 'cet6_starred.txt',
    url: 'https://raw.githubusercontent.com/mahavivo/english-wordlists/master/%E8%8B%B1%E8%AF%AD%E5%85%AD%E7%BA%A7%E8%AF%8D%E6%B1%87%EF%BC%88%E6%98%9F%E6%A0%87%EF%BC%8C1726%EF%BC%89.txt',
    label: '六级星标专属词表'
  },
  {
    file: 'CET_4_6_edited.txt',
    url: 'https://raw.githubusercontent.com/mahavivo/english-wordlists/master/CET_4+6_edited.txt',
    label: '四六级合并总表'
  },
  {
    file: 'Highschool_edited.txt',
    url: 'https://raw.githubusercontent.com/mahavivo/english-wordlists/master/Highschool_edited.txt',
    label: '高中词汇表'
  },
  {
    file: 'zhongkao.txt',
    url: 'https://raw.githubusercontent.com/mahavivo/english-wordlists/master/%E4%B8%AD%E8%80%83%E8%8B%B1%E8%AF%AD%E8%AF%8D%E6%B1%87%E8%A1%A8.txt',
    label: '中考基础词汇表'
  },
  {
    file: '3-CET4-order.json',
    url: 'https://raw.githubusercontent.com/KyleBing/english-vocabulary/master/json/3-CET4-%E9%A1%BA%E5%BA%8F.json',
    label: '四级释义与短语库'
  }
]

const VALID_WORD_RE = /^[a-z][a-z'-]*[a-z]$|^[a-z]$/

// 这几个具体名词虽出现在中考/A1 词表中，但在 2016 考纲中属于官方六级星标专属词，避免误归为 basic
const STARRED_CONCRETE_OVERRIDE = new Set([
  'apron',
  'cannon',
  'canoe',
  'caption',
  'directory',
  'parrot',
  'porridge',
  'pyramid'
])

// 中考词表中用 "a (an)" 或衍生说明形式出现的功能词，从高中词表补充到极基础集合
const EXTRA_BASIC_FUNCTION_WORDS = new Set([
  'am',
  'an',
  'anybody',
  'are',
  'been',
  'being',
  'did',
  'does',
  'done',
  'had',
  'has',
  'is',
  'may',
  'might',
  'must',
  'shall',
  'should',
  'us',
  'was',
  'were',
  'would'
])

const EXACT_STOP_PHRASES = new Set([
  'he is',
  'she is',
  'it is',
  'there is',
  'there are',
  'there was',
  'there were',
  'here is',
  'here are',
  'has been',
  'have been',
  'had been',
  'will be',
  'would be',
  'can be',
  'could be',
  'may be',
  'might be',
  'must be',
  'should be',
  'is not',
  'are not',
  'was not',
  'were not',
  'do not',
  'does not',
  'did not',
  'will not',
  'would not',
  'have to',
  'has to',
  'had to',
  'going to',
  'want to',
  'need to',
  'used to',
  'the same',
  'the world',
  'the other',
  'the first',
  'the last',
  'the best',
  'the most',
  'all the',
  'all of',
  'one of',
  'some of',
  'most of',
  'many of',
  'much of',
  'part of',
  'kind of',
  'sort of',
  'type of',
  'lot of',
  'a lot',
  'lots of',
  'in the',
  'of the',
  'on the',
  'at the',
  'to the',
  'for the',
  'by the',
  'with the',
  'from the',
  'into the',
  'and the',
  'or the',
  'as the',
  'in this',
  'in that',
  'of this',
  'of that',
  'on this',
  'to be',
  'to do',
  'to have',
  'to make',
  'to get',
  'news report',
  'news reports',
  'listening comprehension',
  'short conversation',
  'long conversation',
  'short passage',
  'answer sheet',
  'this section',
  'each question',
  'a single',
  'line through',
  'say about',
  'is equal to',
  'had better',
  'was born',
  'appear to be',
  'as being',
  'will be able to',
  'not have a clue',
  'so be it',
  'let be',
  'being value'
])

const KEEP_TWO_WORD_DET_PHRASES = new Set([
  'each other',
  'one another',
  'all along',
  'all over',
  'all out',
  'all but',
  'all around',
  'all clear',
  'no longer',
  'no matter',
  'no doubt',
  'no wonder',
  'no charge',
  'no comment',
  'no harm',
  'no offense',
  'any longer',
  'some day',
  'one day',
  'every day',
  'all day'
])

const STEM_DOMAIN_TAG_RE =
  /^\[(?:计|电脑|医|化|物理|物|核|航空|生|生理|解剖|数|电|电讯|机|矿|建|农|药|地质|天|气象|航海|军|冶|林|牧|渔|印|纺|轻|工|邮|铁|测|环|动|植)\]/
const ENCYCLOPEDIA_DEF_RE =
  /（电影名称）|宣传语|倒计时主题歌|（中国）|（美国）|（日本）|（英国）|美国独立纪念日|肯德基/
const PRONOUN_OR_CONTRACTION_HEAD_RE =
  /^(?:i|you|he|she|it|we|they|i'm|you're|he's|she's|it's|we're|they're|that's|there's|here's|what's|who's|i'd|you'd|he'd|she'd|we'd|they'd|i've|you've|we've|they've|i'll|you'll|he'll|she'll|we'll|they'll|can't|don't|doesn't|didn't|won't|wouldn't|isn't|aren't|wasn't|weren't)\b/
const TWO_WORD_DET_HEAD_RE =
  /^(?:a|an|the|this|that|these|those|every|each|some|any|one|two|three|no|all)$/
const TRAILING_FRAGMENT_WORD_RE = /\b(?:the|a|an|and|or|but|is|are|was|were|be|been|being|has|have|had)$/
const FINITE_BE_VERB_RE = /\b(?:is|are|was|were|am)\b/

function normalizeWord(raw: string): string | null {
  const cleaned = raw
    .trim()
    .replace(/ˈ/g, "'")
    .replace(/’/g, "'")
    .replace(/\d+$/, '')
    .replace(/[.,;:]+$/, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
  return VALID_WORD_RE.test(cleaned) ? cleaned : null
}

function expandParenVariants(token: string): string[] {
  const m = token.match(/^([a-zA-Z'-]+)\(([a-zA-Z]+)\)$/)
  if (m) return [m[1], `${m[1]}${m[2]}`]
  return [token.split('(')[0]]
}

function normalizePhonetic(raw: string | null | undefined): string | undefined {
  if (!raw) return undefined
  const first = raw.split(/[;；]/)[0]?.trim() ?? ''
  const inner = first.replace(/^\/+|\/+$/g, '').replace(/^\[|\]$/g, '').trim()
  return inner ? `/${inner}/` : undefined
}

function normalizePos(rawType: string | undefined): string | undefined {
  if (!rawType) return undefined
  const p = rawType.toLowerCase().replace(/\.+$/, '').trim()
  if (!p) return undefined
  if (p === 'a') return 'adj.'
  if (p === 'ad') return 'adv.'
  if (p === 'vt' || p === 'vi') return 'v.'
  return `${p}.`
}

function extractPosFromText(def: string | undefined): string | undefined {
  if (!def) return undefined
  const m = def.match(/\b(n|v|vt|vi|a|adj|ad|adv|prep|conj|pron|num|art|int|aux)\./i)
  return m ? normalizePos(m[1]) : undefined
}

async function fetchWithFallback(file: string, rawUrl: string, forceRefresh: boolean): Promise<string> {
  const targetPath = join(CACHE_DIR, file)
  if (!forceRefresh && existsSync(targetPath)) {
    const cached = readFileSync(targetPath, 'utf8')
    if (cached.length > 0) {
      console.log(`[fetch-syllabus] 复用缓存 ${file} (${cached.length} chars)`)
      return cached
    }
  }

  const candidates = [rawUrl, `https://gh-proxy.com/${rawUrl}`]
  let lastErr: unknown = null
  for (const url of candidates) {
    try {
      console.log(`[fetch-syllabus] 拉取 ${file}: ${url}`)
      const res = await fetch(url, { signal: AbortSignal.timeout(30_000) })
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} ${res.statusText}`)
      }
      const text = await res.text()
      if (!text.trim()) {
        throw new Error('空响应内容')
      }
      writeFileSync(targetPath, text, 'utf8')
      return text
    } catch (err) {
      lastErr = err
      console.warn(
        `[fetch-syllabus] 源失败 ${url}: ${err instanceof Error ? err.message : String(err)}`
      )
    }
  }
  throw new Error(
    `下载 ${file} 失败：${lastErr instanceof Error ? lastErr.message : String(lastErr)}`
  )
}

function parseWordlistTxt(content: string): Map<string, ParsedWordInfo> {
  const map = new Map<string, ParsedWordInfo>()
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.replace(/[\u00a0\u200b\ue000-\uf8ff]/g, ' ').replace(/\s+/g, ' ').trim()
    if (!line || /^[A-Z]$/.test(line) || /^大学英语/.test(line) || /^\(共/.test(line)) continue

    const m = line.match(/^([^\s[\t/（\u4e00-\u9fa5]+)(?:\s+1)?\s*(\[[^\]]+\])?\s*(.*)$/)
    if (!m) continue

    const rawHead = m[1]
    const phonetic = normalizePhonetic(m[2])
    const rest = (m[3] ?? '')
      .replace(/\|\|.*$/, '')
      .replace(/\s*\[[^\]]+\]\s*/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
    const pos = extractPosFromText(rest)
    const definition = rest || undefined

    for (const candidate of expandParenVariants(rawHead)) {
      const w = normalizeWord(candidate)
      if (!w || map.has(w)) continue
      map.set(w, { word: w, phonetic, pos, definition })
    }
  }
  return map
}

function parseWordBookJson(content: string): {
  words: Map<string, ParsedWordInfo>
  phrases: Array<{ phrase: string; definition: string }>
} {
  const rawArr = JSON.parse(content) as WordBookJsonItem[]
  const words = new Map<string, ParsedWordInfo>()
  const phrases: Array<{ phrase: string; definition: string }> = []

  const transMap = new Map<string, { parts: string[]; pos?: string }>()
  for (const item of rawArr) {
    const w = item.word ? normalizeWord(item.word) : null
    if (w) {
      const bucket = transMap.get(w) ?? { parts: [] }
      for (const tr of item.translations ?? []) {
        const text = (tr.translation ?? '').replace(/\s+/g, ' ').trim()
        if (!text) continue
        const p = normalizePos(tr.type)
        if (!bucket.pos && p) bucket.pos = p
        const formatted = p ? `${p} ${text}` : text
        if (!bucket.parts.includes(formatted)) bucket.parts.push(formatted)
      }
      transMap.set(w, bucket)
    }

    for (const ph of item.phrases ?? []) {
      const phrase = (ph.phrase ?? '').toLowerCase().replace(/\s+/g, ' ').trim()
      const definition = (ph.translation ?? '').replace(/^◎+/, '').replace(/\s+/g, ' ').trim()
      if (phrase && definition) {
        phrases.push({ phrase, definition })
      }
    }
  }

  for (const [w, bucket] of transMap.entries()) {
    words.set(w, {
      word: w,
      pos: bucket.pos,
      definition: bucket.parts.length > 0 ? bucket.parts.slice(0, 3).join('；') : undefined
    })
  }
  return { words, phrases }
}

function parseLocalCet6Txt(content: string): Map<string, ParsedWordInfo> {
  const map = new Map<string, ParsedWordInfo>()
  for (const rawLine of content.split(/\r?\n/)) {
    const [wRaw, defRaw] = rawLine.split('\t')
    const w = wRaw ? normalizeWord(wRaw) : null
    const def = defRaw?.trim()
    if (!w || !def || map.has(w)) continue
    map.set(w, {
      word: w,
      pos: extractPosFromText(def),
      definition: def
    })
  }
  return map
}

async function loadOptionalSentences(): Promise<Map<string, ParsedWordInfo>> {
  const map = new Map<string, ParsedWordInfo>()
  if (!existsSync(OPTIONAL_CET6_SENTENCES)) {
    console.log('[fetch-syllabus] 未发现可选本地例句文件，跳过：', OPTIONAL_CET6_SENTENCES)
    return map
  }

  const rl = createInterface({
    input: createReadStream(OPTIONAL_CET6_SENTENCES, { encoding: 'utf8' }),
    crlfDelay: Infinity
  })
  for await (const line of rl) {
    if (!line.trim()) continue
    try {
      const obj = JSON.parse(line) as {
        word?: string
        us?: string
        uk?: string
        translations?: Array<{ translation?: string; type?: string }>
        sentences?: Array<{ sentence?: string; translation?: string; sContent?: string; sCn?: string }>
      }
      const w = obj.word ? normalizeWord(obj.word) : null
      if (!w) continue
      const phonetic = normalizePhonetic(obj.us || obj.uk)
      const defParts = (obj.translations ?? [])
        .map((t) => {
          const p = normalizePos(t.type)
          const tr = (t.translation ?? '').trim()
          return tr ? (p ? `${p} ${tr}` : tr) : ''
        })
        .filter(Boolean)
      const bestSent = (obj.sentences ?? []).find((s) => {
        const en = (s.sentence ?? s.sContent ?? '').trim()
        const zh = (s.translation ?? s.sCn ?? '').trim()
        return en.length >= 20 && en.length <= 160 && zh.length > 0
      })
      map.set(w, {
        word: w,
        phonetic,
        pos: normalizePos(obj.translations?.[0]?.type),
        definition: defParts.length > 0 ? defParts.slice(0, 3).join('；') : undefined,
        exampleEn: (bestSent?.sentence ?? bestSent?.sContent)?.trim(),
        exampleZh: (bestSent?.translation ?? bestSent?.sCn)?.trim()
      })
    } catch {
      // 忽略损坏行
    }
  }
  return map
}

function isValidFixedPhrase(phrase: string, definition: string): boolean {
  if (!/^[a-z][a-z' -]{2,43}[a-z]$/.test(phrase)) return false
  const words = phrase.split(' ')
  if (words.length < 2 || words.length > 5) return false
  if (!/[\u4e00-\u9fa5]/.test(definition)) return false
  if (STEM_DOMAIN_TAG_RE.test(definition) || ENCYCLOPEDIA_DEF_RE.test(definition)) return false
  if (EXACT_STOP_PHRASES.has(phrase)) return false
  if (PRONOUN_OR_CONTRACTION_HEAD_RE.test(phrase)) return false
  if (words.length === 2 && /^(?:my|your|his|her|its|our|their)$/.test(words[0])) return false
  if (
    words.length === 2 &&
    TWO_WORD_DET_HEAD_RE.test(words[0]) &&
    !KEEP_TWO_WORD_DET_PHRASES.has(phrase)
  ) {
    return false
  }
  if (TRAILING_FRAGMENT_WORD_RE.test(phrase)) return false
  if (FINITE_BE_VERB_RE.test(phrase) && phrase !== 'that is to say') return false
  return true
}

function mergeWordInfo(
  word: string,
  candidates: Array<ParsedWordInfo | undefined>
): Omit<Cet4Entry, 'isBasicCore'> {
  let phonetic: string | undefined
  let pos: string | undefined
  let definition: string | undefined
  let exampleEn: string | undefined
  let exampleZh: string | undefined

  for (const c of candidates) {
    if (!c) continue
    if (!phonetic && c.phonetic) phonetic = c.phonetic
    if (!pos && c.pos) pos = c.pos
    if (!definition && c.definition) definition = c.definition
    if (!exampleEn && c.exampleEn) {
      exampleEn = c.exampleEn
      exampleZh = c.exampleZh
    }
  }

  return {
    word,
    ...(phonetic ? { phonetic } : {}),
    ...(pos ? { pos } : {}),
    ...(definition ? { definition } : {}),
    ...(exampleEn ? { exampleEn } : {}),
    ...(exampleZh ? { exampleZh } : {})
  }
}

async function main(): Promise<void> {
  const forceRefresh = process.argv.includes('--refresh')
  mkdirSync(CACHE_DIR, { recursive: true })

  const rawFiles = new Map<string, string>()
  for (const src of REMOTE_SOURCES) {
    const content = await fetchWithFallback(src.file, src.url, forceRefresh)
    rawFiles.set(src.file, content)
  }

  // 1. 解析教育部 2016 修订版全量表
  const fullParsed = JSON.parse(rawFiles.get('cet_full_list.json') ?? '{}') as Record<
    string,
    CetFullListItem[]
  >
  const fullItems = Object.values(fullParsed)[0] ?? []
  const fullInfoMap = new Map<string, ParsedWordInfo>()
  const fullCet4Set = new Set<string>()
  const fullCet6StarSet = new Set<string>()
  const fullA1Set = new Set<string>()

  for (const item of fullItems) {
    const w = item.单词 ? normalizeWord(item.单词) : null
    if (!w) continue
    const phonetic = normalizePhonetic(item.英式音标)
    const definition = item.释义?.trim() || undefined
    const exampleEn = item.例句?.trim() || undefined
    const exampleZh = item.例句翻译?.trim() || undefined
    if (!fullInfoMap.has(w)) {
      fullInfoMap.set(w, {
        word: w,
        phonetic,
        definition,
        exampleEn,
        exampleZh
      })
    }
    if (item.六级 === '★') {
      fullCet6StarSet.add(w)
    } else {
      fullCet4Set.add(w)
    }
    if (item.CEFR等级 === 'A1') {
      fullA1Set.add(w)
    }
  }

  // 2. 解析各词表文本与本地词库
  const cet4EditedMap = parseWordlistTxt(rawFiles.get('CET4_edited.txt') ?? '')
  const cet6EditedMap = parseWordlistTxt(rawFiles.get('CET6_edited.txt') ?? '')
  const cet6StarredMap = parseWordlistTxt(rawFiles.get('cet6_starred.txt') ?? '')
  const cet46MergedMap = parseWordlistTxt(rawFiles.get('CET_4_6_edited.txt') ?? '')
  const highschoolMap = parseWordlistTxt(rawFiles.get('Highschool_edited.txt') ?? '')
  const zhongkaoMap = parseWordlistTxt(rawFiles.get('zhongkao.txt') ?? '')

  const cet4Order = parseWordBookJson(rawFiles.get('3-CET4-order.json') ?? '[]')
  const cet6Bank = existsSync(LOCAL_CET6_BANK_JSON)
    ? parseWordBookJson(readFileSync(LOCAL_CET6_BANK_JSON, 'utf8'))
    : { words: new Map<string, ParsedWordInfo>(), phrases: [] }
  const cet6LocalTxtMap = existsSync(LOCAL_CET6_BANK_TXT)
    ? parseLocalCet6Txt(readFileSync(LOCAL_CET6_BANK_TXT, 'utf8'))
    : new Map<string, ParsedWordInfo>()
  const supSentenceMap = await loadOptionalSentences()

  // 3. 官方六级星标专属词集合（100% 收录，不可被 basicWords 吞掉）
  const officialStarredSet = new Set<string>([...cet6StarredMap.keys(), ...fullCet6StarSet])

  // 4. 构建极基础核心词集合 basicWords（中考词汇 ∪ CEFR A1 ∪ 高中词表中的基础功能词，排除六级星标具体名词）
  const basicWordSet = new Set<string>()
  for (const w of zhongkaoMap.keys()) {
    if (!STARRED_CONCRETE_OVERRIDE.has(w)) basicWordSet.add(w)
  }
  for (const w of fullA1Set) {
    if (!STARRED_CONCRETE_OVERRIDE.has(w)) basicWordSet.add(w)
  }
  for (const w of EXTRA_BASIC_FUNCTION_WORDS) {
    if (highschoolMap.has(w) || cet46MergedMap.has(w) || zhongkaoMap.has(w)) {
      basicWordSet.add(w)
    }
  }
  const basicWords = Array.from(basicWordSet).sort()

  // 5. 构建 cet4（2016 修订版四级官方大纲，保留完整词表并标注 isBasicCore，剔除已升格为六级星标的词）
  const cet4Set = new Set<string>()
  for (const w of fullCet4Set) {
    if (!officialStarredSet.has(w)) {
      cet4Set.add(w)
    }
  }
  for (const w of cet4EditedMap.keys()) {
    if (!officialStarredSet.has(w)) {
      cet4Set.add(w)
    }
  }

  const cet4: Record<string, Cet4Entry> = {}
  for (const w of Array.from(cet4Set).sort()) {
    const base = mergeWordInfo(w, [
      fullInfoMap.get(w),
      cet4EditedMap.get(w),
      cet4Order.words.get(w),
      zhongkaoMap.get(w),
      supSentenceMap.get(w)
    ])
    cet4[w] = {
      ...base,
      isBasicCore: basicWordSet.has(w)
    }
  }

  // 6. 构建 cet6（100% 官方六级星标专属词 + 六级大纲增量核心词，不含初级基础词，标注 isStarred）
  const cet6Set = new Set<string>(officialStarredSet)
  for (const w of cet6EditedMap.keys()) {
    if (!basicWordSet.has(w) && !cet4Set.has(w)) {
      cet6Set.add(w)
    }
  }
  for (const w of cet6Bank.words.keys()) {
    if (!basicWordSet.has(w) && !cet4Set.has(w)) {
      cet6Set.add(w)
    }
  }
  for (const w of cet6LocalTxtMap.keys()) {
    if (!basicWordSet.has(w) && !cet4Set.has(w)) {
      cet6Set.add(w)
    }
  }

  const cet6: Record<string, Cet6Entry> = {}
  for (const w of Array.from(cet6Set).sort()) {
    const base = mergeWordInfo(w, [
      cet6EditedMap.get(w),
      fullInfoMap.get(w),
      cet6Bank.words.get(w),
      cet6LocalTxtMap.get(w),
      supSentenceMap.get(w),
      cet4EditedMap.get(w),
      cet4Order.words.get(w)
    ])
    cet6[w] = {
      ...base,
      isStarred: officialStarredSet.has(w)
    }
  }

  // 7. 合并清洗 phrases（来自 3-CET4-order.json 与 _bank_4-CET6-顺序.json）
  const phraseMap = new Map<string, PhraseEntry>()
  for (const { phrase, definition } of cet4Order.phrases) {
    if (!isValidFixedPhrase(phrase, definition)) continue
    if (!phraseMap.has(phrase)) {
      phraseMap.set(phrase, { phrase, definition, level: 'cet4' })
    }
  }
  for (const { phrase, definition } of cet6Bank.phrases) {
    if (!isValidFixedPhrase(phrase, definition)) continue
    const existing = phraseMap.get(phrase)
    if (!existing) {
      phraseMap.set(phrase, { phrase, definition, level: 'cet6' })
    } else if (existing.level === 'cet4') {
      existing.level = 'all'
    }
  }

  const phrases: Record<string, PhraseEntry> = {}
  for (const key of Array.from(phraseMap.keys()).sort()) {
    const entry = phraseMap.get(key)
    if (entry) phrases[key] = entry
  }

  const sources: Record<string, number> = {
    cet_full_list: fullItems.length,
    CET4_edited: cet4EditedMap.size,
    CET6_edited: cet6EditedMap.size,
    cet6_starred: cet6StarredMap.size,
    CET_4_6_edited: cet46MergedMap.size,
    Highschool_edited: highschoolMap.size,
    zhongkao: zhongkaoMap.size,
    '3-CET4-order_words': cet4Order.words.size,
    '3-CET4-order_phrases_raw': cet4Order.phrases.length,
    '_bank_4-CET6-order_words': cet6Bank.words.size,
    '_bank_4-CET6-order_phrases_raw': cet6Bank.phrases.length,
    '_bank_4_cet6_txt': cet6LocalTxtMap.size,
    cet6_sentence_jsonl: supSentenceMap.size,
    basicWords_final: basicWords.length,
    cet4_final: Object.keys(cet4).length,
    cet6_final: Object.keys(cet6).length,
    phrases_final: Object.keys(phrases).length
  }

  const payload: CetSyllabusPayload = {
    generatedAt: new Date().toISOString(),
    sources,
    basicWords,
    cet4,
    cet6,
    phrases
  }

  writeFileSync(OUT_PATH, JSON.stringify(payload), 'utf8')
  console.log('[fetch-syllabus] 已生成:', OUT_PATH)
  console.log('[fetch-syllabus] 统计:', JSON.stringify(sources, null, 2))
}

main().catch((err) => {
  console.error('[fetch-syllabus] 失败:', err)
  process.exit(1)
})
