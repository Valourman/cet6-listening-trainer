#!/usr/bin/env tsx
/**
 * 构建四六级离线考纲词书产物 `resources/wordbooks.json`（version: 2）。
 *
 * 数据源：
 * 1. .tmp/syllabus/cet-syllabus.json（2016 修订版四六级官方考纲规范化主清单）
 * 2. resources/dict-core.json（离线词典音标、释义与词形还原映射）
 * 3. resources/seed.db（近 10 年 CET-4/6 听力真题 transcripts / questions.stem / options）
 * 4. resources/reading-bank.json（79 套 CET-4/6 阅读真题 paragraphs / wordBank / questions / options）
 * 5. D:\MCLDownload\cet6_writing_translation_guide\cet6_vocabulary\raw\cet6_sentence.jsonl（可选双语例句与音标兜底）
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

interface SyllabusWordEntry {
  word: string
  phonetic?: string
  pos?: string
  definition?: string
  exampleEn?: string
  exampleZh?: string
  isBasicCore?: boolean
  isStarred?: boolean
}

interface SyllabusPhraseEntry {
  phrase: string
  definition: string
  level: 'cet4' | 'cet6' | 'all'
}

interface SyllabusPayload {
  generatedAt: string
  sources: Record<string, number>
  basicWords: string[]
  cet4: Record<string, SyllabusWordEntry>
  cet6: Record<string, SyllabusWordEntry>
  phrases: Record<string, SyllabusPhraseEntry>
}

interface ReadingParagraph {
  label?: string
  textEn: string
}

interface ReadingOption {
  label: string
  content: string
  contentZh?: string
}

interface ReadingQuestion {
  qNo: number
  stem: string
  options?: ReadingOption[]
}

interface ReadingPassage {
  sectionCode: string
  passageType: string
  paragraphs: ReadingParagraph[]
  wordBank?: Array<{ label: string; word: string }>
  questions: ReadingQuestion[]
}

interface ReadingPaper {
  level: 'CET4' | 'CET6'
  year: number
  month: number
  setNo: number
  title: string
  passages: ReadingPassage[]
}

interface ReadingBankPayload {
  papers: ReadingPaper[]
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
  level: 'CET4' | 'CET6'
  kind: 'listening' | 'reading'
  score: number
}

interface SupplementalWordInfo {
  phonetic?: string
  pos?: string
  definition?: string
  exampleEn?: string
  exampleZh?: string
}

const ROOT = resolve(__dirname, '..')
const SYLLABUS_PATH = join(ROOT, '.tmp', 'syllabus', 'cet-syllabus.json')
const DICT_PATH = join(ROOT, 'resources', 'dict-core.json')
const SEED_DB_PATH = join(ROOT, 'resources', 'seed.db')
const READING_BANK_PATH = join(ROOT, 'resources', 'reading-bank.json')
const CET6_SENTENCE_JSONL =
  'D:\\MCLDownload\\cet6_writing_translation_guide\\cet6_vocabulary\\raw\\cet6_sentence.jsonl'
const OUT_PATH = join(ROOT, 'resources', 'wordbooks.json')

const BOILERPLATE_RE =
  /directions|college english test|listening comprehension|in this section, you will hear|mark the corresponding letter|answer sheet|line through|end of section|you will hear|now let us begin|questions \d+ to \d+|after you hear a question|choose the best answer|draw a single line|you are required to|you should decide on the best choice/i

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
  'done', 'even', 'then', 'once', 'both', 'each', 'same', 'last', 'next', 'home', 'before',
  'between', 'because', 'against', 'another', 'around', 'during', 'always', 'anything',
  'something', 'nothing', 'everything', 'someone', 'everyone', 'anyone', 'however',
  'although', 'though', 'whether', 'without', 'within', 'among', 'people', 'number',
  'woman', 'women', 'child', 'children', 'student', 'students', 'question', 'questions',
  'passage', 'speakers', 'conversation', 'following', 'according',
  // 极基础功能/小学初中高频词双保险剔除
  'food', 'may', 'why', 'lot', 'help', 'big', 'school', 'work', 'job',
  'hard', 'feel', 'end', 'start', 'set', 'body'
])

const VALID_WORD_RE = /^[a-z]{2,24}(?:-[a-z]{2,12})*$/

const STOP_PHRASES = new Set([
  'to be', 'in this', 'to do', 'of the', 'in the', 'on the', 'at the', 'for the', 'and the',
  'to the', 'with the', 'from the', 'by the', 'into the', 'about the', 'as the', 'that the',
  'a single', 'say about', 'line through', 'answer sheet', 'this section', 'each question',
  'is not', 'are not', 'was not', 'were not', 'do not', 'did not', 'does not', 'will not',
  'have to', 'has to', 'had to', 'going to', 'want to', 'need to', 'used to', 'ought to',
  'more than', 'such as', 'as well', 'the same', 'a lot', 'the world', 'one of', 'has been',
  'there are', 'have been', 'there is', 'had been', 'he is', 'she is', 'it is', 'they are',
  'we are', 'you are', 'all the', 'lot of', 'news report', 'most of', 'some of', 'many of',
  'part of', 'kind of', 'sort of', 'type of', 'number of', 'way of', 'end of', 'out of',
  'this is', 'that is', 'what is', 'which is', 'who is', 'in a', 'on a', 'at a', 'for a',
  'with a', 'as a', 'by a', 'from a', 'to a', 'of a', 'it was', 'there was', 'there were',
  'new york', 'only once', 'do in', 'and more', 'and then', 'and even', 'and how', 'and so',
  'but also', 'of all', 'in one', 'for all', 'last name', 'last year', 'more time', 'first time',
  'better than', 'less than', 'much more', 'even more', 'far more', 'much as', 'just as'
])

const BAD_PHRASE_PATTERNS: RegExp[] = [
  /^(?:he|she|it|they|we|you|i|there|here|this|that|these|those|who|what|which)\s+(?:is|are|was|were|am|be|been|has|have|had|do|does|did|will|would|can|could|may|might|must|shall|should)$/,
  /^(?:has|have|had|will|would|can|could|may|might|must|shall|should)\s+been$/,
  /^(?:the|a|an|all|some|any|each|every|this|that)\s+(?:same|world|other|lot|one|two|man|men|woman|women|day|time|way|year|people|thing|things|section|question|answer|following)$/,
  /^(?:in|on|at|of|for|to|with|by|from|into|about|as)\s+(?:the|a|an|this|that|these|those|it|them|us|him|her|all|one|two|three|both|each|some|any|many|most|more|less)$/,
  /^(?:and|or|but)\s+(?:more|then|even|how|so|also|yet|still|now|here|there|not)$/,
  /^(?:many|most|some|other|young|old|more|few|several|all|both|two|three)\s+people$/,
  /^(?:how|so|too|as|very)\s+(?:much|many|long|far|often|soon|can|do|did|will|are|is|was|were)$/,
  /^(?:can|could|may|might|must|will|would|should|do|does|did)\s+(?:do|be|have|get|make|go|see|say|know|think|take|want|need|use)$/,
  /^(?:only|just|even|far|much|less|more|better|worse)\s+(?:once|twice|more|less|than|as)$/
]

const POS_NORMALIZE_MAP: Record<string, string> = {
  n: 'n.',
  pl: 'n.',
  v: 'v.',
  vt: 'v.',
  vi: 'v.',
  aux: 'v.',
  vbl: 'v.',
  adj: 'adj.',
  a: 'adj.',
  adv: 'adv.',
  ad: 'adv.',
  prep: 'prep.',
  conj: 'conj.',
  pron: 'pron.',
  num: 'num.',
  art: 'art.',
  int: 'int.',
  interj: 'int.',
  phr: 'phr.'
}

function normalizePosToken(raw?: string): string {
  if (!raw) return ''
  const cleaned = raw.toLowerCase().trim().replace(/\.+$/, '')
  if (POS_NORMALIZE_MAP[cleaned]) return POS_NORMALIZE_MAP[cleaned]!
  const m = cleaned.match(/\b(vt|vi|aux|vbl|adj|adv|prep|conj|pron|num|art|interj|int|phr|pl|ad|n|v|a)\b/)
  return m ? (POS_NORMALIZE_MAP[m[1]!] ?? '') : ''
}

function extractPos(definition: string, fallbackPos?: string): string {
  const m = definition.match(
    /(?:^|[\s;；,，/（(&[])(vt|vi|aux|vbl|adj|adv|prep|conj|pron|num|art|interj|int|phr|pl|ad|n|v|a)\./i
  )
  if (m) {
    const mapped = POS_NORMALIZE_MAP[m[1]!.toLowerCase()]
    if (mapped) return mapped
  }

  const noDotHead = definition.match(
    /^(vt|vi|aux|vbl|adj|adv|prep|conj|pron|num|art|interj|int|phr|pl|ad|n|v|a)(?=[\s/\u4e00-\u9fff])/i
  )
  if (noDotHead) {
    const mapped = POS_NORMALIZE_MAP[noDotHead[1]!.toLowerCase()]
    if (mapped) return mapped
  }

  const fb = normalizePosToken(fallbackPos)
  if (fb) return fb

  return 'other'
}

function normalizePhonetic(raw?: string): string {
  if (!raw) return ''
  const cleaned = raw
    .trim()
    .replace(/^[[/]+|[\]/]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  return cleaned ? `/${cleaned}/` : ''
}

function cleanDefinition(def: string): string {
  const s = def.replace(/\s+/g, ' ').trim()
  if (s.length <= 100) return s
  return s.slice(0, 98).replace(/[；;，,、\s]+$/, '') + '…'
}

function formatListeningPaperTitle(year: number, month: number, setNo: number, level: string): string {
  const m = String(month).padStart(2, '0')
  return `${year}年${m}月 ${level} 第${setNo}套`
}

function formatReadingPaperTitle(year: number, month: number, setNo: number, level: string): string {
  const m = String(month).padStart(2, '0')
  return `${year}年${m}月 ${level} 第${setNo}套 阅读`
}

function isPhraseBlocked(phrase: string): boolean {
  const p = phrase.toLowerCase().trim()
  if (!p || !p.includes(' ')) return true
  if (STOP_PHRASES.has(p)) return true
  if (/[^a-z\s'-]/.test(p)) return true
  const words = p.split(/\s+/).filter(Boolean)
  if (words.length < 2 || words.length > 4) return true
  return BAD_PHRASE_PATTERNS.some((re) => re.test(p))
}

function scoreExample(
  kind: 'listening' | 'reading',
  textEn: string,
  textZh: string | undefined,
  year: number
): number {
  let score = kind === 'listening' ? 1000 : 500
  if (textZh) score += 400
  const len = textEn.length
  if (kind === 'listening') {
    if (len >= 40 && len <= 155) score += 200
    else if (len >= 30 && len <= 170) score += 50
  } else {
    if (len >= 40 && len <= 160) score += 200
  }
  score += Math.max(0, year - 2000)
  return score
}

function splitCleanReadingSentences(paragraph: string): string[] {
  const normalized = paragraph.replace(/\r?\n+/g, ' ').replace(/\s+/g, ' ').trim()
  if (!normalized) return []

  // 保护常见缩写与数字小数点，避免误切句
  const protectedText = normalized
    .replace(/\b(Mr|Mrs|Ms|Dr|Prof|Jr|Sr|St|No|Fig|Inc|Ltd|Co|vs|etc|e\.g|i\.e|a\.m|p\.m|Jan|Feb|Mar|Apr|Aug|Sept|Oct|Nov|Dec)\./gi, '$1<DOT>')
    .replace(/\b([A-Z])\.([A-Z])\./g, '$1<DOT>$2<DOT>')
    .replace(/(\d)\.(\d)/g, '$1<DOT>$2')

  const rawParts = protectedText.split(/(?<=[.!?]["”’']?)\s+(?=[A-Z“"‘'])/)
  const out: string[] = []

  for (const part of rawParts) {
    let s = part
      .replace(/<DOT>/g, '.')
      .replace(/^(?:\(\d+\)|\[\d+\]|[A-Z]\)|\d+\.)\s*/, '')
      .trim()

    if (!s) continue
    if (s.includes('{{') || s.includes('}}') || s.includes('__(') || s.includes(')__')) continue
    if (s.length < 40 || s.length > 160) continue
    if (BOILERPLATE_RE.test(s)) continue
    if (!/[.!?]["”’']?$/.test(s)) continue
    if (!/^[A-Z“"‘']/.test(s)) continue
    const wordCount = (s.match(/[A-Za-z]+/g) ?? []).length
    if (wordCount < 6) continue

    s = s.replace(/\s+/g, ' ')
    out.push(s)
  }

  return out
}

async function loadSupplementalSentences(
  phraseSet: Set<string>
): Promise<{
  wordInfo: Map<string, SupplementalWordInfo>
  phraseExamples: Map<string, { exampleEn: string; exampleZh: string }>
}> {
  const wordInfo = new Map<string, SupplementalWordInfo>()
  const phraseExamples = new Map<string, { exampleEn: string; exampleZh: string }>()
  if (!existsSync(CET6_SENTENCE_JSONL)) return { wordInfo, phraseExamples }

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
        translations?: Array<{ translation?: string; type?: string }>
        sentences?: Array<{
          sentence?: string
          translation?: string
          sContent?: string
          sCn?: string
        }>
      }
      const w = (obj.word ?? '').toLowerCase().trim()
      if (!w) continue

      const phonetic = normalizePhonetic(obj.us || obj.uk)
      const firstTrans = obj.translations?.[0]
      const pos = normalizePosToken(firstTrans?.type)
      const definition = (obj.translations ?? [])
        .map((t) => `${t.type ? `${t.type}. ` : ''}${t.translation ?? ''}`.trim())
        .filter(Boolean)
        .slice(0, 2)
        .join('；')

      const normalizedSents = (obj.sentences ?? [])
        .map((s) => ({
          en: (s.sentence ?? s.sContent ?? '').replace(/\s+/g, ' ').trim(),
          zh: (s.translation ?? s.sCn ?? '').replace(/\s+/g, ' ').trim()
        }))
        .filter((s) => s.en.length >= 25 && s.en.length <= 165 && s.zh.length > 0)

      const bestSent =
        normalizedSents.find((s) => s.en.length >= 40 && s.en.length <= 150) ?? normalizedSents[0]

      wordInfo.set(w, {
        ...(phonetic ? { phonetic } : {}),
        ...(pos ? { pos } : {}),
        ...(definition ? { definition } : {}),
        ...(bestSent ? { exampleEn: bestSent.en, exampleZh: bestSent.zh } : {})
      })

      // 顺便为未在真题命中例句的短语收集双语例句兜底
      for (const s of normalizedSents) {
        if (s.en.length < 35 || s.en.length > 155) continue
        const tokens = s.en.toLowerCase().match(/[a-z]+(?:['’-][a-z]+)*/g)
        if (!tokens || tokens.length < 2) continue
        for (let i = 0; i < tokens.length; i++) {
          const t0 = tokens[i]!.replace(/’/g, "'")
          for (let n = 2; n <= 4 && i + n <= tokens.length; n++) {
            const cand = tokens
              .slice(i, i + n)
              .map((t) => t.replace(/’/g, "'"))
              .join(' ')
            if (cand !== t0 && phraseSet.has(cand) && !phraseExamples.has(cand)) {
              phraseExamples.set(cand, { exampleEn: s.en, exampleZh: s.zh })
            }
          }
        }
      }
    } catch {
      // 忽略畸形行
    }
  }

  return { wordInfo, phraseExamples }
}

function resolveWordBase(
  raw: string,
  dict: CoreDictPayload,
  syllabusWordSet: Set<string>
): string | null {
  if (raw === 'according') return null
  if (syllabusWordSet.has(raw)) return raw
  const lemma = dict.lemmas[raw]
  if (lemma && (syllabusWordSet.has(lemma) || Object.prototype.hasOwnProperty.call(dict.entries, lemma))) {
    return lemma
  }
  if (Object.prototype.hasOwnProperty.call(dict.entries, raw)) return raw
  return null
}

function collectAllExamCorpus(
  dict: CoreDictPayload,
  syllabusWordSet: Set<string>,
  phraseSet: Set<string>
) {
  const wordFreqAll = new Map<string, number>()
  const wordFreqCet4 = new Map<string, number>()
  const wordFreqCet6 = new Map<string, number>()
  const phraseFreq = new Map<string, number>()

  const wordExamplesCet4 = new Map<string, ExampleRecord>()
  const wordExamplesCet6 = new Map<string, ExampleRecord>()
  const wordExamplesAll = new Map<string, ExampleRecord>()
  const phraseExamples = new Map<string, ExampleRecord>()

  const considerExample = (
    targetMap: Map<string, ExampleRecord>,
    key: string,
    rec: ExampleRecord
  ): void => {
    const prev = targetMap.get(key)
    if (!prev || rec.score > prev.score) {
      targetMap.set(key, rec)
    }
  }

  const processText = (
    textEn: string,
    textZh: string | undefined,
    year: number,
    sourcePaper: string,
    level: 'CET4' | 'CET6',
    kind: 'listening' | 'reading',
    allowAsExample: boolean
  ): void => {
    const cleaned = textEn.replace(/\{\{\d+\}\}/g, ' ').replace(/__\(\d+\)__/g, ' ').trim()
    if (!cleaned || BOILERPLATE_RE.test(cleaned)) return
    const tokens = cleaned.toLowerCase().match(/[a-z]+(?:['’-][a-z]+)*/g)
    if (!tokens || tokens.length === 0) return

    let exampleRec: ExampleRecord | null = null
    if (allowAsExample) {
      const trimmed = cleaned.replace(/\s+/g, ' ')
      const validLen =
        kind === 'listening'
          ? trimmed.length >= 30 && trimmed.length <= 170
          : trimmed.length >= 40 && trimmed.length <= 160
      if (validLen) {
        exampleRec = {
          textEn: trimmed,
          ...(textZh ? { textZh } : {}),
          sourcePaper,
          level,
          kind,
          score: scoreExample(kind, trimmed, textZh, year)
        }
      }
    }

    for (let i = 0; i < tokens.length; i++) {
      const raw = tokens[i]!.replace(/’/g, "'")
      const base = resolveWordBase(raw, dict, syllabusWordSet)
      if (base) {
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

      for (let n = 2; n <= 4 && i + n <= tokens.length; n++) {
        const phrase = tokens
          .slice(i, i + n)
          .map((t) => t.replace(/’/g, "'"))
          .join(' ')
        if (phraseSet.has(phrase)) {
          phraseFreq.set(phrase, (phraseFreq.get(phrase) ?? 0) + 1)
          if (exampleRec) considerExample(phraseExamples, phrase, exampleRec)
        }
      }
    }
  }

  // 1. 听力真题（resources/seed.db）
  if (existsSync(SEED_DB_PATH)) {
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
        level: 'CET4' | 'CET6'
      }>

      const stemRows = db
        .prepare(
          `SELECT q.stem AS textEn, p.year, p.month, p.set_no AS setNo, p.level
             FROM questions q
             JOIN papers p ON p.id = q.paper_id
            WHERE q.stem IS NOT NULL AND q.stem != ''
            ORDER BY p.year DESC, p.month DESC, p.set_no ASC`
        )
        .all() as Array<{
        textEn: string
        year: number
        month: number
        setNo: number
        level: 'CET4' | 'CET6'
      }>

      const optionRows = db
        .prepare(
          `SELECT o.content AS textEn, p.year, p.month, p.set_no AS setNo, p.level
             FROM options o
             JOIN questions q ON q.id = o.question_id
             JOIN papers p ON p.id = q.paper_id
            ORDER BY p.year DESC, p.month DESC, p.set_no ASC`
        )
        .all() as Array<{
        textEn: string
        year: number
        month: number
        setNo: number
        level: 'CET4' | 'CET6'
      }>

      for (const r of transcriptRows) {
        const paperTitle = formatListeningPaperTitle(r.year, r.month, r.setNo, r.level)
        processText(
          r.textEn,
          r.textZh?.trim() || undefined,
          r.year,
          paperTitle,
          r.level,
          'listening',
          true
        )
      }
      for (const r of stemRows) {
        const paperTitle = formatListeningPaperTitle(r.year, r.month, r.setNo, r.level)
        processText(r.textEn, undefined, r.year, paperTitle, r.level, 'listening', false)
      }
      for (const r of optionRows) {
        const paperTitle = formatListeningPaperTitle(r.year, r.month, r.setNo, r.level)
        processText(r.textEn, undefined, r.year, paperTitle, r.level, 'listening', false)
      }
    } finally {
      db.close()
    }
  }

  // 2. 阅读真题（resources/reading-bank.json）
  if (existsSync(READING_BANK_PATH)) {
    const rb = JSON.parse(readFileSync(READING_BANK_PATH, 'utf8')) as ReadingBankPayload
    const sortedPapers = [...(rb.papers ?? [])].sort(
      (a, b) => b.year - a.year || b.month - a.month || a.setNo - b.setNo
    )

    for (const paper of sortedPapers) {
      const paperTitle = formatReadingPaperTitle(paper.year, paper.month, paper.setNo, paper.level)
      for (const passage of paper.passages ?? []) {
        for (const para of passage.paragraphs ?? []) {
          if (!para.textEn) continue
          // 全段统计词频（不直接整段当例句）
          processText(para.textEn, undefined, paper.year, paperTitle, paper.level, 'reading', false)

          // 切分干净单句绑定阅读例句（不重复累加词频，仅更新例句池）
          const sentences = splitCleanReadingSentences(para.textEn)
          for (const sent of sentences) {
            const tokens = sent.toLowerCase().match(/[a-z]+(?:['’-][a-z]+)*/g)
            if (!tokens || tokens.length === 0) continue
            const rec: ExampleRecord = {
              textEn: sent,
              sourcePaper: paperTitle,
              level: paper.level,
              kind: 'reading',
              score: scoreExample('reading', sent, undefined, paper.year)
            }
            for (let i = 0; i < tokens.length; i++) {
              const raw = tokens[i]!.replace(/’/g, "'")
              const base = resolveWordBase(raw, dict, syllabusWordSet)
              if (base) {
                considerExample(wordExamplesAll, base, rec)
                if (paper.level === 'CET4') considerExample(wordExamplesCet4, base, rec)
                else considerExample(wordExamplesCet6, base, rec)
              }
              for (let n = 2; n <= 4 && i + n <= tokens.length; n++) {
                const phrase = tokens
                  .slice(i, i + n)
                  .map((t) => t.replace(/’/g, "'"))
                  .join(' ')
                if (phraseSet.has(phrase)) {
                  considerExample(phraseExamples, phrase, rec)
                }
              }
            }
          }
        }

        for (const wb of passage.wordBank ?? []) {
          if (wb.word) {
            processText(wb.word, undefined, paper.year, paperTitle, paper.level, 'reading', false)
          }
        }

        for (const q of passage.questions ?? []) {
          if (q.stem) {
            processText(q.stem, undefined, paper.year, paperTitle, paper.level, 'reading', false)
          }
          for (const opt of q.options ?? []) {
            if (opt.content) {
              processText(
                opt.content,
                undefined,
                paper.year,
                paperTitle,
                paper.level,
                'reading',
                false
              )
            }
          }
        }
      }
    }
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

function buildWordItem(
  word: string,
  freq: number,
  dict: CoreDictPayload,
  syllabusEntry: SyllabusWordEntry,
  sup: SupplementalWordInfo | undefined,
  primaryExample: ExampleRecord | undefined,
  fallbackExample: ExampleRecord | undefined,
  bookKind: 'cet4' | 'cet6'
): WordbookWordItem | null {
  const tuple = dict.entries[word]
  const rawDef = tuple?.[1] || syllabusEntry.definition || sup?.definition || ''
  const definition = cleanDefinition(rawDef)
  if (!definition) return null

  const phonetic =
    normalizePhonetic(tuple?.[0]) ||
    normalizePhonetic(syllabusEntry.phonetic) ||
    sup?.phonetic ||
    ''

  const pos = extractPos(definition, syllabusEntry.pos || sup?.pos)

  const ex = primaryExample ?? fallbackExample
  let exampleFields: { exampleEn?: string; exampleZh?: string; sourcePaper?: string } = {}
  if (ex) {
    exampleFields = {
      exampleEn: ex.textEn,
      ...(ex.textZh ? { exampleZh: ex.textZh } : {}),
      sourcePaper: ex.sourcePaper
    }
  } else if (bookKind === 'cet4' && syllabusEntry.exampleEn) {
    exampleFields = {
      exampleEn: syllabusEntry.exampleEn.trim(),
      ...(syllabusEntry.exampleZh ? { exampleZh: syllabusEntry.exampleZh.trim() } : {}),
      sourcePaper: 'CET-4 考纲例句'
    }
  } else if (sup?.exampleEn) {
    exampleFields = {
      exampleEn: sup.exampleEn,
      ...(sup.exampleZh ? { exampleZh: sup.exampleZh } : {}),
      sourcePaper: 'CET-6 考纲例句'
    }
  } else if (syllabusEntry.exampleEn) {
    exampleFields = {
      exampleEn: syllabusEntry.exampleEn.trim(),
      ...(syllabusEntry.exampleZh ? { exampleZh: syllabusEntry.exampleZh.trim() } : {}),
      sourcePaper: bookKind === 'cet4' ? 'CET-4 考纲例句' : 'CET-6 考纲例句'
    }
  }

  return {
    word,
    phonetic,
    pos,
    definition,
    examFreq: freq,
    isHighFreq: freq >= 3,
    ...exampleFields
  }
}

async function main(): Promise<void> {
  if (!existsSync(SYLLABUS_PATH)) {
    throw new Error(`找不到考纲主清单：${SYLLABUS_PATH}`)
  }
  if (!existsSync(DICT_PATH)) {
    throw new Error(`找不到离线词典：${DICT_PATH}`)
  }

  const syllabus = JSON.parse(readFileSync(SYLLABUS_PATH, 'utf8')) as SyllabusPayload
  const dict = JSON.parse(readFileSync(DICT_PATH, 'utf8')) as CoreDictPayload

  const basicWordsSet = new Set<string>(
    (syllabus.basicWords ?? []).map((w) => w.toLowerCase().trim()).filter(Boolean)
  )
  const syllabusWordSet = new Set<string>([
    ...Object.keys(syllabus.cet4 ?? {}).map((w) => w.toLowerCase().trim()),
    ...Object.keys(syllabus.cet6 ?? {}).map((w) => w.toLowerCase().trim())
  ])

  const validPhraseEntries = new Map<string, SyllabusPhraseEntry>()
  for (const [k, v] of Object.entries(syllabus.phrases ?? {})) {
    const p = (v.phrase || k).toLowerCase().replace(/\s+/g, ' ').trim()
    const def = cleanDefinition(v.definition || dict.entries[p]?.[1] || '')
    if (!def || isPhraseBlocked(p)) continue
    if (!validPhraseEntries.has(p)) {
      validPhraseEntries.set(p, { ...v, phrase: p, definition: def })
    }
  }
  const phraseSet = new Set<string>(validPhraseEntries.keys())

  const corpus = collectAllExamCorpus(dict, syllabusWordSet, phraseSet)
  const sup = await loadSupplementalSentences(phraseSet)

  // 1. 构建 cet4_core：严格取自 syllabus.cet4，剔除 isBasicCore 与基础核心词，绝不混入六级星标专属词
  const cet4Words: WordbookWordItem[] = []
  const cet4WordSet = new Set<string>()
  for (const [rawKey, entry] of Object.entries(syllabus.cet4 ?? {})) {
    const w = (entry.word || rawKey).toLowerCase().trim()
    if (!w || !VALID_WORD_RE.test(w)) continue
    if (cet4WordSet.has(w)) continue
    if (entry.isBasicCore || basicWordsSet.has(w) || STOP_WORDS.has(w)) continue
    if (syllabus.cet6?.[w]?.isStarred) continue

    const freq = corpus.wordFreqCet4.get(w) ?? 0
    const item = buildWordItem(
      w,
      freq,
      dict,
      entry,
      sup.wordInfo.get(w),
      corpus.wordExamplesCet4.get(w),
      corpus.wordExamplesAll.get(w),
      'cet4'
    )
    if (item) {
      cet4WordSet.add(w)
      cet4Words.push(item)
    }
  }
  cet4Words.sort((a, b) => b.examFreq - a.examFreq || a.word.localeCompare(b.word))

  // 2. 构建 cet6_core：严格取自 syllabus.cet6，剔除 basicWords 与 cet4_core 已收词，100% 保留六级星标专属词及六级增量核心词
  const cet6Words: WordbookWordItem[] = []
  const cet6WordSet = new Set<string>()
  for (const [rawKey, entry] of Object.entries(syllabus.cet6 ?? {})) {
    const w = (entry.word || rawKey).toLowerCase().trim()
    if (!w || !VALID_WORD_RE.test(w)) continue
    if (cet6WordSet.has(w)) continue
    if (basicWordsSet.has(w) || STOP_WORDS.has(w)) continue
    if (cet4WordSet.has(w)) continue

    const freq = corpus.wordFreqCet6.get(w) ?? 0
    const item = buildWordItem(
      w,
      freq,
      dict,
      entry,
      sup.wordInfo.get(w),
      corpus.wordExamplesCet6.get(w),
      corpus.wordExamplesAll.get(w),
      'cet6'
    )
    if (item) {
      cet6WordSet.add(w)
      cet6Words.push(item)
    }
  }
  cet6Words.sort((a, b) => b.examFreq - a.examFreq || a.word.localeCompare(b.word))

  // 3. 构建 cet_phrases：严格取自 syllabus.phrases，结合全科听读真题考频降序排列，目标 1,200–1,500 条
  const allPhraseCandidates: WordbookWordItem[] = []
  for (const [phrase, entry] of validPhraseEntries.entries()) {
    const freq = corpus.phraseFreq.get(phrase) ?? 0
    const dictTuple = dict.entries[phrase]
    const def = cleanDefinition(entry.definition || dictTuple?.[1] || '')
    if (!def) continue

    const ex = corpus.phraseExamples.get(phrase)
    const supEx = sup.phraseExamples.get(phrase)
    allPhraseCandidates.push({
      word: phrase,
      phonetic: normalizePhonetic(dictTuple?.[0]),
      pos: 'phr.',
      definition: def,
      examFreq: freq,
      isHighFreq: freq >= 3,
      ...(ex
        ? {
            exampleEn: ex.textEn,
            ...(ex.textZh ? { exampleZh: ex.textZh } : {}),
            sourcePaper: ex.sourcePaper
          }
        : supEx
          ? {
              exampleEn: supEx.exampleEn,
              exampleZh: supEx.exampleZh,
              sourcePaper: entry.level === 'cet4' ? 'CET-4 考纲例句' : 'CET-6 考纲例句'
            }
          : {})
    })
  }
  allPhraseCandidates.sort(
    (a, b) =>
      b.examFreq - a.examFreq ||
      Number(Boolean(b.exampleEn)) - Number(Boolean(a.exampleEn)) ||
      a.word.localeCompare(b.word)
  )
  const phraseWords = allPhraseCandidates.slice(0, 1500)

  const payload = {
    version: 2,
    generatedAt: new Date().toISOString(),
    books: [
      {
        id: 'cet4_core',
        title: 'CET-4 四级考纲核心词书',
        subtitle: '依据 2016 修订版四级考纲，按听读真题考频降序排列并绑定真题例句',
        level: 'CET4',
        totalWords: cet4Words.length
      },
      {
        id: 'cet6_core',
        title: 'CET-6 六级考纲核心词书',
        subtitle: '依据 2016 修订版六级考纲增量与核心词，按听读真题考频排序并绑定例句',
        level: 'CET6',
        totalWords: cet6Words.length
      },
      {
        id: 'cet_phrases',
        title: '四六级考纲高频短语与固定搭配',
        subtitle: '精选考纲核心动词短语、介词搭配与固定表达，按听读真题考频排序',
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

  writeFileSync(OUT_PATH, JSON.stringify(payload), 'utf8')
  const mb = (statSync(OUT_PATH).size / 1024 / 1024).toFixed(2)
  console.log(
    `[build-wordbooks] 成功生成 ${OUT_PATH} (${mb} MB) | cet4_core=${cet4Words.length}, cet6_core=${cet6Words.length}, cet_phrases=${phraseWords.length}`
  )
}

main().catch((err) => {
  console.error('[build-wordbooks] 失败：', err)
  process.exit(1)
})
