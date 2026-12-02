import { useCallback, useEffect, useRef, useState } from 'react'
import type {
  WordbookId,
  WordbookSessionResult,
  WordbookStudyMode,
  WordbookWordCard
} from '@shared/types/domain'
import { call } from '../../lib/ipc'
import { cn } from '../../lib/cn'
import { speakUSWord, stopPronunciation, warmupUSVoices } from '../../lib/pronounce'
import {
  getEffectiveShortcutLabel,
  hasOpenModal,
  hasOpenPopover,
  isImeComposing,
  isShortcutCustomized,
  isShortcutRecording,
  isTextInputTarget,
  matchesShortcut
} from '../../lib/shortcuts'
import { useSettingsStore } from '../../stores/settings.store'
import { ContentContainer, PageHeader } from '../layout'
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  Badge,
  Button,
  CheckCircleIcon,
  Dialog,
  Kbd,
  Segmented,
  Surface,
  toast,
  type SegmentedOption
} from '../ui'
import { AutoPronounceToggle, USPronounceButton } from './PronounceControls'
import SpellingTrainer from './SpellingTrainer'

const sessionIdMap = new WeakMap<WordbookSessionResult, number>()
let nextSessionId = 1

function getSessionId(session: WordbookSessionResult): number {
  let id = sessionIdMap.get(session)
  if (!id) {
    id = nextSessionId++
    sessionIdMap.set(session, id)
  }
  return id
}

interface VocabSessionPlayerProps {
  initialSession: WordbookSessionResult
  onExit: () => void
  onSwitchMode: (bookId: WordbookId, mode: WordbookStudyMode) => void
}

const MODE_OPTIONS: SegmentedOption<WordbookStudyMode>[] = [
  { label: '极速翻卡', value: 'flashcard' },
  { label: '四选一快刷', value: 'choice' },
  { label: '听音拼写', value: 'spelling' }
]

const FLASHCARD_RATINGS = [
  {
    key: '1',
    rating: 0,
    label: '忘光',
    sub: '重新安排',
    cls: 'border-bad/30 bg-bad-soft text-bad hover:bg-bad hover:text-bad-ink'
  },
  {
    key: '2',
    rating: 2,
    label: '模糊',
    sub: '1 天后再测',
    cls: 'border-warn/30 bg-warn-soft text-warn hover:bg-warn hover:text-warn-ink'
  },
  {
    key: '3',
    rating: 4,
    label: '认识',
    sub: '按曲线推进',
    cls: 'border-accent/30 bg-accent-soft text-accent hover:bg-accent hover:text-accent-ink'
  },
  {
    key: '4',
    rating: 5,
    label: '秒答',
    sub: '拉长间隔',
    cls: 'border-ok/30 bg-ok-soft text-ok hover:bg-ok hover:text-ok-ink'
  }
] as const

export default function VocabSessionPlayer({
  initialSession,
  onExit,
  onSwitchMode
}: VocabSessionPlayerProps): React.JSX.Element {
  const vocabAutoPronounceUS = useSettingsStore((s) => s.vocabAutoPronounceUS)
  const customShortcuts = useSettingsStore((s) => s.customShortcuts)
  const [activeSession, setActiveSession] = useState<WordbookSessionResult>(initialSession)
  const [queue, setQueue] = useState<WordbookWordCard[]>(initialSession.queue)
  const [index, setIndex] = useState(0)
  const [isFlipped, setIsFlipped] = useState(false)
  const [selectedChoice, setSelectedChoice] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [pendingSwitchMode, setPendingSwitchMode] = useState<WordbookStudyMode | null>(null)
  const [addedToPersonal, setAddedToPersonal] = useState<Record<string, boolean>>({})
  const [stats, setStats] = useState({
    reviewed: 0,
    masteredOrCorrect: 0,
    requeued: 0,
    autoAddedWrong: 0
  })

  const cardStartedAtRef = useRef<number>(Date.now())
  const submittingRef = useRef(false)
  const lastAutoSpokenKeyRef = useRef<string>('')
  const lastCardKeyRef = useRef<string>('')
  const addedToPersonalRef = useRef<Set<string>>(new Set())
  const addingToPersonalRef = useRef<Set<string>>(new Set())
  const sessionSeqRef = useRef(0)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    warmupUSVoices()
    return () => {
      mountedRef.current = false
      sessionSeqRef.current += 1
      stopPronunciation()
      lastAutoSpokenKeyRef.current = ''
      lastCardKeyRef.current = ''
    }
  }, [])

  useEffect(() => {
    sessionSeqRef.current += 1
    submittingRef.current = false
    stopPronunciation()
    lastAutoSpokenKeyRef.current = ''
    lastCardKeyRef.current = ''
    addedToPersonalRef.current.clear()
    addingToPersonalRef.current.clear()
    setAddedToPersonal({})
    setActiveSession(initialSession)
    setQueue(initialSession.queue)
    setIndex(0)
    setIsFlipped(false)
    setSelectedChoice(null)
    setSubmitting(false)
    setStats({ reviewed: 0, masteredOrCorrect: 0, requeued: 0, autoAddedWrong: 0 })
    cardStartedAtRef.current = Date.now()
  }, [initialSession])

  const sessionId = getSessionId(initialSession)
  const currentCard = queue[index]
  const currentCardWord = currentCard?.word ?? null
  const isCompleted = index >= queue.length

  useEffect(() => {
    if (!currentCardWord || initialSession.mode === 'spelling') return
    cardStartedAtRef.current = Date.now()
    setIsFlipped(false)
    setSelectedChoice(null)
  }, [index, currentCardWord, initialSession.mode])

  // 全模式（极速翻卡 / 四选一 / 听音拼写）进词与切词时自动播放美式发音
  useEffect(() => {
    if (activeSession !== initialSession) return
    if (isCompleted || !currentCard) {
      stopPronunciation()
      return
    }
    const cardKey = `book:${getSessionId(initialSession)}:${initialSession.mode}:${index}:${currentCard.word}`
    if (!vocabAutoPronounceUS) {
      if (lastCardKeyRef.current !== cardKey) {
        lastCardKeyRef.current = cardKey
        stopPronunciation()
      }
      lastAutoSpokenKeyRef.current = ''
      return
    }
    lastCardKeyRef.current = cardKey
    if (lastAutoSpokenKeyRef.current === cardKey) return
    lastAutoSpokenKeyRef.current = cardKey
    speakUSWord(currentCard.word, { dedupeKey: cardKey })
  }, [vocabAutoPronounceUS, activeSession, initialSession, isCompleted, index, currentCard])

  const advance = useCallback(() => {
    setIndex((i) => i + 1)
    setIsFlipped(false)
    setSelectedChoice(null)
    cardStartedAtRef.current = Date.now()
  }, [])

  const submitReview = useCallback(
    async (rating: number, requeueOnFail = false) => {
      if (!currentCard || submittingRef.current || submitting) return
      const reqSeq = sessionSeqRef.current
      const card = currentCard
      submittingRef.current = true
      setSubmitting(true)
      const elapsed = Math.min(600_000, Math.max(1000, Date.now() - cardStartedAtRef.current))
      try {
        await call(() =>
          window.api.vocab.submitBookReview({
            bookId: card.bookId,
            word: card.word,
            rating,
            durationMs: elapsed
          })
        )
        if (!mountedRef.current || sessionSeqRef.current !== reqSeq) return
        if (requeueOnFail) {
          setQueue((prev) => [...prev, card])
          setStats((s) => ({ ...s, reviewed: s.reviewed + 1, requeued: s.requeued + 1 }))
        } else {
          setStats((s) => ({
            ...s,
            reviewed: s.reviewed + 1,
            masteredOrCorrect: s.masteredOrCorrect + (rating >= 3 ? 1 : 0)
          }))
        }
        advance()
      } catch (e) {
        if (mountedRef.current && sessionSeqRef.current === reqSeq) {
          toast.error(`提交学习进度失败：${e instanceof Error ? e.message : String(e)}`)
        }
      } finally {
        if (sessionSeqRef.current === reqSeq) {
          submittingRef.current = false
        }
        if (mountedRef.current && sessionSeqRef.current === reqSeq) {
          setSubmitting(false)
        }
      }
    },
    [currentCard, submitting, advance]
  )

  const handleMarkFamiliar = useCallback(async () => {
    if (!currentCard || submittingRef.current || submitting) return
    const reqSeq = sessionSeqRef.current
    const card = currentCard
    submittingRef.current = true
    setSubmitting(true)
    try {
      await call(() => window.api.vocab.markFamiliar(card.bookId, card.word))
      if (!mountedRef.current || sessionSeqRef.current !== reqSeq) return
      toast.success(`已将 "${card.word}" 标熟跳过`)
      setStats((s) => ({
        ...s,
        reviewed: s.reviewed + 1,
        masteredOrCorrect: s.masteredOrCorrect + 1
      }))
      advance()
    } catch (e) {
      if (mountedRef.current && sessionSeqRef.current === reqSeq) {
        toast.error(`标熟失败：${e instanceof Error ? e.message : String(e)}`)
      }
    } finally {
      if (sessionSeqRef.current === reqSeq) {
        submittingRef.current = false
      }
      if (mountedRef.current && sessionSeqRef.current === reqSeq) {
        setSubmitting(false)
      }
    }
  }, [currentCard, submitting, advance])

  const addCardToPersonal = useCallback(
    async (card: WordbookWordCard, reason: 'manual' | 'choice-wrong'): Promise<void> => {
      const key = card.word
      const reqSeq = sessionSeqRef.current
      if (addedToPersonalRef.current.has(key) || addingToPersonalRef.current.has(key)) return
      addingToPersonalRef.current.add(key)
      try {
        await call(() =>
          window.api.vocab.add({
            word: card.word,
            phonetic: card.phonetic || null,
            definition: card.definition,
            sourceContext: card.exampleEn || null
          })
        )
        if (!mountedRef.current || sessionSeqRef.current !== reqSeq) return
        addedToPersonalRef.current.add(key)
        setAddedToPersonal((prev) => ({ ...prev, [key]: true }))
        if (reason === 'choice-wrong') {
          setStats((s) => ({ ...s, autoAddedWrong: s.autoAddedWrong + 1 }))
          toast.info(`已自动将答错词「${card.word}」加入生词本`, { durationMs: 2200 })
        } else {
          toast.success(`已加入「我的生词本」`)
        }
      } catch (e) {
        if (mountedRef.current && sessionSeqRef.current === reqSeq) {
          toast.error(`加入生词本失败：${e instanceof Error ? e.message : String(e)}`)
        }
      } finally {
        if (sessionSeqRef.current === reqSeq) {
          addingToPersonalRef.current.delete(key)
        }
      }
    },
    []
  )

  const handleAddToPersonal = async (): Promise<void> => {
    if (!currentCard) return
    await addCardToPersonal(currentCard, 'manual')
  }

  const handlePickChoice = useCallback(
    (chosenWord: string) => {
      if (!currentCard || selectedChoice !== null || submittingRef.current || submitting) return
      setSelectedChoice(chosenWord)
      if (chosenWord !== currentCard.word) {
        void addCardToPersonal(currentCard, 'choice-wrong')
      }
    },
    [currentCard, selectedChoice, submitting, addCardToPersonal]
  )

  const handleConfirmChoiceNext = useCallback(() => {
    if (!currentCard || selectedChoice === null || submittingRef.current || submitting) return
    const isRight = selectedChoice === currentCard.word
    void submitReview(isRight ? 4 : 1, !isRight)
  }, [currentCard, selectedChoice, submitting, submitReview])

  // 键盘快捷键支持
  useEffect(() => {
    if (isCompleted || !currentCard) return
    const onKeyDown = (e: KeyboardEvent): void => {
      if (isImeComposing(e) || isShortcutRecording() || hasOpenModal() || hasOpenPopover()) return

      if (initialSession.mode === 'spelling') return
      if (isTextInputTarget(e.target)) return

      const custom = useSettingsStore.getState().customShortcuts

      if (matchesShortcut(e, 'vocab.pronounce', custom)) {
        e.preventDefault()
        speakUSWord(currentCard.word)
        return
      }

      if (matchesShortcut(e, 'vocab.markFamiliar', custom)) {
        e.preventDefault()
        void handleMarkFamiliar()
        return
      }

      if (initialSession.mode === 'flashcard') {
        if (!isFlipped && matchesShortcut(e, 'vocab.flipOrNext', custom)) {
          e.preventDefault()
          setIsFlipped(true)
          return
        }
        if (e.ctrlKey || e.metaKey || e.altKey) return
        if (isFlipped) {
          const hit = FLASHCARD_RATINGS.find((r) => r.key === e.key)
          if (hit) {
            e.preventDefault()
            void submitReview(hit.rating, hit.rating === 0)
          }
        }
      } else if (initialSession.mode === 'choice') {
        if (selectedChoice !== null) {
          const matchedFlipOrNext = matchesShortcut(e, 'vocab.flipOrNext', custom)
          const matchedDefaultArrowRight =
            !isShortcutCustomized('vocab.flipOrNext', custom) &&
            e.key === 'ArrowRight' &&
            !e.ctrlKey &&
            !e.metaKey &&
            !e.altKey
          if (matchedFlipOrNext || matchedDefaultArrowRight) {
            e.preventDefault()
            handleConfirmChoiceNext()
          }
          return
        }
        if (e.ctrlKey || e.metaKey || e.altKey) return
        if (currentCard.choices) {
          const idx = ['1', '2', '3', '4'].indexOf(e.key)
          if (idx >= 0 && currentCard.choices[idx]) {
            e.preventDefault()
            handlePickChoice(currentCard.choices[idx]!.word)
          }
        }
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [
    isCompleted,
    currentCard,
    initialSession.mode,
    isFlipped,
    selectedChoice,
    handleMarkFamiliar,
    submitReview,
    handlePickChoice,
    handleConfirmChoiceNext
  ])

  const pronounceLabel = getEffectiveShortcutLabel('vocab.pronounce', customShortcuts, '')
  const familiarLabel = getEffectiveShortcutLabel('vocab.markFamiliar', customShortcuts, '')
  const flipOrNextLabel = getEffectiveShortcutLabel('vocab.flipOrNext', customShortcuts, '')
  const flipOrNextCustomized = isShortcutCustomized('vocab.flipOrNext', customShortcuts)
  const choiceNextHint = flipOrNextLabel ? (
    flipOrNextCustomized ? (
      <Kbd>{flipOrNextLabel}</Kbd>
    ) : (
      <>
        <Kbd>Enter</Kbd> / <Kbd>Space</Kbd>
      </>
    )
  ) : null

  return (
    <ContentContainer width="read" className="rise space-y-4">
      <PageHeader
        eyebrow="06 · WORDBOOK TRAINER"
        title={initialSession.book.title}
        aside={!isCompleted ? `${index + 1} / ${queue.length}` : '已完成'}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <AutoPronounceToggle />
            <Segmented
              aria-label="切换背词模式"
              options={MODE_OPTIONS}
              value={initialSession.mode}
              onChange={(m) => {
                if (m === initialSession.mode) return
                if (!isCompleted && stats.reviewed >= 1) {
                  setPendingSwitchMode(m)
                  return
                }
                onSwitchMode(initialSession.book.id, m)
              }}
            />
            <Button
              variant="subtle"
              size="sm"
              leftIcon={<ArrowLeftIcon size="sm" />}
              onClick={() => {
                stopPronunciation()
                onExit()
              }}
            >
              返回词书
            </Button>
          </div>
        }
      />

      {queue.length === 0 || isCompleted ? (
        <Surface
          elevation="raised"
          padding="lg"
          className="rise-subtle flex min-h-96 flex-col items-center justify-center py-12 text-center"
        >
          <div className="pop-in mb-4 flex h-14 w-14 items-center justify-center rounded-pill border border-ok/30 bg-ok-soft text-ok">
            <CheckCircleIcon size="lg" />
          </div>
          <h2 className="text-heading font-semibold text-ink">
            {queue.length === 0 ? '今日学习任务已清零' : '本轮词书训练已完成'}
          </h2>
          <p className="mt-2 max-w-md text-body text-ink-3">
            {queue.length === 0
              ? '今日到期复习与新词额度均已完成。你可以返回选择加练新词或切换其他词书。'
              : `本轮共巩固 ${stats.reviewed} 词次（通过 ${stats.masteredOrCorrect} 词，错词重刷 ${stats.requeued} 次${stats.autoAddedWrong > 0 ? `，${stats.autoAddedWrong} 个错词已自动加入生词本` : ''}），SM-2 已自动刷新下次复习间隔。`}
          </p>
          <div className="mt-6 flex gap-3">
            <Button variant="primary" onClick={onExit}>
              返回词汇中心
            </Button>
          </div>
        </Surface>
      ) : (
        currentCard && (
          <Surface
            elevation="raised"
            padding="lg"
            className="flex min-h-96 flex-col justify-between"
          >
            {/* 顶部进度与词头标签 */}
            <div className="mb-4 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-caption text-ink-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge tone={currentCard.isNew ? 'brand' : 'warn'}>
                    {currentCard.isNew ? '今日新词' : `复习 · 第 ${currentCard.srsReps} 轮`}
                  </Badge>
                  {currentCard.examFreq > 0 && (
                    <Badge tone="neutral" className="tnum">
                      真题出现 {currentCard.examFreq} 次
                    </Badge>
                  )}
                  {currentCard.pos && currentCard.pos !== 'other' && (
                    <Badge tone="neutral">{currentCard.pos}</Badge>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  <Button
                    size="xs"
                    variant="ghost"
                    disabled={!!addedToPersonal[currentCard.word]}
                    onClick={() => void handleAddToPersonal()}
                  >
                    {addedToPersonal[currentCard.word] ? '已入生词本' : '+ 生词本'}
                  </Button>
                  {initialSession.mode !== 'spelling' && (
                    <Button
                      size="xs"
                      variant="ghost"
                      disabled={submitting}
                      onClick={() => void handleMarkFamiliar()}
                      title={familiarLabel ? `太简单直接跳过 (${familiarLabel})` : '太简单直接跳过'}
                    >
                      {familiarLabel ? `标熟 (${familiarLabel})` : '标熟'}
                    </Button>
                  )}
                </div>
              </div>

              <div className="h-1.5 w-full overflow-hidden rounded-pill bg-surface-sunken">
                <div
                  className="h-full rounded-pill bg-accent transition-[width] duration-200"
                  style={{ width: `${Math.round(((index + 1) / queue.length) * 100)}%` }}
                />
              </div>
            </div>

            {/* 模式 1：极速翻卡 */}
            {initialSession.mode === 'flashcard' && (
              <div
                key={`${sessionId}-${index}-${currentCard.word}-flash`}
                className="card-slide-in flex flex-1 flex-col justify-between text-center"
              >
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

                {isFlipped ? (
                  <div className="rise my-6 space-y-4 border-t border-line pt-5 text-left">
                    <div>
                      <p className="font-mono text-caption uppercase tracking-wider text-ink-3">
                        释义
                      </p>
                      <p className="selectable mt-1 text-title font-medium leading-relaxed text-ink">
                        {currentCard.definition}
                      </p>
                    </div>

                    {currentCard.exampleEn && (
                      <div className="rounded-ctl border border-line bg-surface-sunken/70 p-3.5 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-micro uppercase tracking-wider text-accent">
                            真题原句语境
                          </span>
                          {currentCard.sourcePaper && (
                            <span className="text-micro text-ink-3">{currentCard.sourcePaper}</span>
                          )}
                        </div>
                        <p lang="en" className="selectable font-serif text-body leading-relaxed text-ink">
                          {currentCard.exampleEn}
                        </p>
                        {currentCard.exampleZh && (
                          <p className="selectable text-fine text-ink-3">{currentCard.exampleZh}</p>
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="my-10 flex flex-col items-center gap-2.5">
                    <Button
                      variant="outline"
                      size="lg"
                      onClick={() => {
                        setIsFlipped(true)
                      }}
                    >
                      显示释义与真题例句
                    </Button>
                    {(flipOrNextLabel || pronounceLabel || familiarLabel) && (
                      <span className="flex flex-wrap items-center justify-center gap-1.5 text-caption text-ink-3">
                        {flipOrNextLabel && (
                          <>
                            按 <Kbd>{flipOrNextCustomized ? flipOrNextLabel : 'Space'}</Kbd> 翻面
                          </>
                        )}
                        {flipOrNextLabel && (pronounceLabel || familiarLabel) && ' · '}
                        {pronounceLabel && (
                          <>
                            <Kbd>{pronounceLabel}</Kbd> 重播美音
                          </>
                        )}
                        {pronounceLabel && familiarLabel && ' · '}
                        {familiarLabel && (
                          <>
                            <Kbd>{familiarLabel}</Kbd> 标熟跳过
                          </>
                        )}
                      </span>
                    )}
                  </div>
                )}

                {isFlipped && (
                  <div className="rise-subtle mt-auto border-t border-line pt-4">
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                      {FLASHCARD_RATINGS.map((r) => (
                        <button
                          key={r.key}
                          type="button"
                          disabled={submitting}
                          onClick={() => void submitReview(r.rating, r.rating === 0)}
                          className={cn(
                            'flex min-h-14 flex-col items-center justify-center rounded-ctl border px-2 py-2 transition-[transform,color,background-color] duration-150 motion-safe:hover:-translate-y-0.5 disabled:opacity-50',
                            r.cls
                          )}
                        >
                          <span className="text-body font-semibold">
                            <Kbd className="mr-1 text-micro">{r.key}</Kbd>
                            {r.label}
                          </span>
                          <span className="mt-0.5 text-micro opacity-80">{r.sub}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* 模式 2：四选一快刷 */}
            {initialSession.mode === 'choice' && (
              <div
                key={`${sessionId}-${index}-${currentCard.word}-choice`}
                className="card-slide-in flex flex-1 flex-col justify-between space-y-6"
              >
                <div className="pt-4 text-center">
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
                    <p className="mt-1 font-mono text-body text-ink-3">{currentCard.phonetic}</p>
                  )}
                </div>

                <div className="space-y-2.5">
                  {(currentCard.choices ?? []).map((opt, idx) => {
                    const isPicked = selectedChoice === opt.word
                    const isAnswer = opt.word === currentCard.word
                    const showResult = selectedChoice !== null

                    return (
                      <button
                        key={opt.word}
                        type="button"
                        disabled={showResult || submitting}
                        onClick={() => handlePickChoice(opt.word)}
                        className={cn(
                          'flex w-full items-center gap-3 rounded-ctl border px-4 py-3 text-left transition-colors',
                          !showResult &&
                            'border-line bg-surface-sunken/50 hover:border-accent hover:bg-accent-soft/40',
                          showResult && isAnswer && 'border-ok bg-ok-soft text-ok',
                          showResult && isPicked && !isAnswer && 'border-bad bg-bad-soft text-bad',
                          showResult && !isPicked && !isAnswer && 'border-line opacity-55'
                        )}
                      >
                        <Kbd className="shrink-0 font-mono">{idx + 1}</Kbd>
                        <span className="flex-1 text-body leading-snug text-ink">
                          {opt.definition}
                        </span>
                      </button>
                    )
                  })}

                  {selectedChoice === null ? (
                    <p className="pt-1 text-center text-caption text-ink-3">
                      按 <Kbd>1</Kbd>–<Kbd>4</Kbd> 快速作答（答错自动入生词本）
                      {pronounceLabel && (
                        <>
                          {' '}
                          · <Kbd>{pronounceLabel}</Kbd> 重播美音
                        </>
                      )}
                      {familiarLabel && (
                        <>
                          {' '}
                          · <Kbd>{familiarLabel}</Kbd> 标熟跳过
                        </>
                      )}
                    </p>
                  ) : (
                    <div className="space-y-3 pt-2">
                      {currentCard.exampleEn && (
                        <div className="rise-subtle space-y-1 rounded-ctl border border-line bg-surface-sunken/70 p-3.5 text-left">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-micro uppercase tracking-wider text-accent">
                              真题原句语境
                            </span>
                            {currentCard.sourcePaper && (
                              <span className="text-micro text-ink-3">{currentCard.sourcePaper}</span>
                            )}
                          </div>
                          <p lang="en" className="selectable font-serif text-body leading-relaxed text-ink">
                            {currentCard.exampleEn}
                          </p>
                          {currentCard.exampleZh && (
                            <p className="selectable text-fine text-ink-3">{currentCard.exampleZh}</p>
                          )}
                        </div>
                      )}

                      <div className="rise-subtle flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
                        <div className="flex flex-wrap items-center gap-2" aria-live="polite">
                          {selectedChoice === currentCard.word ? (
                            <>
                              <Badge tone="ok">回答正确</Badge>
                              {choiceNextHint && (
                                <span className="text-caption text-ink-3">
                                  按 {choiceNextHint} 进入下一个
                                </span>
                              )}
                            </>
                          ) : (
                            <>
                              <Badge tone="bad">回答有误</Badge>
                              <span className="text-caption text-ink-3">
                                已安排本轮重刷
                                {choiceNextHint ? <> · 按 {choiceNextHint} 继续</> : null}
                              </span>
                            </>
                          )}
                        </div>

                        <Button
                          variant="primary"
                          size="md"
                          loading={submitting}
                          disabled={submitting}
                          rightIcon={<ArrowRightIcon size="sm" />}
                          onClick={handleConfirmChoiceNext}
                        >
                          {selectedChoice === currentCard.word && index + 1 >= queue.length
                            ? '完成本轮'
                            : '下一个'}
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* 模式 3：听音拼写 */}
            {initialSession.mode === 'spelling' && (
              <SpellingTrainer
                key={`${sessionId}-${index}-${currentCard.word}`}
                card={currentCard}
                submitting={submitting}
                onComplete={(rating) => void submitReview(rating, rating < 3)}
                onMarkFamiliar={() => void handleMarkFamiliar()}
              />
            )}
          </Surface>
        )
      )}

      <Dialog
        open={pendingSwitchMode !== null}
        onClose={() => setPendingSwitchMode(null)}
        size="sm"
        title="切换背词模式？"
        description={`本轮已背 ${stats.reviewed} 词（已记录到今日学习进度），切换模式将按新模式重新载入待学队列。`}
        footer={
          <>
            <Button size="sm" variant="ghost" onClick={() => setPendingSwitchMode(null)}>
              继续当前模式
            </Button>
            <Button
              size="sm"
              variant="primary"
              onClick={() => {
                const targetMode = pendingSwitchMode
                setPendingSwitchMode(null)
                if (targetMode) onSwitchMode(initialSession.book.id, targetMode)
              }}
            >
              确认切换
            </Button>
          </>
        }
      >
        <p className="text-body leading-relaxed text-ink-2">
          确定要切换到「
          <strong className="font-semibold text-ink">
            {MODE_OPTIONS.find((o) => o.value === pendingSwitchMode)?.label ?? ''}
          </strong>
          」吗？
        </p>
      </Dialog>
    </ContentContainer>
  )
}
