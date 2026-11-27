#!/usr/bin/env tsx
/**
 * 构建四六级离线考纲词书产物 `resources/wordbooks.json`。
 *
 * 数据源：
 * 1. resources/dict-core.json（离线词典音标、释义与等级标签）
 * 2. assets/raw/cet6/_bank_4-CET6-顺序.json & _bank_4_六级-乱序.txt（六级考纲词表）
 * 3. D:\MCLDownload\cet6_writing_translation_guide\cet6_vocabulary\raw\cet6_sentence.jsonl（可选补充音标与例句）
 * 4. resources/seed.db（统计近 10 年真题实际考频 examFreq，并绑定真实双语真题原句）
 *
 * 用法：
 *   npx tsx scripts/build-wordbooks.ts
 */
import { createReadStream, existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { join, resolve } from 'node:path'
import Database from 'better-sqlite3'

type VocabLevel = 'basic' | 'cet4' | 'cet6' | 'advanced' | 'phrase'
type DictEntryTuple = [phonetic: string, translation: string, level: VocabLevel]

interface CoreDictPayload {
  v: number
  entries: Record<string, DictEntryTuple>
  lemmas: Record<string, string>
}

interface WordbookWordItem {
  word: string
  phonetic: string
  pos: string
  definition: string
  examFreq: number
  isHighFreq: boolean
  exampleEn?: string
  exampleZh?: string
  sourcePaper?: string
}

interface ExampleRecord {
  textEn: string
  textZh?: string
  sourcePaper: string
  level: string
}

const ROOT = resolve(__dirname, '..')
const DICT_PATH = join(ROOT, 'resources', 'dict-core.json')
const SEED_DB_PATH = join(ROOT, 'resources', 'seed.db')
const CET6_BANK_JSON = join(ROOT, 'assets', 'raw', 'cet6', '_bank_4-CET6-顺序.json')
const CET6_BANK_TXT = join(ROOT, 'assets', 'raw', 'cet6', '_bank_4_六级-乱序.txt')
const CET6_SENTENCE_JSONL = 'D:\\MCLDownload\\cet6_writing_translation_guide\\cet6_vocabulary\\raw\\cet6_sentence.jsonl'
const OUT_PATH = join(ROOT, 'resources', 'wordbooks.json')

const BOILERPLATE_RE =
  /directions|college english test|listening comprehension|in this section, you will hear|mark the corresponding letter|answer sheet|line through|end of section|you will hear|now let us begin|questions \d+ to \d+|after you hear a question|choose the best answer|draw a single line/i

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'are', 'but', 'not', 'you', 'all', 'can', 'had', 'her', 'was', 'one',
  'our', 'out', 'day', 'get', 'has', 'him', 'his', 'how', 'man', 'new', 'now', 'old', 'see',
  'two', 'way', 'who', 'did', 'its', 'let', 'put', 'say', 'she', 'too', 'use', 'that', 'with',
  'have', 'this', 'will', 'your', 'from', 'they', 'know', 'want', 'been', 'good', 'much',
  'some', 'time', 'very', 'when', 'come', 'here', 'just', 'like', 'long', 'make', 'many',
  'more', 'only', 'over', 'such', 'take', 'than', 'them', 'well', 'were', 'what', 'year',
  'into', 'most', 'also', 'back', 'after', 'about', 'could', 'first', 'other', 'their',
  'there', 'these', 'think', 'those', 'three', 'under', 'water', 'where', 'which', 'while',
  'would', 'write', 'being', 'every', 'great', 'might', 'never', 'place', 'right', 'shall',
  'should', 'small', 'still', 'study', 'thing', 'through', 'today', 'world', 'does', 'doing',
  'done', 'even', 'then', 'once', 'here', 'both', 'each', 'same', 'last', 'next', 'home',
  'before', 'between', 'because', 'against', 'another', 'around', 'during', 'always',
  'anything', 'something', 'nothing', 'everything', 'someone', 'everyone', 'anyone',
  'however', 'although', 'though', 'whether', 'without', 'within', 'among', 'people',
  'number', 'woman', 'women', 'child', 'children', 'student', 'students', 'question',
  'questions', 'passage', 'speaker', 'speakers', 'conversation', 'following', 'according'
])

const STOP_PHRASES = new Set([
  'to be', 'in this', 'to do', 'of the', 'in the', 'on the', 'at the', 'for the', 'and the',
  'a single', 'say about', 'line through', 'answer sheet', 'this section', 'each question',
  'is not', 'are not', 'do not', 'did not', 'will not', 'have to', 'has to', 'had to',
  'going to', 'want to', 'need to', 'used to', 'more than', 'such as', 'as well'
])

function extractPos(definition: string): string {
  const m = definition.match(/\b(n|v|vt|vi|adj|adv|prep|conj|pron|num|art|int)\./i)
  if (!m) return 'other'
  const raw = m[1]!.toLowerCase()
  if (raw === 'vt' || raw === 'vi') return 'v.'
  return `${raw}.`
}

function cleanDefinition(def: string): string {
  const s = def.replace(/\s+/g, ' ').trim()
  if (s.length <= 90) return s
  return s.slice(0, 88).replace(/[；;，,、\s]+$/, '') + '…'
}

function formatPaperTitle(year: number, month: number, setNo: number, level: string): string {
  const m = String(month).padStart(2, '0')
  return `${year}年${m}月 ${level} 第${setNo}套`
}

async function loadSupplementalSentences(): Promise<
  Map<string, { phonetic?: string; exampleEn?: string; exampleZh?: string }>
> {
  const map = new Map<string, { phonetic?: string; exampleEn?: string; exampleZh?: string }>()
  if (!existsSync(CET6_SENTENCE_JSONL)) return map

  const rl = createInterface({
    input: createReadStream(CET6_SENTENCE_JSONL, { encoding: 'utf8' }),
    crlfDelay: Infinity
  })
  for await (const line of rl) {
    if (!line.trim()) continue
    try {
      const obj = JSON.parse(line) as {
        word?: string
        us?: string
        uk?: string
        sentences?: Array<{ sContent?: string; sCn?: string }>
      }
      const w = (obj.word ?? '').toLowerCase().trim()
      if (!w) continue
      const phRaw = (obj.us || obj.uk || '').trim().replace(/^\/+|\/+$/g, '')
      const phonetic = phRaw ? `/${phRaw}/` : undefined
      const bestSent = (obj.sentences ?? []).find(
        (s) => s.sContent && s.sContent.length >= 25 && s.sContent.length <= 150 && s.sCn
      )
      map.set(w, {
        phonetic,
        exampleEn: bestSent?.sContent?.trim(),
        exampleZh: bestSent?.sCn?.trim()
      })
    } catch {
      // ignore malformed lines
    }
  }
  return map
}

function collectExamCorpus(dict: CoreDictPayload) {
  const wordFreqAll = new Map<string, number>()
  const wordFreqCet4 = new Map<string, number>()
  const wordFreqCet6 = new Map<string, number>()
  const phraseFreq = new Map<string, number>()

  const wordExamplesCet4 = new Map<string, ExampleRecord>()
  const wordExamplesCet6 = new Map<string, ExampleRecord>()
  const wordExamplesAll = new Map<string, ExampleRecord>()
  const phraseExamples = new Map<string, ExampleRecord>()

  if (!existsSync(SEED_DB_PATH)) {
    return {
      wordFreqAll,
      wordFreqCet4,
      wordFreqCet6,
      phraseFreq,
      wordExamplesCet4,
      wordExamplesCet6,
      wordExamplesAll,
      phraseExamples
    }
  }

  const phraseSet = new Set<string>()
  for (const [k, v] of Object.entries(dict.entries)) {
    if (v[2] === 'phrase') phraseSet.add(k)
  }

  const db = new Database(SEED_DB_PATH, { readonly: true })
  try {
    const transcriptRows = db
      .prepare(
        `SELECT t.text_en AS textEn, t.text_zh AS textZh,
                p.year, p.month, p.set_no AS setNo, p.level
           FROM transcripts t
           JOIN papers p ON p.id = t.paper_id
          ORDER BY p.year DESC, p.month DESC, p.set_no ASC, t.seq ASC`
      )
      .all() as Array<{
      textEn: string
      textZh: string | null
      year: number
      month: number
      setNo: number
      level: string
    }>

    const optionRows = db
      .prepare(
        `SELECT o.content AS textEn, p.year, p.month, p.set_no AS setNo, p.level
           FROM options o
           JOIN questions q ON q.id = o.question_id
           JOIN papers p ON p.id = q.paper_id
          ORDER BY p.year DESC, p.month DESC`
      )
      .all() as Array<{
      textEn: string
      year: number
      month: number
      setNo: number
      level: string
    }>

    const considerExample = (
      targetMap: Map<string, ExampleRecord>,
      key: string,
      rec: ExampleRecord
    ): void => {
      const prev = targetMap.get(key)
      if (!prev) {
        targetMap.set(key, rec)
        return
      }
      // 优先保留带中文翻译且长度在 45~140 字符的完整句子
      const prevIdeal = Boolean(prev.textZh) && prev.textEn.length >= 45 && prev.textEn.length <= 140
      const nextIdeal = Boolean(rec.textZh) && rec.textEn.length >= 45 && rec.textEn.length <= 140
      if (!prevIdeal && nextIdeal) {
        targetMap.set(key, rec)
      } else if (!prev.textZh && rec.textZh) {
        targetMap.set(key, rec)
      }
    }

    const processText = (
      textEn: string,
      textZh: string | null,
      year: number,
      month: number,
      setNo: number,
      level: string,
      isSentence: boolean
    ): void => {
      if (!textEn || BOILERPLATE_RE.test(textEn)) return
      const tokens = textEn.toLowerCase().match(/[a-z]+(?:['’-][a-z]+)*/g) ?? []
      if (tokens.length === 0) return

      const sourcePaper = formatPaperTitle(year, month, setNo, level)
      const goodExample =
        isSentence && textEn.trim().length >= 30 && textEn.trim().length <= 170
      const exampleRec: ExampleRecord | null = goodExample
        ? {
            textEn: textEn.trim(),
            textZh: textZh?.trim() || undefined,
            sourcePaper,
            level
          }
        : null

      for (let i = 0; i < tokens.length; i++) {
        const raw = tokens[i]!.replace(/’/g, "'")
        const base = Object.prototype.hasOwnProperty.call(dict.entries, raw)
          ? raw
          : dict.lemmas[raw]
        if (base && Object.prototype.hasOwnProperty.call(dict.entries, base)) {
          wordFreqAll.set(base, (wordFreqAll.get(base) ?? 0) + 1)
          if (level === 'CET4') {
            wordFreqCet4.set(base, (wordFreqCet4.get(base) ?? 0) + 1)
          } else {
            wordFreqCet6.set(base, (wordFreqCet6.get(base) ?? 0) + 1)
          }
          if (exampleRec) {
            considerExample(wordExamplesAll, base, exampleRec)
            if (level === 'CET4') considerExample(wordExamplesCet4, base, exampleRec)
            else considerExample(wordExamplesCet6, base, exampleRec)
          }
        }

        if (i + 1 < tokens.length) {
          const p2 = `${raw} ${tokens[i + 1]!.replace(/’/g, "'")}`
          if (phraseSet.has(p2) && !STOP_PHRASES.has(p2)) {
            phraseFreq.set(p2, (phraseFreq.get(p2) ?? 0) + 1)
            if (exampleRec) considerExample(phraseExamples, p2, exampleRec)
          }
        }
        if (i + 2 < tokens.length) {
          const p3 = `${raw} ${tokens[i + 1]!.replace(/’/g, "'")} ${tokens[i + 2]!.replace(/’/g, "'")}`
          if (phraseSet.has(p3) && !STOP_PHRASES.has(p3)) {
            phraseFreq.set(p3, (phraseFreq.get(p3) ?? 0) + 1)
            if (exampleRec) considerExample(phraseExamples, p3, exampleRec)
          }
        }
      }
    }

    for (const r of transcriptRows) {
      processText(r.textEn, r.textZh, r.year, r.month, r.setNo, r.level, true)
    }
    for (const r of optionRows) {
      processText(r.textEn, null, r.year, r.month, r.setNo, r.level, false)
    }
  } finally {
    db.close()
  }

  return {
    wordFreqAll,
    wordFreqCet4,
    wordFreqCet6,
    phraseFreq,
    wordExamplesCet4,
    wordExamplesCet6,
    wordExamplesAll,
    phraseExamples
  }
}

async function main(): Promise<void> {
  if (!existsSync(DICT_PATH)) {
    throw new Error(`找不到离线词典：${DICT_PATH}`)
  }

  const dict = JSON.parse(readFileSync(DICT_PATH, 'utf8')) as CoreDictPayload
  const corpus = collectExamCorpus(dict)
  const supSentences = await loadSupplementalSentences()

  // 1. 收集 CET-4 核心词：dict-core 'cet4' 词条 + 在 CET-4 真题中实际考过的实词（剔除极基础停用词）
  const cet4CandidateSet = new Set<string>()
  for (const [w, tuple] of Object.entries(dict.entries)) {
    if (tuple[2] === 'cet4' && !w.includes(' ') && /^[a-z]{3,24}$/.test(w) && !STOP_WORDS.has(w)) {
      cet4CandidateSet.add(w)
    }
  }
  for (const [w, freq] of corpus.wordFreqCet4.entries()) {
    const tuple = dict.entries[w]
    if (!tuple || w.includes(' ') || !/^[a-z]{3,24}$/.test(w) || STOP_WORDS.has(w)) continue
    if (tuple[2] === 'cet4' || tuple[2] === 'cet6' || (tuple[2] === 'basic' && freq >= 2)) {
      cet4CandidateSet.add(w)
    }
  }

  const buildWordItem = (
    word: string,
    freq: number,
    fallbackDef: string,
    primaryExample?: ExampleRecord,
    fallbackExample?: ExampleRecord
  ): WordbookWordItem | null => {
    const tuple = dict.entries[word]
    const sup = supSentences.get(word)
    const rawDef = tuple?.[1] || fallbackDef
    if (!rawDef) return null
    const definition = cleanDefinition(rawDef)
    const phonetic = tuple?.[0] || sup?.phonetic || ''
    const ex = primaryExample ?? fallbackExample
    return {
      word,
      phonetic,
      pos: extractPos(definition),
      definition,
      examFreq: freq,
      isHighFreq: freq >= 3,
      ...(ex
        ? {
            exampleEn: ex.textEn,
            ...(ex.textZh ? { exampleZh: ex.textZh } : {}),
            sourcePaper: ex.sourcePaper
          }
        : sup?.exampleEn
          ? {
              exampleEn: sup.exampleEn,
              ...(sup.exampleZh ? { exampleZh: sup.exampleZh } : {}),
              sourcePaper: 'CET-6 考纲例句'
            }
          : {})
    }
  }

  const cet4Words: WordbookWordItem[] = []
  for (const w of cet4CandidateSet) {
    const freq = corpus.wordFreqCet4.get(w) ?? 0
    const item = buildWordItem(
      w,
      freq,
      '',
      corpus.wordExamplesCet4.get(w),
      corpus.wordExamplesAll.get(w)
    )
    if (item) cet4Words.push(item)
  }
  cet4Words.sort((a, b) => b.examFreq - a.examFreq || a.word.localeCompare(b.word))

  // 2. 收集 CET-6 核心词：_bank_4-CET6-顺序.json + _bank_4_六级-乱序.txt + dict-core 'cet6'
  const cet6FallbackDefs = new Map<string, string>()
  if (existsSync(CET6_BANK_JSON)) {
    const arr = JSON.parse(readFileSync(CET6_BANK_JSON, 'utf8')) as Array<{
      word?: string
      translations?: Array<{ translation?: string; type?: string }>
    }>
    for (const entry of arr) {
      const w = (entry.word ?? '').toLowerCase().trim()
      if (!w || !/^[a-z]{3,24}$/.test(w) || STOP_WORDS.has(w)) continue
      const def = (entry.translations ?? [])
        .map((t) => `${t.type ? `${t.type}. ` : ''}${t.translation ?? ''}`.trim())
        .filter(Boolean)
        .slice(0, 2)
        .join('；')
      if (def) cet6FallbackDefs.set(w, def)
    }
  }
  if (existsSync(CET6_BANK_TXT)) {
    for (const line of readFileSync(CET6_BANK_TXT, 'utf8').split(/\r?\n/)) {
      const [wRaw, defRaw] = line.split('\t')
      const w = (wRaw ?? '').toLowerCase().trim()
      if (!w || !/^[a-z]{3,24}$/.test(w) || STOP_WORDS.has(w)) continue
      if (defRaw?.trim() && !cet6FallbackDefs.has(w)) {
        cet6FallbackDefs.set(w, defRaw.trim())
      }
    }
  }

  const cet6CandidateSet = new Set<string>(cet6FallbackDefs.keys())
  for (const [w, tuple] of Object.entries(dict.entries)) {
    if (tuple[2] === 'cet6' && !w.includes(' ') && /^[a-z]{3,24}$/.test(w) && !STOP_WORDS.has(w)) {
      cet6CandidateSet.add(w)
    }
  }

  const cet6Words: WordbookWordItem[] = []
  for (const w of cet6CandidateSet) {
    // 剔除纯基础词汇，保留真正六级考纲/真题高频词
    const dictTuple = dict.entries[w]
    const freq6 = corpus.wordFreqCet6.get(w) ?? 0
    if (dictTuple?.[2] === 'basic' && freq6 === 0) continue
    const item = buildWordItem(
      w,
      freq6,
      cet6FallbackDefs.get(w) ?? '',
      corpus.wordExamplesCet6.get(w),
      corpus.wordExamplesAll.get(w)
    )
    if (item) cet6Words.push(item)
  }
  cet6Words.sort((a, b) => b.examFreq - a.examFreq || a.word.localeCompare(b.word))

  // 3. 收集四六级真题高频短语（仅收真题语料出现过且非停用短语，按真题考频降序，最多取前 1500 条）
  const phraseWords: WordbookWordItem[] = []
  const sortedPhrases = Array.from(corpus.phraseFreq.entries()).sort((a, b) => b[1] - a[1])
  for (const [phrase, freq] of sortedPhrases) {
    if (phraseWords.length >= 1500) break
    const tuple = dict.entries[phrase]
    if (!tuple) continue
    const ex = corpus.phraseExamples.get(phrase)
    phraseWords.push({
      word: phrase,
      phonetic: tuple[0] || '',
      pos: 'phr.',
      definition: cleanDefinition(tuple[1]),
      examFreq: freq,
      isHighFreq: freq >= 3,
      ...(ex
        ? {
            exampleEn: ex.textEn,
            ...(ex.textZh ? { exampleZh: ex.textZh } : {}),
            sourcePaper: ex.sourcePaper
          }
        : {})
    })
  }

  const payload = {
    version: 1,
    generatedAt: new Date().toISOString(),
    books: [
      {
        id: 'cet4_core',
        title: 'CET-4 四级考纲核心词书',
        subtitle: '按近 10 年四级真题考频降序排列，内置真题原句双语语境',
        level: 'CET4',
        totalWords: cet4Words.length
      },
      {
        id: 'cet6_core',
        title: 'CET-6 六级考纲核心词书',
        subtitle: '覆盖六级核心考纲词，按真题实考频次排序并绑定真题例句',
        level: 'CET6',
        totalWords: cet6Words.length
      },
      {
        id: 'cet_phrases',
        title: '四六级真题高频短语与固定搭配',
        subtitle: '精选听力与选项高频动词短语、介词搭配与惯用表达',
        level: 'ALL',
        totalWords: phraseWords.length
      }
    ],
    entries: {
      cet4_core: cet4Words,
      cet6_core: cet6Words,
      cet_phrases: phraseWords
    }
  }

  const serialized = JSON.stringify(payload)
  writeFileSync(OUT_PATH, serialized, 'utf8')
  const mb = (statSync(OUT_PATH).size / 1024 / 1024).toFixed(2)
  console.log(
    `[build-wordbooks] 成功生成 ${OUT_PATH} (${mb} MB) | cet4_core=${cet4Words.length}, cet6_core=${cet6Words.length}, cet_phrases=${phraseWords.length}`
  )
}

main().catch((err) => {
  console.error('[build-wordbooks] 失败：', err)
  process.exit(1)
})
