import { getDb } from '../../db'
import { ipcFail } from '../../utils/errors'
import type {
  OptionScanWord,
  PaperOptionScanResult,
  QuestionOptionFocus,
  SectionCode,
  VocabLevel
} from '../../../shared/types/domain'
import { getDictData, lemmatizeWord, lookupWord } from './dict.service'

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'nor', 'so', 'yet', 'for', 'of', 'in', 'on', 'at', 'to',
  'by', 'with', 'from', 'into', 'onto', 'upon', 'out', 'off', 'over', 'under', 'above', 'below',
  'through', 'between', 'among', 'during', 'before', 'after', 'since', 'until', 'till', 'about',
  'around', 'near', 'against', 'without', 'within', 'across', 'along', 'behind', 'beside',
  'i', 'me', 'my', 'mine', 'myself', 'we', 'us', 'our', 'ours', 'ourselves',
  'you', 'your', 'yours', 'yourself', 'yourselves',
  'he', 'him', 'his', 'himself', 'she', 'her', 'hers', 'herself',
  'it', 'its', 'itself', 'they', 'them', 'their', 'theirs', 'themselves',
  'this', 'that', 'these', 'those', 'who', 'whom', 'whose', 'which', 'what', 'where', 'when',
  'why', 'how', 'whether', 'if', 'while', 'because', 'though', 'although', 'unless', 'as', 'than',
  'be', 'am', 'is', 'are', 'was', 'were', 'been', 'being',
  'have', 'has', 'had', 'having', 'do', 'does', 'did', 'doing', 'done',
  'can', 'could', 'will', 'would', 'shall', 'should', 'may', 'might', 'must',
  'not', 'no', 'yes', 'all', 'both', 'each', 'every', 'any', 'some', 'many', 'much', 'more',
  'most', 'few', 'little', 'less', 'least', 'other', 'another', 'such', 'same', 'own', 'only',
  'just', 'very', 'too', 'also', 'still', 'even', 'ever', 'never', 'always', 'often', 'sometimes',
  'here', 'there', 'now', 'then', 'well', 'quite', 'rather', 'almost', 'already', 'soon', 'once',
  'one', 'two', 'three', 'four', 'five', 'first', 'second', 'third', 'last', 'next', 'new', 'old',
  'good', 'bad', 'big', 'small', 'long', 'short', 'high', 'low', 'make', 'get', 'go', 'come',
  'take', 'give', 'put', 'keep', 'let', 'see', 'look', 'say', 'tell', 'ask', 'know', 'think',
  'want', 'need', 'use', 'find', 'work', 'way', 'time', 'day', 'year', 'people', 'person', 'man',
  'woman', 'men', 'women', 'child', 'children', 'thing', 'things', 'something', 'anything',
  'nothing', 'everything', 'someone', 'anyone', 'everyone', 'no one', 'nobody', 'everybody'
])

const LEVEL_PRIORITY: Record<VocabLevel, number> = {
  advanced: 5,
  cet6: 4,
  phrase: 3,
  cet4: 2,
  basic: 1
}

function toSection(raw: string): SectionCode {
  if (raw === 'A' || raw === 'B' || raw === 'C') return raw
  return 'A'
}

function tokenizeWords(text: string): string[] {
  return (text.match(/[A-Za-z]+(?:['’-][A-Za-z]+)*/g) ?? []).map((w) => w.replace(/’/g, "'"))
}

export function scanPaperOptions(paperId: number): PaperOptionScanResult {
  const db = getDb()

  const paperRow = db.prepare(`SELECT id FROM papers WHERE id = ?`).get(paperId) as
    | { id: number }
    | undefined
  if (!paperRow) {
    ipcFail('NOT_FOUND', `试卷 ${paperId} 不存在`)
  }

  // 安全铁律：只查 id, q_no, section，绝不查 answer_label
  const questionRows = db
    .prepare(`SELECT id, q_no, section FROM questions WHERE paper_id = ? ORDER BY q_no`)
    .all(paperId) as Array<{ id: number; q_no: number; section: string }>

  const optionRows = db
    .prepare(
      `SELECT o.question_id, o.label, o.content
         FROM options o
         JOIN questions q ON q.id = o.question_id
        WHERE q.paper_id = ?
        ORDER BY q.q_no, o.label`
    )
    .all(paperId) as Array<{ question_id: number; label: string; content: string }>

  const vocabRows = db
    .prepare(`SELECT word, srs_reps, srs_interval_days FROM vocab`)
    .all() as Array<{ word: string; srs_reps: number; srs_interval_days: number }>

  const vocabStatus = new Map<string, { mastered: boolean }>()
  for (const v of vocabRows) {
    const mastered = v.srs_reps >= 4 || v.srs_interval_days >= 21
    vocabStatus.set(v.word.toLowerCase(), { mastered })
  }

  const optionsByQ = new Map<number, Array<{ label: string; content: string }>>()
  for (const opt of optionRows) {
    const arr = optionsByQ.get(opt.question_id)
    if (arr) arr.push({ label: opt.label, content: opt.content })
    else optionsByQ.set(opt.question_id, [{ label: opt.label, content: opt.content }])
  }

  const dict = getDictData()
  const focusByQuestion: Record<number, QuestionOptionFocus> = {}

  interface Accumulator {
    word: string
    phonetic: string | null
    definition: string
    level: VocabLevel
    occurrences: number
    firstQuestionId: number
    firstQNo: number
    firstSection: SectionCode
    qNos: Set<number>
    sampleOption: string
  }

  const wordMap = new Map<string, Accumulator>()

  const recordHit = (
    matchedWord: string,
    phonetic: string | null,
    definition: string,
    level: VocabLevel,
    questionId: number,
    qNo: number,
    section: SectionCode,
    sampleOption: string
  ): void => {
    const key = matchedWord.toLowerCase()
    const existing = wordMap.get(key)
    if (existing) {
      existing.occurrences += 1
      existing.qNos.add(qNo)
      return
    }
    wordMap.set(key, {
      word: matchedWord,
      phonetic,
      definition,
      level,
      occurrences: 1,
      firstQuestionId: questionId,
      firstQNo: qNo,
      firstSection: section,
      qNos: new Set([qNo]),
      sampleOption
    })
  }

  for (const q of questionRows) {
    const section = toSection(q.section)
    const opts = optionsByQ.get(q.id) ?? []

    // 1. 计算同题 4 个选项的共有骨架词与各自差异焦点词
    const optionTokens: Array<{
      label: string
      rawLowers: string[]
      lemmas: string[]
    }> = []
    const lemmaOptionCount = new Map<string, number>()

    for (const opt of opts) {
      const tokens = tokenizeWords(opt.content)
      const rawLowers: string[] = []
      const lemmas: string[] = []
      const seenInOpt = new Set<string>()

      for (const tok of tokens) {
        const lower = tok.toLowerCase()
        const lemma = lemmatizeWord(lower, dict)
        rawLowers.push(lower)
        lemmas.push(lemma)
        if (!seenInOpt.has(lemma)) {
          seenInOpt.add(lemma)
          lemmaOptionCount.set(lemma, (lemmaOptionCount.get(lemma) ?? 0) + 1)
        }
      }
      optionTokens.push({ label: opt.label, rawLowers, lemmas })
    }

    const sharedSet = new Set<string>()
    for (const [lemma, cnt] of lemmaOptionCount.entries()) {
      if (cnt >= 3) {
        sharedSet.add(lemma)
      }
    }

    const focusByLabel: Record<string, string[]> = {}
    const sharedOutput = new Set<string>()

    for (const optItem of optionTokens) {
      const focusSet = new Set<string>()
      for (let i = 0; i < optItem.rawLowers.length; i++) {
        const raw = optItem.rawLowers[i]
        const lemma = optItem.lemmas[i]
        if (sharedSet.has(lemma)) {
          sharedOutput.add(raw)
          sharedOutput.add(lemma)
          continue
        }
        const optCount = lemmaOptionCount.get(lemma) ?? 0
        if (optCount <= 1 && !STOP_WORDS.has(raw) && !STOP_WORDS.has(lemma) && raw.length >= 3) {
          focusSet.add(raw)
        }
      }

      // 若 4 个选项彼此两两重复导致无独有词，放宽到 <=2 个选项出现的实词
      if (focusSet.size === 0) {
        for (let i = 0; i < optItem.rawLowers.length; i++) {
          const raw = optItem.rawLowers[i]
          const lemma = optItem.lemmas[i]
          const optCount = lemmaOptionCount.get(lemma) ?? 0
          if (optCount <= 2 && !STOP_WORDS.has(raw) && !STOP_WORDS.has(lemma) && raw.length >= 3) {
            focusSet.add(raw)
          }
        }
      }

      focusByLabel[optItem.label] = Array.from(focusSet)
    }

    focusByQuestion[q.id] = {
      questionId: q.id,
      qNo: q.q_no,
      section,
      sharedTokens: Array.from(sharedOutput),
      focusByLabel
    }

    // 2. 提取整卷/本节选项生词与短语
    for (const opt of opts) {
      const rawTokens = tokenizeWords(opt.content)
      const lowerTokens = rawTokens.map((t) => t.toLowerCase())

      // 2a. 扫描 2~3 词短语（仅收录命中词典 phrase 的真实短语）
      for (let i = 0; i < lowerTokens.length; i++) {
        for (const len of [3, 2]) {
          if (i + len > lowerTokens.length) continue
          const candidate = lowerTokens.slice(i, i + len).join(' ')
          const res = lookupWord(candidate)
          if (res.found && res.level === 'phrase' && res.definition) {
            recordHit(
              res.word,
              res.phonetic ?? null,
              res.definition,
              'phrase',
              q.id,
              q.q_no,
              section,
              opt.content
            )
          }
        }
      }

      // 2b. 扫描单词
      for (let i = 0; i < rawTokens.length; i++) {
        const lower = lowerTokens[i]
        if (lower.length < 3) continue
        if (STOP_WORDS.has(lower)) continue

        const res = lookupWord(lower)
        if (!res.found || !res.definition) continue
        const matchedLower = res.word.toLowerCase()
        if (STOP_WORDS.has(matchedLower)) continue

        recordHit(
          res.word,
          res.phonetic ?? null,
          res.definition,
          res.level ?? 'cet6',
          q.id,
          q.q_no,
          section,
          opt.content
        )
      }
    }
  }

  const words: OptionScanWord[] = Array.from(wordMap.values())
    .map((acc) => {
      const status = vocabStatus.get(acc.word.toLowerCase())
      return {
        word: acc.word,
        phonetic: acc.phonetic,
        definition: acc.definition,
        level: acc.level,
        occurrences: acc.occurrences,
        firstQuestionId: acc.firstQuestionId,
        firstQNo: acc.firstQNo,
        firstSection: acc.firstSection,
        qNos: Array.from(acc.qNos).sort((a, b) => a - b),
        sampleOption: acc.sampleOption,
        inVocab: Boolean(status),
        mastered: Boolean(status?.mastered)
      }
    })
    .sort((a, b) => {
      if (a.firstQNo !== b.firstQNo) return a.firstQNo - b.firstQNo
      const pa = LEVEL_PRIORITY[a.level] ?? 0
      const pb = LEVEL_PRIORITY[b.level] ?? 0
      if (pa !== pb) return pb - pa
      return b.occurrences - a.occurrences
    })

  return {
    paperId,
    words,
    focusByQuestion
  }
}
