import { create } from 'zustand'
import type { ExamLevel, OptionLabel, SectionCode } from '@shared/types/domain'
import type {
  ListeningUnitDetail,
  SectionDrillAnswerInput,
  SectionDrillMode,
  SectionDrillSource,
  SectionDrillStartPayload,
  SectionDrillSubmitResult
} from '@shared/types/section-drill'

/**
 * Section A / B / C 专项训练会话 Store。
 *
 * ⚠️ 性能红线：本 Store 绝不存储或订阅 `currentTimeMs`，避免播放期间触发高频重渲染。
 * 单元级难点书签与 Section C 时间戳速记同步写入 localStorage（按 unitKey LRU 缓存最近 30 篇），
 * 保障「训练 → 复盘 → 带难点书签回 Studio 精听」以及重练同篇时资产不丢失。
 */

export interface SectionDrillQuestionAnswer {
  selectedLabel: OptionLabel | null
  timeSpentMs: number
  flagged: boolean
}

export interface LectureNoteItem {
  id: string
  /** 相对于整卷音频的时间戳（毫秒，便于直接 seek） */
  timeMs: number
  text: string
  createdAt: number
}

export type SectionDrillPhase = 'session' | 'review' | 'post_review_studio'

export interface ReviewJumpTarget {
  unitKey: string
  timeMs?: number
  transcriptId?: number
  questionId?: number
  nonce: number
}

interface PersistedUnitAssets {
  bookmarks: number[]
  notes: LectureNoteItem[]
  updatedAt: number
}

const STORAGE_KEY = 'vox-ink-section-drill-unit-assets-v1'
const MAX_PERSISTED_UNITS = 30
const DEFAULT_PRE_READ_SEC = 30

let noteIdSeq = 0

function createNoteId(): string {
  noteIdSeq += 1
  return `note_${Date.now().toString(36)}_${noteIdSeq}`
}

function loadPersistedAssets(): Record<string, PersistedUnitAssets> {
  if (typeof window === 'undefined') return {}
  try {
    const raw = window.localStorage?.getItem(STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const out: Record<string, PersistedUnitAssets> = {}
    for (const [unitKey, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (!value || typeof value !== 'object') continue
      const item = value as Record<string, unknown>
      const bookmarks = Array.isArray(item.bookmarks)
        ? item.bookmarks.filter((v): v is number => typeof v === 'number' && Number.isInteger(v))
        : []
      const notes = Array.isArray(item.notes)
        ? item.notes
            .filter((n): n is LectureNoteItem => {
              if (!n || typeof n !== 'object') return false
              const obj = n as Record<string, unknown>
              return (
                typeof obj.id === 'string' &&
                typeof obj.timeMs === 'number' &&
                Number.isFinite(obj.timeMs) &&
                typeof obj.text === 'string' &&
                obj.text.trim().length > 0
              )
            })
            .map((n) => ({
              id: n.id,
              timeMs: Math.max(0, Math.round(n.timeMs)),
              text: n.text,
              createdAt: typeof n.createdAt === 'number' ? n.createdAt : Date.now()
            }))
        : []
      const updatedAt = typeof item.updatedAt === 'number' ? item.updatedAt : Date.now()
      if (bookmarks.length > 0 || notes.length > 0) {
        out[unitKey] = { bookmarks, notes, updatedAt }
      }
    }
    return out
  } catch {
    return {}
  }
}

function savePersistedUnitAssets(
  unitKey: string,
  bookmarks: number[],
  notes: LectureNoteItem[]
): void {
  if (typeof window === 'undefined') return
  try {
    const all = loadPersistedAssets()
    if (bookmarks.length === 0 && notes.length === 0) {
      delete all[unitKey]
    } else {
      all[unitKey] = {
        bookmarks: [...bookmarks],
        notes: [...notes],
        updatedAt: Date.now()
      }
    }
    const entries = Object.entries(all).sort((a, b) => b[1].updatedAt - a[1].updatedAt)
    const trimmed = Object.fromEntries(entries.slice(0, MAX_PERSISTED_UNITS))
    window.localStorage?.setItem(STORAGE_KEY, JSON.stringify(trimmed))
  } catch {
    // 忽略 QuotaExceededError 或受限存储异常，降级为会话内存态
  }
}

function emptyAnswer(): SectionDrillQuestionAnswer {
  return {
    selectedLabel: null,
    timeSpentMs: 0,
    flagged: false
  }
}

function pickInitialQuestionId(unit: ListeningUnitDetail | undefined): number | null {
  if (!unit || unit.questions.length === 0) return null
  if (unit.focusQuestionIds && unit.focusQuestionIds.length > 0) {
    const firstFocus = unit.questions.find((q) => unit.focusQuestionIds!.includes(q.id))
    if (firstFocus) return firstFocus.id
  }
  return unit.questions[0]?.id ?? null
}

export interface SectionDrillState {
  sessionId: string | null
  level: ExamLevel
  section: SectionCode
  mode: SectionDrillMode
  source: SectionDrillSource
  startedAtMs: number
  units: ListeningUnitDetail[]
  activeUnitIndex: number
  activeQuestionId: number | null
  answers: Record<number, SectionDrillQuestionAnswer>
  enteredAtMs: number
  eliminatedByQuestion: Record<number, OptionLabel[]>
  highlightsByQuestion: Record<number, Partial<Record<OptionLabel, string[]>>>
  bookmarksByUnit: Record<string, number[]>
  notesByUnit: Record<string, LectureNoteItem[]>
  preReadActive: boolean
  preReadDurationSec: number
  preReadVersion: number
  preReadDismissedUnits: Record<string, boolean>
  phase: SectionDrillPhase
  submitResult: SectionDrillSubmitResult | null
  reviewJumpTarget: ReviewJumpTarget | null

  initSession(payload: SectionDrillStartPayload, options?: { enablePreRead?: boolean }): void
  setActiveUnitIndex(index: number, options?: { enablePreRead?: boolean }): void
  setActiveQuestionId(questionId: number): void
  selectOption(questionId: number, label: OptionLabel): void
  toggleFlag(questionId: number): void
  toggleEliminate(questionId: number, label: OptionLabel): void
  addOptionHighlight(questionId: number, label: OptionLabel, phrase: string): void
  removeOptionHighlight(questionId: number, label: OptionLabel, phrase: string): void
  toggleBookmark(unitKey: string, transcriptId: number): boolean
  addLectureNote(unitKey: string, timeMs: number, text: string): LectureNoteItem | null
  removeLectureNote(unitKey: string, noteId: string): void
  extendPreRead(extraSec: number): void
  finishPreRead(unitKey: string): void
  restartPreRead(durationSec?: number): void
  settleDwell(): void
  buildSubmitAnswers(): SectionDrillAnswerInput[]
  setSubmitResult(result: SectionDrillSubmitResult): void
  enterPostReviewStudio(target?: Omit<ReviewJumpTarget, 'nonce'>): void
  clearReviewJumpTarget(): void
  backToReview(): void
  updateReviewItemMeta(
    questionId: number,
    patch: { existingTags?: string[]; existingNote?: string | null; inWrongBook?: boolean }
  ): void
  reset(): void
}

const initialState = {
  sessionId: null as string | null,
  level: 'CET6' as ExamLevel,
  section: 'A' as SectionCode,
  mode: 'intensive' as SectionDrillMode,
  source: 'recommended' as SectionDrillSource,
  startedAtMs: 0,
  units: [] as ListeningUnitDetail[],
  activeUnitIndex: 0,
  activeQuestionId: null as number | null,
  answers: {} as Record<number, SectionDrillQuestionAnswer>,
  enteredAtMs: 0,
  eliminatedByQuestion: {} as Record<number, OptionLabel[]>,
  highlightsByQuestion: {} as Record<number, Partial<Record<OptionLabel, string[]>>>,
  bookmarksByUnit: {} as Record<string, number[]>,
  notesByUnit: {} as Record<string, LectureNoteItem[]>,
  preReadActive: false,
  preReadDurationSec: DEFAULT_PRE_READ_SEC,
  preReadVersion: 0,
  preReadDismissedUnits: {} as Record<string, boolean>,
  phase: 'session' as SectionDrillPhase,
  submitResult: null as SectionDrillSubmitResult | null,
  reviewJumpTarget: null as ReviewJumpTarget | null
}

let jumpNonceSeq = 0

export const useSectionDrillStore = create<SectionDrillState>()((set, get) => ({
  ...initialState,

  initSession: (payload, options) => {
    const persisted = loadPersistedAssets()
    const answers: Record<number, SectionDrillQuestionAnswer> = {}
    const bookmarksByUnit: Record<string, number[]> = {}
    const notesByUnit: Record<string, LectureNoteItem[]> = {}

    for (const unit of payload.units) {
      for (const q of unit.questions) {
        answers[q.id] = emptyAnswer()
      }
      const saved = persisted[unit.unitKey]
      bookmarksByUnit[unit.unitKey] = saved ? [...saved.bookmarks] : []
      notesByUnit[unit.unitKey] = saved ? [...saved.notes] : []
    }

    const firstUnit = payload.units[0]
    const now = Date.now()
    const shouldPreRead = Boolean(
      firstUnit && (payload.mode === 'timed' || options?.enablePreRead)
    )

    set({
      sessionId: payload.sessionId,
      level: payload.level,
      section: payload.section,
      mode: payload.mode,
      source: payload.source,
      startedAtMs: now,
      units: payload.units,
      activeUnitIndex: 0,
      activeQuestionId: pickInitialQuestionId(firstUnit),
      answers,
      enteredAtMs: now,
      eliminatedByQuestion: {},
      highlightsByQuestion: {},
      bookmarksByUnit,
      notesByUnit,
      preReadActive: shouldPreRead,
      preReadDurationSec: DEFAULT_PRE_READ_SEC,
      preReadVersion: get().preReadVersion + 1,
      preReadDismissedUnits: {},
      phase: 'session',
      submitResult: null,
      reviewJumpTarget: null
    })
  },

  setActiveUnitIndex: (index, options) => {
    const state = get()
    if (state.units.length === 0) return
    const clamped = Math.max(0, Math.min(index, state.units.length - 1))
    if (clamped === state.activeUnitIndex) return

    state.settleDwell()
    const nextUnit = state.units[clamped]!
    const shouldPreRead = Boolean(
      state.phase === 'session' &&
        !state.preReadDismissedUnits[nextUnit.unitKey] &&
        (state.mode === 'timed' || options?.enablePreRead)
    )

    set({
      activeUnitIndex: clamped,
      activeQuestionId: pickInitialQuestionId(nextUnit),
      enteredAtMs: Date.now(),
      preReadActive: shouldPreRead,
      preReadDurationSec: DEFAULT_PRE_READ_SEC,
      preReadVersion: shouldPreRead ? state.preReadVersion + 1 : state.preReadVersion
    })
  },

  setActiveQuestionId: (questionId) => {
    const state = get()
    if (state.activeQuestionId === questionId) return
    state.settleDwell()
    const unitIdx = state.units.findIndex((u) => u.questions.some((q) => q.id === questionId))
    set({
      activeUnitIndex: unitIdx >= 0 ? unitIdx : state.activeUnitIndex,
      activeQuestionId: questionId,
      enteredAtMs: Date.now()
    })
  },

  selectOption: (questionId, label) => {
    const state = get()
    const current = state.answers[questionId] ?? emptyAnswer()
    // 选答该选项时若该项处于排除态，自动取消排除
    const prevElim = state.eliminatedByQuestion[questionId]
    const nextElim = prevElim?.includes(label)
      ? prevElim.filter((l) => l !== label)
      : prevElim

    set({
      answers: {
        ...state.answers,
        [questionId]: { ...current, selectedLabel: label }
      },
      ...(nextElim !== prevElim
        ? {
            eliminatedByQuestion: {
              ...state.eliminatedByQuestion,
              [questionId]: nextElim ?? []
            }
          }
        : {})
    })
  },

  toggleFlag: (questionId) => {
    const state = get()
    const current = state.answers[questionId] ?? emptyAnswer()
    set({
      answers: {
        ...state.answers,
        [questionId]: { ...current, flagged: !current.flagged }
      }
    })
  },

  toggleEliminate: (questionId, label) => {
    const state = get()
    const prev = state.eliminatedByQuestion[questionId] ?? []
    const exists = prev.includes(label)
    const next = exists ? prev.filter((l) => l !== label) : [...prev, label]
    set({
      eliminatedByQuestion: {
        ...state.eliminatedByQuestion,
        [questionId]: next
      }
    })
  },

  addOptionHighlight: (questionId, label, phrase) => {
    const clean = phrase.trim().replace(/\s+/g, ' ')
    if (!clean) return
    const state = get()
    const qMap = state.highlightsByQuestion[questionId] ?? {}
    const prev = qMap[label] ?? []
    const lowerClean = clean.toLowerCase()
    if (prev.some((p) => p.toLowerCase() === lowerClean)) return
    set({
      highlightsByQuestion: {
        ...state.highlightsByQuestion,
        [questionId]: {
          ...qMap,
          [label]: [...prev, clean]
        }
      }
    })
  },

  removeOptionHighlight: (questionId, label, phrase) => {
    const clean = phrase.trim().toLowerCase()
    const state = get()
    const qMap = state.highlightsByQuestion[questionId]
    const prev = qMap?.[label]
    if (!prev || prev.length === 0) return
    const next = prev.filter((p) => p.toLowerCase() !== clean)
    set({
      highlightsByQuestion: {
        ...state.highlightsByQuestion,
        [questionId]: {
          ...qMap,
          [label]: next
        }
      }
    })
  },

  toggleBookmark: (unitKey, transcriptId) => {
    const state = get()
    const prev = state.bookmarksByUnit[unitKey] ?? []
    const exists = prev.includes(transcriptId)
    const next = exists ? prev.filter((id) => id !== transcriptId) : [...prev, transcriptId]
    const notes = state.notesByUnit[unitKey] ?? []
    savePersistedUnitAssets(unitKey, next, notes)
    set({
      bookmarksByUnit: {
        ...state.bookmarksByUnit,
        [unitKey]: next
      }
    })
    return !exists
  },

  addLectureNote: (unitKey, timeMs, text) => {
    const clean = text.trim()
    if (!clean) return null
    const state = get()
    const item: LectureNoteItem = {
      id: createNoteId(),
      timeMs: Math.max(0, Math.round(timeMs)),
      text: clean,
      createdAt: Date.now()
    }
    const prev = state.notesByUnit[unitKey] ?? []
    const next = [...prev, item].sort((a, b) => a.timeMs - b.timeMs || a.createdAt - b.createdAt)
    const bookmarks = state.bookmarksByUnit[unitKey] ?? []
    savePersistedUnitAssets(unitKey, bookmarks, next)
    set({
      notesByUnit: {
        ...state.notesByUnit,
        [unitKey]: next
      }
    })
    return item
  },

  removeLectureNote: (unitKey, noteId) => {
    const state = get()
    const prev = state.notesByUnit[unitKey] ?? []
    const next = prev.filter((n) => n.id !== noteId)
    if (next.length === prev.length) return
    const bookmarks = state.bookmarksByUnit[unitKey] ?? []
    savePersistedUnitAssets(unitKey, bookmarks, next)
    set({
      notesByUnit: {
        ...state.notesByUnit,
        [unitKey]: next
      }
    })
  },

  extendPreRead: (extraSec) => {
    set((state) => ({
      preReadDurationSec: Math.min(180, state.preReadDurationSec + extraSec)
    }))
  },

  finishPreRead: (unitKey) => {
    set((state) => ({
      preReadActive: false,
      preReadDismissedUnits: {
        ...state.preReadDismissedUnits,
        [unitKey]: true
      }
    }))
  },

  restartPreRead: (durationSec = DEFAULT_PRE_READ_SEC) => {
    set((state) => ({
      preReadActive: true,
      preReadDurationSec: durationSec,
      preReadVersion: state.preReadVersion + 1
    }))
  },

  settleDwell: () => {
    const state = get()
    const qid = state.activeQuestionId
    if (qid === null || state.enteredAtMs === 0) return
    const elapsed = Math.max(0, Date.now() - state.enteredAtMs)
    const current = state.answers[qid] ?? emptyAnswer()
    set({
      answers: {
        ...state.answers,
        [qid]: {
          ...current,
          timeSpentMs: current.timeSpentMs + elapsed
        }
      },
      enteredAtMs: Date.now()
    })
  },

  buildSubmitAnswers: () => {
    get().settleDwell()
    const state = get()
    const out: SectionDrillAnswerInput[] = []
    for (const unit of state.units) {
      for (const q of unit.questions) {
        const rec = state.answers[q.id] ?? emptyAnswer()
        out.push({
          questionId: q.id,
          selectedLabel: rec.selectedLabel,
          timeSpentMs: Math.max(0, Math.round(rec.timeSpentMs)),
          flagged: rec.flagged
        })
      }
    }
    return out
  },

  setSubmitResult: (result) => {
    set({
      submitResult: result,
      phase: 'review',
      preReadActive: false
    })
  },

  enterPostReviewStudio: (target) => {
    const state = get()
    let nextUnitIndex = state.activeUnitIndex
    let nextQuestionId = state.activeQuestionId
    if (target) {
      const idx = state.units.findIndex((u) => u.unitKey === target.unitKey)
      if (idx >= 0) {
        nextUnitIndex = idx
        const targetUnit = state.units[idx]!
        if (target.questionId && targetUnit.questions.some((q) => q.id === target.questionId)) {
          nextQuestionId = target.questionId
        } else {
          nextQuestionId = targetUnit.questions[0]?.id ?? nextQuestionId
        }
      }
    }
    set({
      phase: 'post_review_studio',
      activeUnitIndex: nextUnitIndex,
      activeQuestionId: nextQuestionId,
      preReadActive: false,
      reviewJumpTarget: target ? { ...target, nonce: ++jumpNonceSeq } : null
    })
  },

  clearReviewJumpTarget: () => {
    set({ reviewJumpTarget: null })
  },

  backToReview: () => {
    set({ phase: 'review' })
  },

  updateReviewItemMeta: (questionId, patch) => {
    set((state) => {
      if (!state.submitResult) return state
      return {
        submitResult: {
          ...state.submitResult,
          items: state.submitResult.items.map((item) =>
            item.questionId === questionId
              ? {
                  ...item,
                  ...(patch.existingTags !== undefined ? { existingTags: patch.existingTags } : {}),
                  ...(patch.existingNote !== undefined ? { existingNote: patch.existingNote } : {}),
                  ...(patch.inWrongBook !== undefined ? { inWrongBook: patch.inWrongBook } : {})
                }
              : item
          )
        }
      }
    })
  },

  reset: () => set({ ...initialState })
}))
