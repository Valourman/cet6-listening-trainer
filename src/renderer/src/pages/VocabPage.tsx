import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import type {
  VocabItem,
  VocabLookupResult,
  VocabQuery,
  WordbookId,
  WordbookSessionResult,
  WordbookStudyMode,
  WordbookSummary
} from '@shared/types/domain'
import { call, IpcError } from '../lib/ipc'
import { cn } from '../lib/cn'
import { speakUSWord, stopPronunciation, warmupUSVoices } from '../lib/pronounce'
import {
  getEffectiveShortcutLabel,
  hasOpenModal,
  hasOpenPopover,
  isImeComposing,
  isShortcutCustomized,
  isShortcutRecording,
  isTextInputTarget,
  matchesShortcut
} from '../lib/shortcuts'
import { runViewTransition } from '../lib/view-transition'
import { useSettingsStore } from '../stores/settings.store'
import {
  ContentContainer,
  PageErrorState,
  PageHeader,
  PageLoadingState
} from '../components/layout'
import {
  ArrowLeftIcon,
  Badge,
  BookOpenIcon,
  Button,
  CheckCircleIcon,
  Collapsible,
  Dialog,
  EmptyState,
  Input,
  Kbd,
  SearchIcon,
  Segmented,
  SparklesIcon,
  Spinner,
  Surface,
  TrashIcon,
  toast,
  type SegmentedOption
} from '../components/ui'
import { AutoPronounceToggle, USPronounceButton } from '../components/vocab/PronounceControls'
import WordbookDashboard from '../components/vocab/WordbookDashboard'
import VocabSessionPlayer from '../components/vocab/VocabSessionPlayer'

interface VocabPageProps {
  onGoLibrary?: () => void
}

type VocabTabView = 'wordbooks' | 'personal'
type FilterType = 'all' | 'due' | 'learning' | 'mastered'

const VIEW_TABS: SegmentedOption<VocabTabView>[] = [
  { label: '词书背诵', value: 'wordbooks' },
  { label: '我的生词本', value: 'personal' }
]

const FILTER_TABS: { id: FilterType; label: string }[] = [
  { id: 'all', label: '全部生词' },
  { id: 'due', label: '今日待复习' },
  { id: 'learning', label: '记忆中' },
  { id: 'mastered', label: '已熟练' }
]

const SM2_RATINGS = [
  {
    rating: 0,
    label: '0分',
    desc: '完全遗忘',
    cls: 'border-bad/30 bg-bad-soft text-bad hover:bg-bad hover:text-bad-ink'
  },
  {
    rating: 1,
    label: '1分',
    desc: '严重记错',
    cls: 'border-bad/30 bg-bad-soft text-bad hover:bg-bad hover:text-bad-ink'
  },
  {
    rating: 2,
    label: '2分',
    desc: '勉强想起',
    cls: 'border-warn/30 bg-warn-soft text-warn hover:bg-warn hover:text-warn-ink'
  },
  {
    rating: 3,
    label: '3分',
    desc: '回忆费力',
    cls: 'border-line bg-surface-sunken text-ink hover:bg-line'
  },
  {
    rating: 4,
    label: '4分',
    desc: '略有迟疑',
    cls: 'border-accent/30 bg-accent-soft text-accent hover:bg-accent hover:text-accent-ink'
  },
  {
    rating: 5,
    label: '5分',
    desc: '完美秒答',
    cls: 'border-ok/30 bg-ok-soft text-ok hover:bg-ok hover:text-ok-ink'
  }
] as const

interface MasteryInfo {
  level: number
  label: string
  pctClass: string
  barClass: string
  badgeTone: 'neutral' | 'warn' | 'brand' | 'ok'
}

function getMasteryInfo(item: VocabItem): MasteryInfo {
  const reps = item.srsReps ?? 0
  const days = item.srsIntervalDays ?? 0

  if (reps === 0) {
    return {
      level: 0,
      label: '新词待学',
      pctClass: 'w-1/6',
      barClass: 'bg-ink-3',
      badgeTone: 'neutral'
    }
  }
  if (days < 3) {
    return {
      level: 1,
      label: '初识巩固',
      pctClass: 'w-2/5',
      barClass: 'bg-warn',
      badgeTone: 'warn'
    }
  }
  if (days < 7) {
    return {
      level: 2,
      label: '稳步记忆',
      pctClass: 'w-3/5',
      barClass: 'bg-accent',
      badgeTone: 'brand'
    }
  }
  if (days < 21) {
    return {
      level: 3,
      label: '熟悉掌握',
      pctClass: 'w-4/5',
      barClass: 'bg-ok',
      badgeTone: 'ok'
    }
  }
  return {
    level: 4,
    label: '长期精通',
    pctClass: 'w-full',
    barClass: 'bg-ok',
    badgeTone: 'ok'
  }
}

export default function VocabPage({ onGoLibrary }: VocabPageProps): React.JSX.Element {
  const [viewTab, setViewTab] = useState<VocabTabView>('wordbooks')
  const [books, setBooks] = useState<WordbookSummary[] | null>(null)
  const [booksLoading, setBooksLoading] = useState(true)
  const [activeBookId, setActiveBookId] = useState<WordbookId>('cet6_core')
  const [bookSession, setBookSession] = useState<WordbookSessionResult | null>(null)
  const [bookSessionExtraNew, setBookSessionExtraNew] = useState(false)

  const [items, setItems] = useState<VocabItem[] | null>(null)
  const [dueItems, setDueItems] = useState<VocabItem[]>([])
  const [filter, setFilter] = useState<FilterType>('all')
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [loading, setLoading] = useState(true)

  /** 卡片复习模式状态 */
  const vocabAutoPronounceUS = useSettingsStore((s) => s.vocabAutoPronounceUS)
  const customShortcuts = useSettingsStore((s) => s.customShortcuts)
  const [reviewing, setReviewing] = useState(false)
  const [reviewSessionId, setReviewSessionId] = useState(0)
  const [reviewQueue, setReviewQueue] = useState<VocabItem[]>([])
  const [reviewIndex, setReviewIndex] = useState(0)
  const [isFlipped, setIsFlipped] = useState(false)
  const [ratingSubmitting, setRatingSubmitting] = useState(false)
  const lastAutoSpokenReviewKeyRef = useRef<string>('')
  const lastReviewCardKeyRef = useRef<string>('')
  const reviewCardStartedAtRef = useRef<number>(0)

  /** 删除确认原生 Dialog */
  const [pendingDeleteItem, setPendingDeleteItem] = useState<VocabItem | null>(null)
  const [deleting, setDeleting] = useState(false)

  /** 顶部快捷查词与手动加词 */
  const [quickQuery, setQuickQuery] = useState('')
  const [quickLoading, setQuickLoading] = useState(false)
  const [quickResult, setQuickResult] = useState<VocabLookupResult | null>(null)
  const [quickCustomDef, setQuickCustomDef] = useState('')
  const [quickAdding, setQuickAdding] = useState(false)
  const [quickAiLoading, setQuickAiLoading] = useState(false)
  const [quickAiError, setQuickAiError] = useState<string | null>(null)

  const loadSeqRef = useRef(0)
  const mountedRef = useRef(true)
  const quickAiReqIdRef = useRef<string | null>(null)
  const quickQueryRef = useRef(quickQuery)
  quickQueryRef.current = quickQuery

  const abortQuickAi = useCallback(() => {
    const reqId = quickAiReqIdRef.current
    if (!reqId) return
    quickAiReqIdRef.current = null
    void window.api.ai.abort(reqId).catch(() => {})
  }, [])

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search), 200)
    return () => window.clearTimeout(timer)
  }, [search])

  const loadWords = useCallback(() => {
    const seq = ++loadSeqRef.current
    setLoading(true)
    const query: VocabQuery = {
      filter,
      search: debouncedSearch.trim() ? debouncedSearch.trim() : undefined
    }
    Promise.all([
      call(() => window.api.vocab.list(query)),
      call(() => window.api.vocab.list({ filter: 'due' }))
    ])
      .then(([listData, dueData]) => {
        if (seq !== loadSeqRef.current) return
        setItems(listData)
        setDueItems(dueData)
      })
      .catch((e) => {
        if (seq === loadSeqRef.current) {
          toast.error(`加载生词失败：${e instanceof Error ? e.message : String(e)}`)
        }
      })
      .finally(() => {
        if (seq === loadSeqRef.current) setLoading(false)
      })
  }, [filter, debouncedSearch])

  const loadBooks = useCallback(() => {
    setBooksLoading(true)
    Promise.all([
      call(() => window.api.vocab.listBooks()),
      call(() => window.api.settings.get('vocab.activeBook')).catch(() => null)
    ])
      .then(([bookList, savedBook]) => {
        setBooks(bookList)
        if (savedBook === 'cet4_core' || savedBook === 'cet6_core' || savedBook === 'cet_phrases') {
          setActiveBookId(savedBook)
        }
      })
      .catch((e) => {
        toast.error(`加载词书失败：${e instanceof Error ? e.message : String(e)}`)
      })
      .finally(() => setBooksLoading(false))
  }, [])

  useEffect(() => {
    mountedRef.current = true
    warmupUSVoices()
    return () => {
      mountedRef.current = false
      abortQuickAi()
      stopPronunciation()
      lastAutoSpokenReviewKeyRef.current = ''
      lastReviewCardKeyRef.current = ''
    }
  }, [abortQuickAi])

  useEffect(() => {
    loadWords()
  }, [loadWords])

  useEffect(() => {
    loadBooks()
  }, [loadBooks])

  const handleSelectBook = (id: WordbookId): void => {
    setActiveBookId(id)
    void window.api.settings.set('vocab.activeBook', id).catch(() => {})
  }

  const handleChangeDailyLimit = async (limit: number): Promise<void> => {
    try {
      await call(() => window.api.settings.set('vocab.dailyNewLimit', String(limit)))
      toast.success(`已设置每日新词目标为 ${limit} 词`)
      loadBooks()
    } catch (e) {
      toast.error(`设置每日新词目标失败：${e instanceof Error ? e.message : String(e)}`)
    }
  }

  const handleStartBookSession = async (
    bookId: WordbookId,
    mode: WordbookStudyMode,
    extraNew = false
  ): Promise<void> => {
    try {
      handleSelectBook(bookId)
      const session = await call(() =>
        window.api.vocab.startSession({
          bookId,
          mode,
          extraNew
        })
      )
      runViewTransition({
        kind: 'push',
        update: () => {
          setBookSessionExtraNew(extraNew)
          setBookSession(session)
        }
      })
    } catch (e) {
      toast.error(`开启背词失败：${e instanceof Error ? e.message : String(e)}`)
    }
  }

  const confirmDelete = async (): Promise<void> => {
    if (!pendingDeleteItem || deleting) return
    setDeleting(true)
    try {
      await call(() => window.api.vocab.delete(pendingDeleteItem.id))
      toast.success(`已将「${pendingDeleteItem.word}」移出生词本`)
      setPendingDeleteItem(null)
      loadWords()
    } catch (e) {
      toast.error(`移出生词本失败：${e instanceof Error ? e.message : String(e)}`)
    } finally {
      setDeleting(false)
    }
  }

  const handleQuickAiLookup = useCallback(
    async (targetWord: string, forceRefresh = false): Promise<void> => {
      const q = targetWord.trim()
      if (!q) return
      abortQuickAi()
      const reqId = `vocab_quick_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
      quickAiReqIdRef.current = reqId
      setQuickAiLoading(true)
      setQuickAiError(null)
      try {
        const res = await call(() =>
          window.api.vocab.lookupAi({
            word: q,
            requestId: reqId,
            forceRefresh
          })
        )
        if (
          !mountedRef.current ||
          quickAiReqIdRef.current !== reqId ||
          quickQueryRef.current.trim() !== q
        ) {
          return
        }
        setQuickResult(res)
        setQuickCustomDef(res.definition || '')
      } catch (e) {
        if (
          !mountedRef.current ||
          quickAiReqIdRef.current !== reqId ||
          quickQueryRef.current.trim() !== q
        ) {
          return
        }
        if (e instanceof IpcError && e.code === 'ABORTED') return
        setQuickAiError(e instanceof Error ? e.message : String(e))
      } finally {
        if (quickAiReqIdRef.current === reqId) {
          quickAiReqIdRef.current = null
        }
        if (mountedRef.current && quickQueryRef.current.trim() === q) {
          setQuickAiLoading(false)
        }
      }
    },
    [abortQuickAi]
  )

  const handleQuickLookup = async (): Promise<void> => {
    const q = quickQuery.trim()
    if (!q || quickLoading) return
    abortQuickAi()
    setQuickAiLoading(false)
    setQuickAiError(null)
    setQuickLoading(true)
    try {
      const res = await call(() => window.api.vocab.lookup(q))
      if (!mountedRef.current || quickQueryRef.current.trim() !== q) return
      setQuickResult(res)
      setQuickCustomDef(res.definition || '')
      if (!res.found && res.aiAvailable) {
        void handleQuickAiLookup(q, false)
      }
    } catch (e) {
      toast.error(`查词失败：${e instanceof Error ? e.message : String(e)}`)
    } finally {
      if (mountedRef.current) setQuickLoading(false)
    }
  }

  const handleQuickAdd = async (): Promise<void> => {
    if (!quickResult || quickAdding) return
    const targetWord = quickResult.found ? quickResult.word : quickResult.word || quickQuery.trim()
    const def = (quickCustomDef || quickResult.definition || '').trim()
    if (!targetWord || !def) {
      toast.error('请先填写中文释义再加入生词本')
      return
    }
    setQuickAdding(true)
    try {
      await call(() =>
        window.api.vocab.add({
          word: targetWord,
          phonetic: quickResult.phonetic,
          definition: def
        })
      )
      toast.success(`已将 "${targetWord}" 加入生词本`)
      setQuickQuery('')
      setQuickResult(null)
      setQuickCustomDef('')
      loadWords()
    } catch (e) {
      toast.error(`加入生词本失败：${e instanceof Error ? e.message : String(e)}`)
    } finally {
      setQuickAdding(false)
    }
  }

  const startReview = (queue: VocabItem[]): void => {
    if (queue.length === 0) return
    stopPronunciation()
    lastAutoSpokenReviewKeyRef.current = ''
    lastReviewCardKeyRef.current = ''
    runViewTransition({
      kind: 'push',
      update: () => {
        setReviewSessionId((s) => s + 1)
        setReviewQueue(queue)
        setReviewIndex(0)
        setIsFlipped(false)
        setRatingSubmitting(false)
        reviewCardStartedAtRef.current = Date.now()
        setReviewing(true)
      }
    })
  }

  const exitReview = (): void => {
    stopPronunciation()
    lastAutoSpokenReviewKeyRef.current = ''
    lastReviewCardKeyRef.current = ''
    runViewTransition({
      kind: 'pop',
      update: () => {
        setReviewing(false)
      }
    })
    loadWords()
  }

  const handleReviewRating = useCallback(
    async (rating: number): Promise<void> => {
      if (ratingSubmitting) return
      const current = reviewQueue[reviewIndex]
      if (!current) return

      setRatingSubmitting(true)
      const nowMs = Date.now()
      const durationMs =
        reviewCardStartedAtRef.current > 0
          ? Math.max(0, Math.min(600_000, nowMs - reviewCardStartedAtRef.current))
          : 0
      try {
        await call(() => window.api.vocab.review({ id: current.id, rating, durationMs }))
        reviewCardStartedAtRef.current = Date.now()
        if (reviewIndex + 1 < reviewQueue.length) {
          setReviewIndex((idx) => idx + 1)
          setIsFlipped(false)
        } else {
          setReviewIndex(reviewQueue.length)
          toast.success('本轮生词复习已全部完成')
        }
      } catch (e) {
        toast.error(`保存复习记录失败：${e instanceof Error ? e.message : String(e)}`)
      } finally {
        setRatingSubmitting(false)
      }
    },
    [ratingSubmitting, reviewQueue, reviewIndex]
  )

  // 生词本复习模式：进词与切词时自动播放美式发音
  useEffect(() => {
    if (!reviewing) return
    const currentCard = reviewQueue[reviewIndex]
    if (!currentCard || reviewIndex >= reviewQueue.length) {
      stopPronunciation()
      return
    }
    const cardKey = `personal:${reviewSessionId}:${reviewIndex}:${currentCard.id}:${currentCard.word}`
    if (!vocabAutoPronounceUS) {
      if (lastReviewCardKeyRef.current !== cardKey) {
        lastReviewCardKeyRef.current = cardKey
        stopPronunciation()
      }
      lastAutoSpokenReviewKeyRef.current = ''
      return
    }
    lastReviewCardKeyRef.current = cardKey
    if (lastAutoSpokenReviewKeyRef.current === cardKey) return
    lastAutoSpokenReviewKeyRef.current = cardKey
    speakUSWord(currentCard.word, { dedupeKey: cardKey })
  }, [reviewing, vocabAutoPronounceUS, reviewSessionId, reviewIndex, reviewQueue])

  // 复习卡片快捷键：翻面、重播美音、0–5 数字键直接评分（加录制态/模态/弹层/输入态守卫）
  useEffect(() => {
    if (!reviewing) return
    const isCompleted = reviewIndex >= reviewQueue.length
    if (isCompleted) return
    const currentCard = reviewQueue[reviewIndex]
    if (!currentCard) return

    const onKeyDown = (e: KeyboardEvent): void => {
      if (
        isImeComposing(e) ||
        isShortcutRecording() ||
        hasOpenModal() ||
        hasOpenPopover() ||
        isTextInputTarget(e.target)
      ) {
        return
      }

      const custom = useSettingsStore.getState().customShortcuts

      if (matchesShortcut(e, 'vocab.pronounce', custom)) {
        e.preventDefault()
        speakUSWord(currentCard.word)
        return
      }

      if (!isFlipped && matchesShortcut(e, 'vocab.flipOrNext', custom)) {
        e.preventDefault()
        setIsFlipped(true)
        return
      }

      if (e.ctrlKey || e.metaKey || e.altKey) return

      if (isFlipped && e.key >= '0' && e.key <= '5') {
        e.preventDefault()
        void handleReviewRating(Number(e.key))
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [reviewing, reviewIndex, reviewQueue, isFlipped, handleReviewRating])

  // --- 词书背诵播放界面 ---
  if (bookSession) {
    return (
      <VocabSessionPlayer
        initialSession={bookSession}
        onExit={() => {
          runViewTransition({
            kind: 'pop',
            update: () => {
              setBookSession(null)
              setBookSessionExtraNew(false)
            }
          })
          loadBooks()
          loadWords()
        }}
        onSwitchMode={(bookId, mode) => {
          void handleStartBookSession(bookId, mode, bookSessionExtraNew)
        }}
      />
    )
  }

  // --- 卡片复习模式界面 ---
  if (reviewing) {
    const isCompleted = reviewIndex >= reviewQueue.length
    const currentCard = reviewQueue[reviewIndex]
    const mastery = currentCard ? getMasteryInfo(currentCard) : null
    const pronounceLabel = getEffectiveShortcutLabel('vocab.pronounce', customShortcuts, '')
    const flipLabel = getEffectiveShortcutLabel('vocab.flipOrNext', customShortcuts, '')
    const flipCustomized = isShortcutCustomized('vocab.flipOrNext', customShortcuts)

    return (
      <ContentContainer width="read" className="rise">
        <PageHeader
          eyebrow="06 · SM-2 MEMORY REVIEW"
          title="SuperMemo 记忆卡片"
          aside={!isCompleted ? `${reviewIndex + 1} / ${reviewQueue.length}` : undefined}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <AutoPronounceToggle />
              <Button
                variant="subtle"
                size="sm"
                leftIcon={<ArrowLeftIcon size="sm" />}
                onClick={exitReview}
              >
                退出复习
              </Button>
            </div>
          }
        />

        {isCompleted ? (
          <Surface
            elevation="raised"
            padding="lg"
            className="rise-subtle flex min-h-96 flex-col items-center justify-center py-12 text-center"
          >
            <div className="pop-in mb-4 flex h-14 w-14 items-center justify-center rounded-pill border border-ok/30 bg-ok-soft text-ok">
              <CheckCircleIcon size="lg" />
            </div>
            <h2 className="text-heading font-semibold text-ink">本轮复习已圆满完成</h2>
            <p className="mt-1.5 max-w-sm text-body text-ink-3">
              SM-2 算法已为您重新计算并更新了每个单词的复习周期，下次到期时将自动提醒。
            </p>
            <div className="mt-6 flex gap-3">
              <Button variant="primary" onClick={exitReview}>
                返回生词列表
              </Button>
            </div>
          </Surface>
        ) : (
          currentCard &&
          mastery && (
            <Surface
              elevation="raised"
              padding="lg"
              className="flex min-h-96 flex-col justify-between text-center"
            >
              <div key={currentCard.id} className="card-slide-in flex flex-1 flex-col justify-between">
              {/* 卡片正面：词头、音标、熟练度可视化 */}
              <div className="w-full space-y-3">
                <div className="flex items-center justify-between gap-2 text-caption text-ink-3">
                  <Badge tone={mastery.badgeTone}>{mastery.label}</Badge>
                  <span className="tnum font-mono">
                    {currentCard.srsReps} 轮 · 间隔 {currentCard.srsIntervalDays} 天
                  </span>
                </div>

                <div className="h-1.5 w-full overflow-hidden rounded-pill bg-surface-sunken">
                  <div
                    className={cn(
                      'h-full rounded-pill transition-[width] duration-200',
                      mastery.pctClass,
                      mastery.barClass
                    )}
                  />
                </div>

                <div className="pt-4">
                  <div className="flex items-center justify-center gap-2">
                    <span
                      lang="en"
                      className="selectable font-serif text-display font-semibold tracking-tight text-ink"
                    >
                      {currentCard.word}
                    </span>
                    <USPronounceButton
                      word={currentCard.word}
                      shortcutHint={pronounceLabel || undefined}
                    />
                  </div>

                  {currentCard.phonetic && (
                    <p className="selectable mt-1 font-mono text-body text-ink-3">
                      {currentCard.phonetic}
                    </p>
                  )}
                </div>
              </div>

              {/* 卡片背面：单层 Surface 内部细线分隔（严禁卡中卡） */}
              {isFlipped ? (
                <div className="rise my-6 w-full border-t border-line pt-6 text-left">
                  <div className="mb-1.5 flex items-center justify-between">
                    <p className="font-mono text-caption font-medium tracking-wider text-ink-3 uppercase">
                      中文释义
                    </p>
                    <Button size="xs" variant="ghost" onClick={() => setIsFlipped(false)}>
                      收起释义
                    </Button>
                  </div>
                  <p className="selectable whitespace-pre-wrap text-title leading-relaxed font-medium text-ink">
                    {currentCard.definition}
                  </p>
                  {currentCard.sourceContext && (
                    <p
                      lang="en"
                      className="selectable mt-3 rounded-ctl border border-line bg-surface-sunken px-3 py-2 text-fine text-ink-3"
                    >
                      来源语境：{currentCard.sourceContext}
                    </p>
                  )}
                </div>
              ) : (
                <div className="my-10 flex flex-col items-center gap-2.5">
                  <Button
                    variant="outline"
                    size="lg"
                    onClick={() => setIsFlipped(true)}
                  >
                    翻面查看释义
                  </Button>
                  {(flipLabel || pronounceLabel) && (
                    <span className="flex items-center gap-1.5 text-caption text-ink-3">
                      {flipLabel && (
                        <>
                          按{' '}
                          {flipCustomized ? (
                            <Kbd>{flipLabel}</Kbd>
                          ) : (
                            <>
                              <Kbd>Space</Kbd> 或 <Kbd>Enter</Kbd>
                            </>
                          )}{' '}
                          快速翻面
                        </>
                      )}
                      {flipLabel && pronounceLabel && ' · '}
                      {pronounceLabel && (
                        <>
                          <Kbd>{pronounceLabel}</Kbd> 重播美音
                        </>
                      )}
                    </span>
                  )}
                </div>
              )}

              {/* SM-2 评分操作栏 */}
              {isFlipped && (
                <div className="rise-subtle mt-auto w-full border-t border-line pt-5">
                  <p className="mb-3 text-fine text-ink-3">
                    请根据回忆难度评分（支持键盘 <Kbd>0</Kbd>–<Kbd>5</Kbd>）：
                  </p>
                  <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                    {SM2_RATINGS.map((r) => (
                      <button
                        key={r.rating}
                        type="button"
                        disabled={ratingSubmitting}
                        onClick={() => void handleReviewRating(r.rating)}
                        className={cn(
                          'flex min-h-14 flex-col items-center justify-center rounded-ctl border px-1.5 py-2 transition-[transform,color,background-color,border-color] duration-150 motion-safe:hover:-translate-y-0.5 motion-safe:active:scale-[0.97] disabled:opacity-50',
                          r.cls
                        )}
                      >
                        <span className="tnum font-mono text-body font-bold">{r.label}</span>
                        <span className="mt-0.5 text-micro">{r.desc}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
              </div>
            </Surface>
          )
        )}
      </ContentContainer>
    )
  }

  const hasActiveFilter = filter !== 'all' || debouncedSearch.trim().length > 0

  // --- 列表浏览模式 ---
  return (
    <div>
      <PageHeader
        eyebrow="06 · VOCABULARY"
        title="词汇与背诵中心"
        description={
          viewTab === 'wordbooks'
            ? '内置四六级考纲词书与高频短语，按近 10 年真题考频排序，每词绑定真实真题原句，支持翻卡、四选一与听音拼写。'
            : '在真题选项、听力原文或阅读正文中选中单词即可快速查词与批量收录，系统采用 SM-2 算法科学安排复习。'
        }
        aside={viewTab === 'personal' && items ? `${items.length} 词` : undefined}
        actions={
          <div className="flex flex-wrap items-center gap-3">
            <Segmented
              aria-label="词汇模块视图切换"
              options={VIEW_TABS}
              value={viewTab}
              onChange={setViewTab}
            />
            {viewTab === 'personal' && items && items.length > 0 && (
              <Button
                variant="primary"
                size="md"
                leftIcon={<BookOpenIcon size="sm" />}
                onClick={() => startReview(dueItems.length > 0 ? dueItems : items)}
              >
                {dueItems.length > 0 ? `复习今日到期单词 (${dueItems.length})` : '开始全量单词复习'}
              </Button>
            )}
          </div>
        }
      />

      {viewTab === 'wordbooks' ? (
        booksLoading && !books ? (
          <PageLoadingState title="正在加载四六级考纲词书…" />
        ) : books ? (
          <WordbookDashboard
            books={books}
            activeBookId={activeBookId}
            onSelectBook={handleSelectBook}
            onChangeDailyLimit={handleChangeDailyLimit}
            onStartSession={(bookId, mode, extraNew) =>
              void handleStartBookSession(bookId, mode, extraNew)
            }
          />
        ) : (
          <PageErrorState
            title="词书资源加载失败"
            message="请检查词书文件完整性后重试加载。"
            onRetry={loadBooks}
          />
        )
      ) : (
      <div className="space-y-6">
        {/* 快捷查词 / 手动收录栏 */}
        <Surface elevation="flat" padding="sm" className="space-y-3 border-line bg-surface-sunken/50">
          <div className="flex flex-wrap items-center gap-2">
            <Input
              size="sm"
              aria-label="快捷查词并加入生词本"
              value={quickQuery}
              onChange={(e) => {
                setQuickQuery(e.target.value)
                if (quickResult !== null || quickAiLoading || quickAiError !== null) {
                  abortQuickAi()
                  setQuickAiLoading(false)
                  setQuickAiError(null)
                  setQuickResult(null)
                  setQuickCustomDef('')
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !isImeComposing(e.nativeEvent)) {
                  void handleQuickLookup()
                }
              }}
              placeholder="输入英文单词或短语（如 cut down on），回车查词并加入生词本…"
              leftIcon={<SearchIcon size="sm" />}
              containerClassName="min-w-64 flex-1"
            />
            <Button
              size="sm"
              variant="primary"
              loading={quickLoading}
              disabled={!quickQuery.trim() || quickLoading}
              onClick={() => void handleQuickLookup()}
            >
              查词
            </Button>
          </div>

          <Collapsible open={quickResult !== null} unmountOnClose>
            {quickResult && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-ctl border border-line bg-surface px-3.5 py-2.5">
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <strong lang="en" className="selectable font-serif text-body font-semibold text-ink">
                    {quickResult.word}
                  </strong>
                  {quickResult.phonetic && (
                    <span className="selectable font-mono text-caption text-ink-3">
                      {quickResult.phonetic}
                    </span>
                  )}
                  <USPronounceButton word={quickResult.word} compact />
                  {quickResult.source === 'ai' && (
                    <Badge tone="brand" className="text-micro">
                      {quickResult.aiCached ? 'AI 词条' : 'AI 释义'}
                    </Badge>
                  )}
                  {quickResult.matchedFrom && (
                    <span className="text-micro text-ink-3">
                      原形：{quickResult.matchedFrom} → {quickResult.word}
                    </span>
                  )}
                </div>

                {quickAiLoading ? (
                  <div className="flex items-center gap-2 text-fine text-ink-3">
                    <Spinner size="sm" />
                    <span>本地词典暂未收录，正在使用 AI 查词…</span>
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={() => {
                        abortQuickAi()
                        setQuickAiLoading(false)
                      }}
                    >
                      取消
                    </Button>
                  </div>
                ) : quickResult.found ? (
                  <div className="space-y-1">
                    <p className="selectable text-fine text-ink-2">{quickResult.definition}</p>
                    {quickResult.exampleEn && (
                      <p className="selectable text-caption text-ink-3">
                        <span lang="en" className="font-serif text-ink-2">
                          {quickResult.exampleEn}
                        </span>
                        {quickResult.exampleZh ? ` · ${quickResult.exampleZh}` : ''}
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {quickAiError && <p className="text-caption text-bad">{quickAiError}</p>}
                    <Input
                      size="sm"
                      value={quickCustomDef}
                      onChange={(e) => setQuickCustomDef(e.target.value)}
                      placeholder={
                        quickResult.aiAvailable
                          ? '词典未收录，可点击右侧「AI 查词」或手动输入中文释义'
                          : '词典未收录，请输入中文释义（在设置中配置 AI 后可自动查词）'
                      }
                      aria-label="自定义中文释义"
                    />
                  </div>
                )}
              </div>

              <div className="flex shrink-0 items-center gap-2">
                {quickResult.aiAvailable && !quickAiLoading && (
                  <Button
                    size="sm"
                    variant="subtle"
                    leftIcon={<SparklesIcon size="xs" />}
                    onClick={() =>
                      void handleQuickAiLookup(
                        quickQuery.trim() || quickResult.word,
                        quickResult.source === 'ai'
                      )
                    }
                  >
                    {quickResult.found
                      ? quickResult.source === 'ai'
                        ? 'AI 重查'
                        : 'AI 精解'
                      : quickAiError
                        ? '重试 AI 查词'
                        : 'AI 查词'}
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="primary"
                  loading={quickAdding}
                  disabled={quickAdding || quickAiLoading}
                  onClick={() => void handleQuickAdd()}
                >
                  + 加入生词本
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    abortQuickAi()
                    setQuickAiLoading(false)
                    setQuickAiError(null)
                    setQuickResult(null)
                  }}
                >
                  收起
                </Button>
              </div>
            </div>
            )}
          </Collapsible>
        </Surface>

        {/* 筛选与搜索栏 */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3.5">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="生词状态筛选">
            {FILTER_TABS.map((tab) => {
              const active = filter === tab.id
              return (
                <button
                  key={tab.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setFilter(tab.id)}
                  className={cn(
                    'inline-flex min-h-8 items-center gap-1.5 rounded-ctl border px-3 py-1 text-fine font-medium transition-colors',
                    active
                      ? 'border-accent bg-accent-soft text-accent'
                      : 'border-transparent text-ink-3 hover:bg-surface-sunken hover:text-ink'
                  )}
                >
                  <span>{tab.label}</span>
                  {tab.id === 'due' && dueItems.length > 0 && (
                    <Badge tone="brand" className="tnum px-1.5 py-0 text-micro leading-4">
                      {dueItems.length}
                    </Badge>
                  )}
                </button>
              )
            })}
          </div>

          <Input
            type="search"
            size="sm"
            aria-label="搜索生词或释义"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="搜索单词或释义…"
            leftIcon={<SearchIcon size="sm" />}
            containerClassName="w-60"
          />
        </div>

        {/* 列表渲染 */}
        {loading && <PageLoadingState title="正在读取生词本…" />}

        {!loading && items !== null && items.length === 0 && (
          hasActiveFilter ? (
            <EmptyState
              title="没有符合条件的生词"
              hint="尝试清空搜索词或切换回全部生词查看。"
              action={
                <Button
                  size="sm"
                  variant="subtle"
                  onClick={() => {
                    setFilter('all')
                    setSearch('')
                  }}
                >
                  查看全部生词
                </Button>
              }
            />
          ) : (
            <EmptyState
              title="生词本还是空的"
              hint="在真题听力原文中选中任意单词，点击「一键加入生词本」，即可在这里管理与复习。"
              action={
                onGoLibrary ? (
                  <Button variant="primary" onClick={onGoLibrary}>
                    前往听力真题练习
                  </Button>
                ) : undefined
              }
            />
          )
        )}

        {!loading && items !== null && items.length > 0 && (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {items.map((item, idx) => {
              const isDue = item.srsDueAt && new Date(item.srsDueAt).getTime() <= Date.now()
              const mastery = getMasteryInfo(item)
              return (
                <div
                  key={item.id}
                  className="rise-stagger flex"
                  style={{ '--stagger-i': idx } as CSSProperties}
                >
                <Surface
                  elevation="raised"
                  padding="md"
                  className="flex min-h-32 w-full flex-col justify-between transition-[border-color,box-shadow] duration-150 hover:border-line-strong"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 flex-wrap items-baseline gap-2">
                        <span
                          lang="en"
                          className="selectable font-serif text-title font-semibold tracking-tight text-ink"
                        >
                          {item.word}
                        </span>
                        {item.phonetic && (
                          <span className="selectable font-mono text-fine text-ink-3">
                            {item.phonetic}
                          </span>
                        )}
                        <USPronounceButton word={item.word} compact />
                      </div>

                      <div className="shrink-0">
                        {isDue ? (
                          <Badge tone="bad">今日待复习</Badge>
                        ) : (
                          <Badge tone={mastery.badgeTone}>{mastery.label}</Badge>
                        )}
                      </div>
                    </div>

                    <p className="selectable mt-2 whitespace-pre-wrap text-body leading-relaxed text-ink-2">
                      {item.definition}
                    </p>
                    {item.sourceContext && (
                      <p
                        lang="en"
                        title={item.sourceContext}
                        className="selectable mt-2 line-clamp-2 rounded-xs bg-surface-sunken px-2 py-1 text-caption text-ink-3"
                      >
                        {item.sourceContext}
                      </p>
                    )}
                  </div>

                  <div className="mt-4 space-y-2 border-t border-line pt-2.5">
                    <div className="h-1 w-full overflow-hidden rounded-pill bg-surface-sunken">
                      <div className={cn('h-full rounded-pill', mastery.pctClass, mastery.barClass)} />
                    </div>
                    <div className="flex items-center justify-between gap-2 text-caption text-ink-3">
                      <span className="tnum font-mono">
                        {item.srsReps} 轮 · 间隔 {item.srsIntervalDays} 天
                      </span>
                      <Button
                        size="xs"
                        variant="ghost"
                        leftIcon={<TrashIcon size="xs" />}
                        onClick={() => setPendingDeleteItem(item)}
                        className="text-ink-3 hover:bg-bad-soft hover:text-bad"
                      >
                        移出
                      </Button>
                    </div>
                  </div>
                </Surface>
                </div>
              )
            })}
          </div>
        )}
      </div>
      )}

      {/* 原生 <dialog> 移出确认弹窗 */}
      <Dialog
        open={pendingDeleteItem !== null}
        onClose={() => {
          if (!deleting) setPendingDeleteItem(null)
        }}
        title="移出生词本"
        description="移出后该单词的 SM-2 记忆曲线记录也会同步清除。"
        size="sm"
        footer={
          <>
            <Button
              variant="ghost"
              size="sm"
              disabled={deleting}
              onClick={() => setPendingDeleteItem(null)}
            >
              取消
            </Button>
            <Button
              variant="danger"
              size="sm"
              loading={deleting}
              onClick={() => void confirmDelete()}
            >
              确认移出
            </Button>
          </>
        }
      >
        <p className="text-body leading-relaxed text-ink-2">
          确定要将单词{' '}
          <strong lang="en" className="font-serif font-semibold text-ink">
            {pendingDeleteItem?.word}
          </strong>{' '}
          从生词本中移出吗？
        </p>
      </Dialog>
    </div>
  )
}
