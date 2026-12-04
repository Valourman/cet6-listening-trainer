import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type {
  AttemptMode,
  AttemptResult,
  OptionLabel,
  PaperDetail,
  PaperOptionScanResult,
  PaperSummary,
  SectionCode,
  TranscriptLine
} from '@shared/types/domain'
import { call } from '../lib/ipc'
import { cn } from '../lib/cn'
import { playerEngine } from '../lib/player-engine'
import {
  prefersReducedMotion,
  runCircularThemeTransition,
  runViewTransition
} from '../lib/view-transition'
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
import { findNextStart, findPrevStart, toSentenceStarts } from '../lib/sentences'
import { useMockRules } from '../lib/mock-rules'
import { useAnnotationContext } from '../hooks/useAnnotationContext'
import { usePlayerStore } from '../stores/player.store'
import { useAttemptStore } from '../stores/attempt.store'
import { useSettingsStore } from '../stores/settings.store'
import Waveform from '../components/player/Waveform'
import PlayerControls from '../components/player/PlayerControls'
import LoopControls from '../components/player/LoopControls'
import QuestionList from '../components/player/QuestionList'
import TranscriptPanel from '../components/transcript/TranscriptPanel'
import AnswerSheet, { type AnswerSheetItem } from '../components/question/AnswerSheet'
import QuestionCard from '../components/question/QuestionCard'
import ElapsedTimer from '../components/question/ElapsedTimer'
import CountdownTimer from '../components/question/CountdownTimer'
import {
  Badge,
  Button,
  ChevronLeftIcon,
  Dialog,
  InlineAlert,
  Kbd,
  LockIcon,
  MoonIcon,
  Segmented,
  SunIcon,
  Surface,
  toast
} from '../components/ui'
import {
  AmbientMixerPopover,
  ContentContainer,
  PageErrorState,
  PageLoadingState
} from '../components/layout'
import { AnnotationPenButton } from '../components/annotation'
import OptionVocabModal from '../components/vocab/OptionVocabModal'
import AiOptionPreview from '../components/ai/AiOptionPreview'
import ResultPage from './ResultPage'

interface PlayerPageProps {
  paperId: number
  mode?: AttemptMode
  /** 来自真题库列表的首帧刊号缓存，确保进卷 View Transition 第 0ms 不闪烁「加载中…」 */
  initialPaper?: PaperSummary | null
  onBack: () => void
  onGoWrongBook?: () => void
  onOpenSettings?: () => void
  onSubmitted?: () => void
}

type LoadState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; detail: PaperDetail }

type NarrowTab = 'transcript' | 'questions'

export default function PlayerPage({
  paperId,
  mode = 'practice',
  initialPaper = null,
  onBack,
  onGoWrongBook,
  onOpenSettings,
  onSubmitted
}: PlayerPageProps): React.JSX.Element {
  const [state, setState] = useState<LoadState>({ status: 'loading' })
  const [audioError, setAudioError] = useState<string | null>(null)
  const [isAudioEnded, setIsAudioEnded] = useState(false)
  const [autoConfirmSubmit, setAutoConfirmSubmit] = useState(false)
  /** 默认进入 Studio 精听暗场；支持切换为跟随全局主题 */
  const [surfaceMode, setSurfaceMode] = useState<'studio' | undefined>('studio')
  /** 窄窗口 (<1060px) 下分栏切换 */
  const [narrowTab, setNarrowTab] = useState<NarrowTab>(mode === 'mock' ? 'questions' : 'transcript')
  /** 交卷后从成绩单切回原卷精听复盘时，强制切换为 practice 视图 */
  const [reviewingAfterSubmit, setReviewingAfterSubmit] = useState(false)

  const effectiveMode: AttemptMode = reviewingAfterSubmit ? 'practice' : mode
  const rules = useMockRules(effectiveMode, isAudioEnded)

  /** 浏览模式（只读看题） / 答题模式 */
  const [answering, setAnswering] = useState(false)
  const [starting, setStarting] = useState(false)
  const [startError, setStartError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [result, setResult] = useState<AttemptResult | null>(null)
  const [confirmExitMockOpen, setConfirmExitMockOpen] = useState(false)
  const [confirmExitPracticeOpen, setConfirmExitPracticeOpen] = useState(false)

  /** 选项扫描与听前辅助弹窗状态 */
  const [optionScan, setOptionScan] = useState<PaperOptionScanResult | null>(null)
  const [scanLoading, setScanLoading] = useState(false)
  const [scanError, setScanError] = useState<string | null>(null)
  const [vocabModalOpen, setVocabModalOpen] = useState(false)
  const [aiPreviewSection, setAiPreviewSection] = useState<SectionCode | null>(null)

  const answers = useAttemptStore((s) => s.answers)
  const currentIndex = useAttemptStore((s) => s.currentIndex)
  const startedAt = useAttemptStore((s) => s.startedAt)
  const customShortcuts = useSettingsStore((s) => s.customShortcuts)

  const answeredCount = useMemo(
    () => Object.values(answers).filter((r) => Boolean(r?.selectedLabel)).length,
    [answers]
  )

  /** 当前会话 id。放 ref 是为了让卸载清理读到最新值而不触发重渲染 */
  const attemptIdRef = useRef<number | null>(null)
  const submittedRef = useRef(false)
  const mountedRef = useRef(true)
  const paperIdRef = useRef(paperId)
  paperIdRef.current = paperId
  const loadSeqRef = useRef(0)
  const rightColRef = useRef<HTMLDivElement | null>(null)
  /** 全真模考每卷只自动启动一次，避免退出模考或 start 失败时陷入死循环 */
  const autoStartedMockRef = useRef(false)

  const abandonIfNeeded = useCallback(() => {
    const id = attemptIdRef.current
    if (id === null || submittedRef.current) return
    attemptIdRef.current = null
    void call(() => window.api.attempt.abandon(id)).catch(() => {})
  }, [])

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      abandonIfNeeded()
      usePlayerStore.getState().reset()
    }
  }, [abandonIfNeeded])

  useEffect(() => {
    const onBeforeUnload = (): void => abandonIfNeeded()
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [abandonIfNeeded])

  const loadPaperDetail = useCallback(() => {
    const seq = ++loadSeqRef.current
    setState({ status: 'loading' })
    setAudioError(null)
    setIsAudioEnded(false)
    setAutoConfirmSubmit(false)
    setResult(null)
    setReviewingAfterSubmit(false)
    setOptionScan(null)
    setScanError(null)
    setVocabModalOpen(false)
    setAiPreviewSection(null)
    setAnswering(false)
    setSubmitError(null)
    setStartError(null)
    setConfirmExitMockOpen(false)
    setConfirmExitPracticeOpen(false)
    setNarrowTab(mode === 'mock' ? 'questions' : 'transcript')
    attemptIdRef.current = null
    submittedRef.current = false
    autoStartedMockRef.current = false
    usePlayerStore.getState().reset()
    useAttemptStore.getState().reset()

    call(() => window.api.paper.detail(paperId))
      .then((detail) => {
        if (mountedRef.current && seq === loadSeqRef.current) {
          setState({ status: 'ready', detail })
        }
      })
      .catch((error: unknown) => {
        if (!mountedRef.current || seq !== loadSeqRef.current) return
        setState({
          status: 'error',
          message: error instanceof Error ? error.message : String(error)
        })
      })
  }, [paperId, mode])

  useEffect(() => {
    loadPaperDetail()
    return () => {
      loadSeqRef.current += 1
    }
  }, [loadPaperDetail])

  const detail = state.status === 'ready' ? state.detail : null

  const questions = useMemo(() => {
    if (!detail) return []
    return detail.sections
      .flatMap((section) => section.questions)
      .slice()
      .sort((a, b) => a.qNo - b.qNo)
  }, [detail])

  const sheetItems = useMemo<AnswerSheetItem[]>(() => {
    if (!detail) return []
    const sectionByQuestionId = new Map<number, 'A' | 'B' | 'C'>()
    for (const section of detail.sections) {
      for (const question of section.questions) sectionByQuestionId.set(question.id, section.code)
    }
    return questions.map((question, index) => ({
      index,
      questionId: question.id,
      qNo: question.qNo,
      section: sectionByQuestionId.get(question.id) ?? 'A'
    }))
  }, [detail, questions])

  const allSentences = useMemo<TranscriptLine[]>(() => {
    if (!detail) return []
    return detail.sections.flatMap((section) => section.transcripts)
  }, [detail])

  const sentenceStarts = useMemo(() => {
    if (allSentences.length === 0) return []
    return toSentenceStarts(allSentences)
  }, [allSentences])

  const audioUrl = detail?.audio?.audioUrl ?? null
  const currentQuestion = questions[currentIndex] ?? null

  useAnnotationContext(
    answering && currentQuestion
      ? `player:${paperId}:q:${currentQuestion.id}`
      : `player:${paperId}:preview`,
    20
  )

  const loadOptionScan = useCallback(async () => {
    if (!rules.allowOptionAid) return
    setScanLoading(true)
    setScanError(null)
    try {
      const res = await call(() => window.api.vocab.scanOptions(paperId))
      if (mountedRef.current && paperIdRef.current === paperId) {
        setOptionScan(res)
      }
    } catch (error) {
      if (mountedRef.current && paperIdRef.current === paperId) {
        setScanError(error instanceof Error ? error.message : String(error))
      }
    } finally {
      if (mountedRef.current && paperIdRef.current === paperId) {
        setScanLoading(false)
      }
    }
  }, [paperId, rules.allowOptionAid])

  useEffect(() => {
    if (state.status === 'ready' && rules.allowOptionAid) {
      void loadOptionScan()
    }
  }, [state.status, rules.allowOptionAid, loadOptionScan])

  const currentQuestionSection = useMemo<SectionCode>(() => {
    if (!detail || !currentQuestion) return 'A'
    for (const sec of detail.sections) {
      if (sec.questions.some((q) => q.id === currentQuestion.id)) {
        return sec.code
      }
    }
    return 'A'
  }, [detail, currentQuestion])

  const startAttempt = useCallback(async () => {
    if (questions.length === 0) return
    setStarting(true)
    setStartError(null)
    setIsAudioEnded(false)
    setAutoConfirmSubmit(false)
    try {
      const { attemptId } = await call(() =>
        window.api.attempt.start({ paperId, mode: effectiveMode })
      )
      if (!mountedRef.current || paperIdRef.current !== paperId) {
        void call(() => window.api.attempt.abandon(attemptId)).catch(() => {})
        return
      }
      attemptIdRef.current = attemptId
      submittedRef.current = false
      useAttemptStore.getState().begin(
        attemptId,
        paperId,
        questions.map((question) => question.id)
      )
      setAnswering(true)
      setNarrowTab('questions')
      if (effectiveMode === 'mock') {
        playerEngine.setRate(1)
        playerEngine.seekMs(0)
        playerEngine.play()
      }
    } catch (error) {
      if (mountedRef.current && paperIdRef.current === paperId) {
        setStartError(error instanceof Error ? error.message : String(error))
      }
    } finally {
      if (mountedRef.current && paperIdRef.current === paperId) {
        setStarting(false)
      }
    }
  }, [paperId, effectiveMode, questions])

  useEffect(() => {
    if (
      effectiveMode === 'mock' &&
      state.status === 'ready' &&
      !autoStartedMockRef.current &&
      !answering &&
      !starting &&
      !attemptIdRef.current &&
      questions.length > 0
    ) {
      autoStartedMockRef.current = true
      void startAttempt()
    }
  }, [effectiveMode, state.status, answering, starting, questions.length, startAttempt])

  const handleAudioFinish = useCallback(() => {
    if (rules.isMock) {
      setIsAudioEnded(true)
      playerEngine.pause()
      setAutoConfirmSubmit(true)
    }
  }, [rules.isMock])

  const handleAudioReady = useCallback(() => {
    if (rules.isMock) {
      playerEngine.setRate(1)
      playerEngine.seekMs(0)
      if (answering) {
        playerEngine.play()
      }
    }
  }, [rules.isMock, answering])

  const submitAttempt = useCallback(async () => {
    const id = attemptIdRef.current ?? useAttemptStore.getState().attemptId
    if (id === null) {
      setSubmitError('作答会话已失效，请退出答题后重新开始。')
      return
    }
    if (submitting) return
    setSubmitting(true)
    setSubmitError(null)
    try {
      const payload = useAttemptStore.getState().buildAnswers()
      const submitted = await call(() =>
        window.api.attempt.submit({ attemptId: id, answers: payload })
      )
      if (!mountedRef.current) return
      submittedRef.current = true
      runViewTransition({
        kind: 'leave-paper',
        skipIfModalOpen: false,
        update: () => {
          setResult(submitted)
          setAnswering(false)
          onSubmitted?.()
        }
      })
      toast.success('已交卷，成绩单已生成')
    } catch (error) {
      if (!mountedRef.current) return
      const message = error instanceof Error ? error.message : String(error)
      const conflict = (error as { code?: string }).code === 'CONFLICT'
      setSubmitError(conflict ? `交卷被拦截：${message}` : `交卷失败：${message}`)
    } finally {
      if (mountedRef.current) {
        setSubmitting(false)
      }
    }
  }, [submitting, onSubmitted])

  const exitAnswering = useCallback(() => {
    abandonIfNeeded()
    playerEngine.pause()
    useAttemptStore.getState().reset()
    setSubmitError(null)
    setIsAudioEnded(false)
    setAutoConfirmSubmit(false)
    setAnswering(false)
  }, [abandonIfNeeded])

  // 快捷键：挂载时绑定、卸载时解绑，Escape 先检查 hasOpenPopover() 防误清 A-B 复读
  useEffect(() => {
    if (!detail || !audioUrl) return

    const jumpSentence = (direction: -1 | 1): void => {
      if (sentenceStarts.length === 0 || !rules.canSeek) return
      const currentMs = usePlayerStore.getState().currentTimeMs
      const target =
        direction === 1
          ? findNextStart(sentenceStarts, currentMs)
          : findPrevStart(sentenceStarts, currentMs)
      if (target === null) return
      usePlayerStore.getState().seek(target)
    }

    const onKeyDown = (event: KeyboardEvent): void => {
      if (isShortcutRecording()) return
      if (isImeComposing(event) || hasOpenModal()) return
      if (isTextInputTarget(event.target)) return

      const custom = useSettingsStore.getState().customShortcuts

      if (matchesShortcut(event, 'player.togglePlay', custom)) {
        event.preventDefault()
        if (rules.canTogglePlay) {
          playerEngine.togglePlay()
        }
        return
      }
      if (matchesShortcut(event, 'player.prevSentence', custom)) {
        if (!answering) {
          event.preventDefault()
          if (rules.canSeek) {
            jumpSentence(-1)
          }
        }
        return
      }
      if (matchesShortcut(event, 'player.nextSentence', custom)) {
        if (!answering) {
          event.preventDefault()
          if (rules.canSeek) {
            jumpSentence(1)
          }
        }
        return
      }
      if (matchesShortcut(event, 'player.markA', custom)) {
        event.preventDefault()
        if (rules.showLoopControls) {
          const store = usePlayerStore.getState()
          store.markA(Math.round(store.currentTimeMs))
        }
        return
      }
      if (matchesShortcut(event, 'player.markB', custom)) {
        event.preventDefault()
        if (rules.showLoopControls) {
          const store = usePlayerStore.getState()
          const ok = store.markB(Math.round(store.currentTimeMs))
          if (!ok) {
            toast.info('请先设 A 点，或使 B 点晚于 A 点至少 0.5 秒')
          }
        }
        return
      }
      if (matchesShortcut(event, 'player.clearLoop', custom)) {
        if (!hasOpenPopover()) {
          event.preventDefault()
          if (rules.showLoopControls) {
            usePlayerStore.getState().clearLoop()
          }
        }
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [detail, audioUrl, sentenceStarts, answering, rules])

  // 结果页绝不挂 Studio 暗场
  if (result) {
    const resultLevel: 'CET4' | 'CET6' | undefined = detail
      ? (detail.paper.level ?? '').toUpperCase() === 'CET4' ||
        detail.paper.title.toUpperCase().includes('CET-4')
        ? 'CET4'
        : 'CET6'
      : undefined
    return (
      <ResultPage
        result={result}
        questions={questions}
        level={resultLevel}
        paperLabel={
          detail
            ? `${detail.paper.year}年${detail.paper.month}月 第${detail.paper.setNo}套`
            : `试卷 ${result.paperId}`
        }
        onBack={onBack}
        onReviewInPlayer={() => {
          runViewTransition({
            kind: 'enter-paper',
            update: () => {
              setReviewingAfterSubmit(true)
              setResult(null)
              setAnswering(false)
              setNarrowTab('questions')
            }
          })
        }}
        onGoWrongBook={onGoWrongBook}
        onOpenSettings={onOpenSettings}
      />
    )
  }

  const togglePlayLabel = getEffectiveShortcutLabel('player.togglePlay', customShortcuts, '')
  const prevSentenceLabel = getEffectiveShortcutLabel('player.prevSentence', customShortcuts, '')
  const nextSentenceLabel = getEffectiveShortcutLabel('player.nextSentence', customShortcuts, '')
  const prevQuestionLabel = isShortcutCustomized('answering.prevQuestion', customShortcuts)
    ? getEffectiveShortcutLabel('answering.prevQuestion', customShortcuts, '')
    : '← / J'
  const nextQuestionLabel = isShortcutCustomized('answering.nextQuestion', customShortcuts)
    ? getEffectiveShortcutLabel('answering.nextQuestion', customShortcuts, '')
    : '→ / K'
  const bothAnsweringDefault =
    !isShortcutCustomized('answering.prevQuestion', customShortcuts) &&
    !isShortcutCustomized('answering.nextQuestion', customShortcuts)
  const markALabel = getEffectiveShortcutLabel('player.markA', customShortcuts, '')
  const markBLabel = getEffectiveShortcutLabel('player.markB', customShortcuts, '')
  const clearLoopLabel = getEffectiveShortcutLabel('player.clearLoop', customShortcuts, '')

  const shortcutHints = (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-caption text-ink-3">
      {rules.canTogglePlay ? (
        togglePlayLabel ? (
          <span className="flex items-center gap-1">
            <Kbd>{togglePlayLabel}</Kbd> 播放/暂停
          </span>
        ) : null
      ) : (
        <span className="flex items-center gap-1.5 text-ink-2">
          <LockIcon size="xs" />
          全真模考：全卷连播，不可暂停或快进
        </span>
      )}
      {!answering && rules.canSeek && (
        <>
          {prevSentenceLabel && nextSentenceLabel ? (
            <span className="flex items-center gap-1">
              <Kbd>{prevSentenceLabel}</Kbd>
              <Kbd>{nextSentenceLabel}</Kbd> 跳句
            </span>
          ) : prevSentenceLabel ? (
            <span className="flex items-center gap-1">
              <Kbd>{prevSentenceLabel}</Kbd> 上一句
            </span>
          ) : nextSentenceLabel ? (
            <span className="flex items-center gap-1">
              <Kbd>{nextSentenceLabel}</Kbd> 下一句
            </span>
          ) : null}
        </>
      )}
      {answering && (
        <>
          {bothAnsweringDefault ? (
            <span className="flex items-center gap-1">
              <Kbd>←/→</Kbd> 或 <Kbd>J/K</Kbd> 切题
            </span>
          ) : prevQuestionLabel && nextQuestionLabel ? (
            <span className="flex items-center gap-1">
              <Kbd>{prevQuestionLabel}</Kbd>
              <Kbd>{nextQuestionLabel}</Kbd> 切题
            </span>
          ) : prevQuestionLabel ? (
            <span className="flex items-center gap-1">
              <Kbd>{prevQuestionLabel}</Kbd> 上一题
            </span>
          ) : nextQuestionLabel ? (
            <span className="flex items-center gap-1">
              <Kbd>{nextQuestionLabel}</Kbd> 下一题
            </span>
          ) : null}
          <span className="flex items-center gap-1">
            <Kbd>A</Kbd>–<Kbd>D</Kbd> 选项
          </span>
        </>
      )}
      {rules.showLoopControls && (
        <>
          {markALabel && markBLabel ? (
            <span className="flex items-center gap-1">
              <Kbd>{markALabel}</Kbd>
              <Kbd>{markBLabel}</Kbd> A/B 点
            </span>
          ) : markALabel ? (
            <span className="flex items-center gap-1">
              <Kbd>{markALabel}</Kbd> 设 A 点
            </span>
          ) : markBLabel ? (
            <span className="flex items-center gap-1">
              <Kbd>{markBLabel}</Kbd> 设 B 点
            </span>
          ) : null}
          {clearLoopLabel && (
            <span className="flex items-center gap-1">
              <Kbd>{clearLoopLabel}</Kbd> 清除
            </span>
          )}
        </>
      )}
    </div>
  )

  const playerCard =
    detail && audioUrl ? (
      <Surface elevation="raised" padding="none" className="relative overflow-hidden">
        <div
          aria-hidden="true"
          className="studio-console-rule pointer-events-none absolute inset-x-0 top-0 h-0.5 bg-accent"
        />
        <div className="px-4 pt-4">
          <Waveform
            url={audioUrl}
            peaks={detail.audio?.peaks ?? null}
            knownDurationMs={detail.audio?.durationMs ?? 0}
            interact={rules.interactWaveform}
            disabled={rules.isPlayerDisabled}
            sentences={allSentences}
            showActiveSentence={!rules.isMock}
            onReady={handleAudioReady}
            onFinish={handleAudioFinish}
            onError={(message) => setAudioError(message)}
          />
        </div>

        {audioError && (
          <InlineAlert tone="bad" className="mx-4 mt-3">
            音频加载失败：{audioError}
            <span className="ml-1 break-all text-bad/80">
              （{detail.audio?.fileName ?? '音频资源'}）
            </span>
          </InlineAlert>
        )}

        <div className="border-t border-line px-4 py-2.5 mt-3">
          <PlayerControls
            sentenceStarts={sentenceStarts}
            canTogglePlay={rules.canTogglePlay}
            canSeek={rules.canSeek}
            canChangeRate={rules.canChangeRate}
            disabled={rules.isPlayerDisabled}
          />
        </div>

        {rules.showLoopControls && (
          <div className="border-t border-line bg-surface-sunken px-4 py-2">
            <LoopControls />
          </div>
        )}

        <div className="border-t border-line px-4 py-1.5">{shortcutHints}</div>
      </Surface>
    ) : null

  const missingAudio = (
    <Surface elevation="raised" padding="md" className="border-warn/30 bg-warn-soft">
      <h2 className="text-body font-semibold text-warn">这套试卷没有音频</h2>
      <p className="mt-1 text-fine leading-relaxed text-warn/85">
        数据库里缺少 audio_assets 记录，播放器无法工作。请重新执行导入流程。
      </p>
    </Surface>
  )

  const headerPaper = detail?.paper ?? initialPaper
  const headerLevelLabel = headerPaper
    ? (headerPaper.level ?? '').toUpperCase() === 'CET4' ||
      headerPaper.title.toUpperCase().includes('CET-4')
      ? 'CET-4'
      : 'CET-6'
    : null

  return (
    <div
      data-surface={surfaceMode}
      data-mode={rules.isMock ? 'mock' : 'practice'}
      className="vt-studio-stage flex h-full flex-col bg-canvas text-ink"
    >
      <header
        data-app-header="true"
        className="app-drag-region app-titlebar-safe-end relative z-[40] shrink-0 border-b border-line bg-surface"
      >
        <div className="flex h-14 items-center gap-3 px-6">
          <Button
            variant="ghost"
            size="sm"
            leftIcon={<ChevronLeftIcon size="sm" />}
            onClick={() => {
              if (answering && rules.isMock) {
                setConfirmExitMockOpen(true)
              } else if (answering) {
                if (answeredCount >= 1) {
                  setConfirmExitPracticeOpen(true)
                } else {
                  exitAnswering()
                }
              } else {
                onBack()
              }
            }}
            className="app-no-drag -ml-2 shrink-0"
          >
            {answering ? (rules.isMock ? '退出模考' : '退出答题') : '返回'}
          </Button>

          <div aria-hidden="true" className="h-4 w-px shrink-0 bg-line-strong" />

          <h1
            tabIndex={-1}
            style={state.status !== 'error' ? { viewTransitionName: 'vt-paper-title' } : undefined}
            className="w-fit min-w-0 shrink truncate text-title font-medium tracking-tight text-ink focus:outline-none"
          >
            {headerPaper
              ? `${headerPaper.year}.${String(headerPaper.month).padStart(2, '0')} · 第 ${headerPaper.setNo} 套`
              : '加载中…'}
          </h1>

          {headerPaper && headerLevelLabel && (
            <>
              <Badge tone="neutral" className="hidden shrink-0 font-mono sm:inline-flex">
                {headerLevelLabel}
              </Badge>
              <span className="hidden shrink-0 font-mono text-caption text-ink-3 tnum min-[1160px]:inline">
                {headerPaper.questionCount} 题
              </span>
            </>
          )}

          {rules.isMock && (
            <Badge tone="brand" className="hidden shrink-0 items-center gap-1.5 font-mono sm:inline-flex">
              <span aria-hidden="true" className="h-1.5 w-1.5 rounded-pill bg-accent" />
              {answering ? 'MOCK · 模考中' : 'MOCK · 全真模考'}
            </Badge>
          )}

          {answering && (
            <div className="flex shrink-0 items-center gap-2">
              {!rules.isMock && (
                <Badge tone="neutral" className="hidden items-center gap-1.5 font-mono sm:inline-flex">
                  <span aria-hidden="true" className="h-1.5 w-1.5 rounded-pill bg-accent" />
                  答题中
                </Badge>
              )}
              {rules.useCountdown ? (
                <CountdownTimer totalDurationMs={detail?.audio?.durationMs ?? 0} />
              ) : (
                <ElapsedTimer startedAt={startedAt} />
              )}
            </div>
          )}

          <div className="app-no-drag ml-auto flex shrink-0 items-center gap-2">
            <AnnotationPenButton compact />
            <AmbientMixerPopover compact />

            <Button
              variant="outline"
              size="sm"
              aria-pressed={surfaceMode === 'studio'}
              aria-label={surfaceMode === 'studio' ? '切换为跟随应用主题' : '切换为 Studio 暗场'}
              leftIcon={surfaceMode === 'studio' ? <MoonIcon size="xs" /> : <SunIcon size="xs" />}
              onClick={(e) =>
                runCircularThemeTransition({
                  event: e,
                  duration: 340,
                  update: () =>
                    setSurfaceMode((prev) => (prev === 'studio' ? undefined : 'studio'))
                })
              }
              title="切换 Studio 暗场 / 跟随应用主题"
              className="px-2 min-[1160px]:px-3"
            >
              <span className="hidden min-[1160px]:inline">
                {surfaceMode === 'studio' ? 'Studio 暗场' : '跟随主题'}
              </span>
            </Button>

            {detail && questions.length > 0 && !answering && (
              <Button
                variant="primary"
                size="sm"
                disabled={starting}
                onClick={() => void startAttempt()}
              >
                {starting ? '准备中…' : rules.isMock ? '开始模考' : '开始作答'}
              </Button>
            )}
          </div>
        </div>

        {startError && (
          <div className="px-6 pb-2.5">
            <InlineAlert tone="bad" className="py-1.5">
              无法开始作答：{startError}
            </InlineAlert>
          </div>
        )}
        <div
          aria-hidden="true"
          className="studio-lightoff-rule pointer-events-none absolute inset-x-0 bottom-0 h-px bg-accent"
        />
      </header>

      <main className="min-h-0 flex-1 overflow-hidden px-6 py-4">
        {state.status === 'loading' && <PageLoadingState title="正在载入试卷…" />}

        {state.status === 'error' && (
          <PageErrorState
            title="试卷加载失败"
            message={state.message}
            onRetry={loadPaperDetail}
            onBack={onBack}
            backLabel="返回列表"
          />
        )}

        {state.status === 'ready' && (
          <ContentContainer
            width="wide"
            className="rise @container/player flex h-full min-h-0 flex-col"
          >
            {/* 窄窗口 (<1060px) 顶部：模考锁定压缩条 / 分栏切换标签 */}
            <div className="mb-3 flex shrink-0 flex-wrap items-center justify-between gap-2 @[1060px]/player:hidden">
              {rules.isMock && (
                <div className="flex flex-1 items-center gap-2 rounded-ctl border border-accent/40 bg-accent-soft px-3 py-1.5 text-caption font-medium text-accent">
                  <LockIcon size="xs" className="shrink-0" />
                  <span className="truncate">
                    MOCK · 全真模考锁定中（原文、跳句、倍速与 A-B 复读已禁用）
                  </span>
                </div>
              )}
              <Segmented
                size="sm"
                aria-label="窄屏面板切换"
                value={narrowTab}
                onChange={setNarrowTab}
                options={[
                  { label: rules.isMock ? '考场锁定说明' : '听力原文', value: 'transcript' },
                  { label: answering ? '当前作答' : '题目预览', value: 'questions' }
                ]}
              />
            </div>

            {/* 三区自适应主体：>=1060px 双列独立滚动；<1060px 上方波形常驻 + 下方分栏 */}
            <div className="flex min-h-0 flex-1 flex-col gap-3 @[1060px]/player:grid @[1060px]/player:grid-cols-[minmax(0,1.38fr)_minmax(380px,1fr)] @[1060px]/player:grid-rows-[minmax(0,1fr)] @[1060px]/player:gap-4">
              <div
                className={cn(
                  'flex min-w-0 flex-col gap-3.5 @[1060px]/player:h-full @[1060px]/player:min-h-0',
                  narrowTab === 'transcript' && 'min-h-0 flex-1'
                )}
              >
                <div className="shrink-0">
                  {!state.detail.audio || !audioUrl ? missingAudio : playerCard}
                </div>
                <div
                  className={cn(
                    'min-h-0 flex-1 flex-col',
                    narrowTab === 'transcript' ? 'flex' : 'hidden @[1060px]/player:flex'
                  )}
                >
                  <TranscriptPanel
                    paperId={paperId}
                    sections={state.detail.sections}
                    onSeek={rules.canSeek ? seekTo : () => {}}
                    onOpenSettings={onOpenSettings}
                    onJumpToAnswer={() => setNarrowTab('questions')}
                    forceHideTranscript={rules.forceHideTranscript}
                  />
                </div>
              </div>

              <div
                ref={rightColRef}
                className={cn(
                  'min-w-0 flex-col gap-3 overflow-y-auto overscroll-contain pr-0.5 @[1060px]/player:h-full @[1060px]/player:min-h-0',
                  narrowTab === 'questions'
                    ? 'flex min-h-0 flex-1'
                    : 'hidden @[1060px]/player:flex'
                )}
              >
                {answering && currentQuestion ? (
                  <div className="rise-subtle flex flex-col gap-3">
                    <QuestionCard
                      question={currentQuestion}
                      index={currentIndex}
                      total={questions.length}
                      record={answers[currentQuestion.id]}
                      level={headerLevelLabel === 'CET-4' ? 'CET4' : 'CET6'}
                      sectionCode={currentQuestionSection}
                      onSelect={(label: OptionLabel) =>
                        useAttemptStore.getState().select(currentQuestion.id, label)
                      }
                      onToggleFlag={() => useAttemptStore.getState().toggleFlag(currentQuestion.id)}
                      onPrev={() => useAttemptStore.getState().goTo(currentIndex - 1)}
                      onNext={() => useAttemptStore.getState().goTo(currentIndex + 1)}
                      forceHideStem={rules.forceHideStem}
                      allowOptionAid={rules.allowOptionAid}
                      questionFocus={optionScan?.focusByQuestion[currentQuestion.id]}
                      onOpenVocabScan={() => setVocabModalOpen(true)}
                      onOpenAiPreview={() => setAiPreviewSection(currentQuestionSection)}
                    />

                    <AnswerSheet
                      items={sheetItems}
                      answers={answers}
                      currentIndex={currentIndex}
                      submitting={submitting}
                      submitError={submitError}
                      isMock={rules.isMock}
                      isAudioEnded={isAudioEnded}
                      forceOpenConfirm={autoConfirmSubmit}
                      onCloseConfirm={() => setAutoConfirmSubmit(false)}
                      onJump={(index) => {
                        useAttemptStore.getState().goTo(index)
                        rightColRef.current?.scrollTo({
                          top: 0,
                          behavior: prefersReducedMotion() ? 'auto' : 'smooth'
                        })
                      }}
                      onSubmit={() => void submitAttempt()}
                    />
                  </div>
                ) : (
                  <QuestionList
                    paperId={paperId}
                    sections={state.detail.sections}
                    allowOptionAid={rules.allowOptionAid}
                    focusByQuestion={optionScan?.focusByQuestion}
                    onOpenVocabScan={() => setVocabModalOpen(true)}
                    onOpenSettings={onOpenSettings}
                  />
                )}
              </div>
            </div>
          </ContentContainer>
        )}
      </main>

      {!playerCard && (
        <footer className="shrink-0 border-t border-line bg-surface px-6 py-2">
          {shortcutHints}
        </footer>
      )}

      {rules.allowOptionAid && detail && (
        <>
          <OptionVocabModal
            open={vocabModalOpen}
            onClose={() => setVocabModalOpen(false)}
            paperTitle={detail.paper.title}
            scanData={optionScan}
            loading={scanLoading}
            error={scanError}
            onReload={() => void loadOptionScan()}
          />

          <Dialog
            open={aiPreviewSection !== null}
            onClose={() => setAiPreviewSection(null)}
            size="lg"
            title={aiPreviewSection ? `Section ${aiPreviewSection} · AI 选项速通` : 'AI 选项速通'}
            description="仅根据 A-D 选项做听前意译与词汇破冰，绝不剧透答案"
            bodyClassName="max-h-[68vh] py-4"
          >
            {aiPreviewSection && (
              <AiOptionPreview
                paperId={paperId}
                section={aiPreviewSection}
                onOpenSettings={() => {
                  setAiPreviewSection(null)
                  onOpenSettings?.()
                }}
                onOpenVocabScan={() => {
                  setAiPreviewSection(null)
                  setVocabModalOpen(true)
                }}
              />
            )}
          </Dialog>
        </>
      )}
      <Dialog
        open={confirmExitPracticeOpen}
        onClose={() => setConfirmExitPracticeOpen(false)}
        size="sm"
        title="确认退出当前答题？"
        description="退出后将放弃本轮作答进度，不会保存成绩单。"
        footer={
          <>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setConfirmExitPracticeOpen(false)}
              autoFocus
            >
              继续作答
            </Button>
            <Button
              size="sm"
              variant="danger"
              onClick={() => {
                setConfirmExitPracticeOpen(false)
                exitAnswering()
              }}
            >
              确认退出
            </Button>
          </>
        }
      >
        <p className="text-fine leading-relaxed text-ink-2">
          当前已作答{' '}
          <span className="tnum font-mono font-semibold text-ink">
            {answeredCount} / {questions.length}
          </span>{' '}
          题，退出后已选选项与耗时将清空。
        </p>
      </Dialog>

      <Dialog
        open={confirmExitMockOpen}
        onClose={() => setConfirmExitMockOpen(false)}
        size="sm"
        title="确认退出全真听力模考？"
        description="退出后将放弃本场模考作答进度，不会生成成绩单。"
        footer={
          <>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setConfirmExitMockOpen(false)}
              autoFocus
            >
              继续模考
            </Button>
            <Button
              size="sm"
              variant="danger"
              onClick={() => {
                setConfirmExitMockOpen(false)
                abandonIfNeeded()
                playerEngine.pause()
                useAttemptStore.getState().reset()
                onBack()
              }}
            >
              确认退出模考
            </Button>
          </>
        }
      >
        <p className="text-fine leading-relaxed text-ink-2">
          当前全真听力模考尚未交卷，确认退出将直接作废本场会话并返回真题库。
        </p>
      </Dialog>
    </div>
  )
}

/** 模块级函数：身份恒定，不会让 TranscriptPanel 的句行因 props 变化而重渲染 */
function seekTo(ms: number): void {
  usePlayerStore.getState().seek(ms)
}
