import type Database from 'better-sqlite3'
import type {
  WordbookId,
  WordbookReviewInput,
  WordbookReviewResult,
  WordbookSessionResult,
  WordbookStartSessionInput,
  WordbookStatus,
  WordbookSummary,
  WordbookWordCard
} from '../../../shared/types/domain'
import { getDb } from '../index'
import { formatLocalDate, isoToLocalDate } from '../../../shared/date'
import { calculateSm2 } from '../../services/srs/sm2.service'
import {
  buildChoiceOptions,
  getWordbooksDataset,
  type WordbookRawEntry,
  type WordbooksDataset
} from '../../services/vocab/wordbook.service'
import { ipcFail } from '../../utils/errors'
import { clampInt } from '../../utils/numbers'

const DEFAULT_DAILY_NEW_LIMIT = 25

interface ProgressRow {
  book_id: string
  word: string
  status: string
  srs_ease: number
  srs_interval_days: number
  srs_reps: number
  srs_due_at: string | null
  last_reviewed_at: string | null
}

function normalizeDailyLimit(raw: string | null): number {
  const num = raw ? Number(raw) : DEFAULT_DAILY_NEW_LIMIT
  return clampInt(num, 5, 200, DEFAULT_DAILY_NEW_LIMIT)
}

function toStatus(raw: string): WordbookStatus {
  if (raw === 'mastered' || raw === 'familiar') return raw
  return 'learning'
}

const WORDBOOK_IDS: WordbookId[] = ['cet4_core', 'cet6_core', 'cet_phrases']

function toWordbookId(raw: string): WordbookId | null {
  return (WORDBOOK_IDS as string[]).includes(raw) ? (raw as WordbookId) : null
}

export interface WordbookRepository {
  listBooks(): WordbookSummary[]
  startSession(input: WordbookStartSessionInput): WordbookSessionResult
  submitBookReview(input: WordbookReviewInput): WordbookReviewResult
  markFamiliar(bookId: WordbookId, word: string): WordbookReviewResult
  /** 某词在各考纲词书中的进度（用于查词时展示词书徽章） */
  findProgressByWord(word: string): Array<{
    bookId: WordbookId
    status: WordbookStatus
    srsReps: number
    srsIntervalDays: number
  }>
  /** 个人生词本中已标记掌握的词（小写词形集合），供 startSession 跳过 */
  listMasteredWords(): Set<string>
}

export function createWordbookRepository(
  db: Database.Database,
  datasetProvider: () => WordbooksDataset = getWordbooksDataset,
  nowFn: () => Date = () => new Date()
): WordbookRepository {
  const getSettingStmt = db.prepare<[string], { value: string }>(
    `SELECT value FROM settings WHERE key = ?`
  )
  const listBookProgressStmt = db.prepare<[string], ProgressRow>(
    `SELECT book_id, word, status, srs_ease, srs_interval_days, srs_reps, srs_due_at, last_reviewed_at
       FROM wordbook_progress
      WHERE book_id = ?`
  )
  const getProgressStmt = db.prepare<[string, string], ProgressRow>(
    `SELECT book_id, word, status, srs_ease, srs_interval_days, srs_reps, srs_due_at, last_reviewed_at
       FROM wordbook_progress
      WHERE book_id = ? AND word = ?`
  )
  const upsertProgressStmt = db.prepare(
    `INSERT INTO wordbook_progress
       (book_id, word, status, srs_ease, srs_interval_days, srs_reps, srs_due_at, last_reviewed_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(book_id, word) DO UPDATE SET
       status = excluded.status,
       srs_ease = excluded.srs_ease,
       srs_interval_days = excluded.srs_interval_days,
       srs_reps = excluded.srs_reps,
       srs_due_at = excluded.srs_due_at,
       last_reviewed_at = excluded.last_reviewed_at`
  )
  const insertActivityStmt = db.prepare(
    `INSERT INTO activity_log (kind, paper_id, started_at, duration_ms)
     VALUES ('vocab', NULL, ?, ?)`
  )
  /**
   * 个人生词本里已掌握的词：与 vocab.repository 的判定口径一致
   * （srs_reps >= 4 或 srs_interval_days >= 21）。
   * 选新词时跳过它们，避免「生词本背熟了、考纲词书还在当新词推」。
   */
  const selectPersonalMasteredStmt = db.prepare<[], { word: string }>(
    `SELECT word FROM vocab WHERE srs_reps >= 4 OR srs_interval_days >= 21`
  )

  function getDailyNewLimit(): number {
    const row = getSettingStmt.get('vocab.dailyNewLimit')
    return normalizeDailyLimit(row?.value ?? null)
  }

  function buildBookSummary(
    bookId: WordbookId,
    dataset: WordbooksDataset,
    dailyNewLimit: number,
    now: Date
  ): { summary: WordbookSummary; progressMap: Map<string, ProgressRow>; entries: WordbookRawEntry[] } {
    const meta = dataset.books.find((b) => b.id === bookId)
    const entries = dataset.entries[bookId] ?? []
    if (!meta) {
      ipcFail('NOT_FOUND', `词书不存在：${bookId}`)
    }

    const rows = listBookProgressStmt.all(bookId)
    const progressMap = new Map<string, ProgressRow>()
    let learnedCount = 0
    let masteredCount = 0
    let familiarCount = 0
    let dueTodayCount = 0
    let learnedTodayCount = 0
    const nowIso = now.toISOString()
    const todayLocal = formatLocalDate(now)

    for (const r of rows) {
      progressMap.set(r.word, r)
      const st = toStatus(r.status)
      if (st === 'familiar') {
        familiarCount += 1
        learnedCount += 1
        continue
      }
      learnedCount += 1
      if (st === 'mastered') masteredCount += 1
      if (r.srs_due_at && r.srs_due_at <= nowIso) {
        dueTodayCount += 1
      }
      // 今日初次进入学习的词计入今日新学消耗（按本机本地自然日匹配）
      if (r.srs_reps <= 1 && isoToLocalDate(r.last_reviewed_at) === todayLocal) {
        learnedTodayCount += 1
      }
    }

    const remainingUnlearned = Math.max(0, entries.length - learnedCount)
    const remainingNewToday = Math.min(
      remainingUnlearned,
      Math.max(0, dailyNewLimit - learnedTodayCount)
    )

    return {
      summary: {
        id: meta.id,
        title: meta.title,
        subtitle: meta.subtitle,
        level: meta.level,
        totalWords: entries.length,
        learnedCount,
        masteredCount,
        familiarCount,
        dueTodayCount,
        remainingNewToday,
        dailyNewLimit
      },
      progressMap,
      entries
    }
  }

  function toWordCard(
    bookId: WordbookId,
    entry: WordbookRawEntry,
    progress: ProgressRow | undefined,
    includeChoices: boolean,
    allEntries: WordbookRawEntry[]
  ): WordbookWordCard {
    return {
      bookId,
      word: entry.word,
      phonetic: entry.phonetic,
      pos: entry.pos,
      definition: entry.definition,
      examFreq: entry.examFreq,
      isHighFreq: entry.isHighFreq,
      exampleEn: entry.exampleEn,
      exampleZh: entry.exampleZh,
      sourcePaper: entry.sourcePaper,
      status: progress ? toStatus(progress.status) : 'new',
      srsEase: progress?.srs_ease ?? 2.5,
      srsIntervalDays: progress?.srs_interval_days ?? 0,
      srsReps: progress?.srs_reps ?? 0,
      srsDueAt: progress?.srs_due_at ?? null,
      isNew: !progress,
      ...(includeChoices ? { choices: buildChoiceOptions(entry, allEntries) } : {})
    }
  }

  return {
    listBooks(): WordbookSummary[] {
      const dataset = datasetProvider()
      const dailyNewLimit = getDailyNewLimit()
      const now = nowFn()
      return dataset.books.map((b) => buildBookSummary(b.id, dataset, dailyNewLimit, now).summary)
    },

    startSession(input: WordbookStartSessionInput): WordbookSessionResult {
      const dataset = datasetProvider()
      const dailyNewLimit = getDailyNewLimit()
      const now = nowFn()
      const nowIso = now.toISOString()
      const { summary, progressMap, entries } = buildBookSummary(
        input.bookId,
        dataset,
        dailyNewLimit,
        now
      )

      const entryByWord = new Map<string, WordbookRawEntry>()
      for (const e of entries) entryByWord.set(e.word.toLowerCase(), e)

      const defaultLimit = Math.max(25, dailyNewLimit)
      const maxSession = clampInt(
        input.limit ?? defaultLimit,
        1,
        100,
        Math.min(100, defaultLimit)
      )
      const queue: WordbookWordCard[] = []
      const includeChoices = input.mode === 'choice'

      // 1. 到期复习词优先（按到期时间升序）
      const dueRows = Array.from(progressMap.values())
        .filter((r) => r.status !== 'familiar' && r.srs_due_at && r.srs_due_at <= nowIso)
        .sort((a, b) => (a.srs_due_at ?? '').localeCompare(b.srs_due_at ?? ''))

      for (const r of dueRows) {
        if (queue.length >= maxSession) break
        const entry = entryByWord.get(r.word.toLowerCase())
        if (!entry) continue
        queue.push(toWordCard(input.bookId, entry, r, includeChoices, entries))
      }

      // 2. 按真题考频降序补充新词（未超今日额度，或显式 extraNew=true 加练）
      const newQuota = input.extraNew
        ? Math.max(0, maxSession - queue.length)
        : Math.min(summary.remainingNewToday, Math.max(0, maxSession - queue.length))

      let addedNew = 0
      if (newQuota > 0) {
        const personallyMastered = new Set(
          selectPersonalMasteredStmt.all().map((r) => r.word.toLowerCase())
        )
        for (const entry of entries) {
          if (addedNew >= newQuota || queue.length >= maxSession) break
          if (progressMap.has(entry.word.toLowerCase())) continue
          if (personallyMastered.has(entry.word.toLowerCase())) continue
          queue.push(toWordCard(input.bookId, entry, undefined, includeChoices, entries))
          addedNew += 1
        }
      }

      return {
        book: summary,
        mode: input.mode,
        queue
      }
    },

    submitBookReview(input: WordbookReviewInput): WordbookReviewResult {
      const dataset = datasetProvider()
      const entries = dataset.entries[input.bookId]
      if (!entries) {
        ipcFail('NOT_FOUND', `词书不存在：${input.bookId}`)
      }
      const word = input.word.trim().toLowerCase()
      const exists = entries.some((e) => e.word.toLowerCase() === word)
      if (!exists) {
        ipcFail('NOT_FOUND', `词书 ${input.bookId} 中未找到单词：${input.word}`)
      }

      const existing = getProgressStmt.get(input.bookId, word)
      const now = nowFn()
      const nowIso = now.toISOString()

      const safeRating = clampInt(input.rating, 0, 5, 0)
      const next = calculateSm2(
        {
          reps: existing?.srs_reps ?? 0,
          intervalDays: existing?.srs_interval_days ?? 0,
          easeFactor: existing?.srs_ease ?? 2.5
        },
        safeRating,
        now
      )

      const status: WordbookStatus =
        next.reps >= 4 || next.intervalDays >= 21 ? 'mastered' : 'learning'
      const durationMs = clampInt(input.durationMs ?? 5000, 1000, 300_000, 5000)

      const tx = db.transaction(() => {
        upsertProgressStmt.run(
          input.bookId,
          word,
          status,
          next.easeFactor,
          next.intervalDays,
          next.reps,
          next.dueAt,
          nowIso
        )
        insertActivityStmt.run(nowIso, durationMs)
      })
      tx()

      return {
        bookId: input.bookId,
        word,
        status,
        srsEase: next.easeFactor,
        srsIntervalDays: next.intervalDays,
        srsReps: next.reps,
        srsDueAt: next.dueAt
      }
    },

    markFamiliar(bookId: WordbookId, wordRaw: string): WordbookReviewResult {
      const dataset = datasetProvider()
      const entries = dataset.entries[bookId]
      if (!entries) {
        ipcFail('NOT_FOUND', `词书不存在：${bookId}`)
      }
      const word = wordRaw.trim().toLowerCase()
      const exists = entries.some((e) => e.word.toLowerCase() === word)
      if (!exists) {
        ipcFail('NOT_FOUND', `词书 ${bookId} 中未找到单词：${wordRaw}`)
      }

      const nowIso = nowFn().toISOString()
      upsertProgressStmt.run(bookId, word, 'familiar', 2.8, 365, 5, null, nowIso)

      return {
        bookId,
        word,
        status: 'familiar',
        srsEase: 2.8,
        srsIntervalDays: 365,
        srsReps: 5,
        srsDueAt: null
      }
    },

    findProgressByWord(wordRaw: string): Array<{
      bookId: WordbookId
      status: WordbookStatus
      srsReps: number
      srsIntervalDays: number
    }> {
      const word = wordRaw.trim().toLowerCase()
      if (!word) return []
      const rows = db
        .prepare<
          [string],
          { book_id: string; status: string; srs_reps: number; srs_interval_days: number }
        >(
          `SELECT book_id, status, srs_reps, srs_interval_days
             FROM wordbook_progress
            WHERE word = ?`
        )
        .all(word)
      return rows.map((r) => ({
        bookId: toWordbookId(r.book_id) ?? 'cet6_core',
        status: toStatus(r.status),
        srsReps: r.srs_reps,
        srsIntervalDays: r.srs_interval_days
      }))
    },

    listMasteredWords(): Set<string> {
      // 个人生词本里「已掌握」的判定与 vocab.repository.getMasteryMap 保持一致：
      // srs_reps >= 4 或 srs_interval_days >= 21
      const rows = db
        .prepare<[], { word: string }>(
          `SELECT word FROM vocab WHERE srs_reps >= 4 OR srs_interval_days >= 21`
        )
        .all()
      return new Set(rows.map((r) => r.word.toLowerCase()))
    }
  }
}

let singleton: WordbookRepository | null = null
let cachedDb: Database.Database | null = null

function repo(): WordbookRepository {
  const currentDb = getDb()
  if (!singleton || cachedDb !== currentDb) {
    singleton = createWordbookRepository(currentDb)
    cachedDb = currentDb
  }
  return singleton
}

export const wordbookRepo: WordbookRepository = {
  listBooks: () => repo().listBooks(),
  startSession: (input) => repo().startSession(input),
  submitBookReview: (input) => repo().submitBookReview(input),
  markFamiliar: (bookId, word) => repo().markFamiliar(bookId, word),
  findProgressByWord: (word) => repo().findProgressByWord(word),
  listMasteredWords: () => repo().listMasteredWords()
}
