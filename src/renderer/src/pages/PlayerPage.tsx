import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { AttemptMode, AttemptResult, OptionLabel, PaperDetail } from '@shared/types/domain'
import { buildAudioUrl } from '@shared/audio-url'
import { call } from '../lib/ipc'
import { playerEngine } from '../lib/player-engine'
import { findNextStart, findPrevStart, toSentenceStarts } from '../lib/sentences'
import { useMockRules } from '../lib/mock-rules'
import { usePlayerStore } from '../stores/player.store'
import { useAttemptStore } from '../stores/attempt.store'
import Waveform from '../components/player/Waveform'
import PlayerControls from '../components/player/PlayerControls'
import LoopControls from '../components/player/LoopControls'
import QuestionList from '../components/player/QuestionList'
import TranscriptPanel from '../components/transcript/TranscriptPanel'
import AnswerSheet, { type AnswerSheetItem } from '../components/question/AnswerSheet'
import QuestionCard from '../components/question/QuestionCard'
import ElapsedTimer from '../components/question/ElapsedTimer'
import CountdownTimer from '../components/question/CountdownTimer'
import { Badge, Button, Card, Kbd, Spinner } from '../components/ui'
import ResultPage from './ResultPage'

interface PlayerPageProps {
  paperId: number
  mode?: AttemptMode
  onBack: () => void
  onGoWrongBook?: () => void
  onOpenSettings?: () => void
}

type LoadState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; detail: PaperDetail }

export default function PlayerPage({
  paperId,
  mode = 'practice',
  onBack,
  onGoWrongBook,
  onOpenSettings
}: PlayerPageProps): React.JSX.Element {
  const [state, setState] = useState<LoadState>({ status: 'loading' })
  const [audioError, setAudioError] = useState<string | null>(null)
  const [isAudioEnded, setIsAudioEnded] = useState(false)
  const [autoConfirmSubmit, setAutoConfirmSubmit] = useState(false)

  const rules = useMockRules(mode, isAudioEnded)

  /** 浏览模式（只读看题） / 答题模式 */
  const [answering, setAnswering] = useState(false)
  const [starting, setStarting] = useState(false)
  const [startError, setStartError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [result, setResult] = useState<AttemptResult | null>(null)

  const answers = useAttemptStore((s) => s.answers)
  const currentIndex = useAttemptStore((s) => s.currentIndex)
  const startedAt = useAttemptStore((s) => s.startedAt)

  /** 当前会话 id。放 ref 是为了让卸载清理读到最新值而不触发重渲染 */
  const attemptIdRef = useRef<number | null>(null)
  const submittedRef = useRef(false)
  const mountedRef = useRef(true)
  const paperIdRef = useRef(paperId)
  paperIdRef.current = paperId
  /** 全真模考每卷只自动启动一次，避免退出模考或 start 失败时陷入死循环 */
  const autoStartedMockRef = useRef(false)

  /**
   * 未交卷就离开 → 标记 abandoned，避免库里留 in_progress 僵尸记录。
   * 用 ref 判定而不是 store，因为清理函数执行时 store 可能已经被 reset。
   */
  const abandonIfNeeded = useCallback(() => {
    const id = attemptIdRef.current
    if (id === null || submittedRef.current) return
    attemptIdRef.current = null
    void call(() => window.api.attempt.abandon(id)).catch(() => {
      // 退出路径上的放弃失败不值得打扰用户：要么进程已经在退出，要么记录已不是 in_progress
    })
  }, [])

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      abandonIfNeeded()
      usePlayerStore.getState().reset()
    }
  }, [abandonIfNeeded])

  // 关窗 / 刷新：invoke 不保证能跑完，属于尽力而为的兜底
  useEffect(() => {
    const onBeforeUnload = (): void => abandonIfNeeded()
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [abandonIfNeeded])

  useEffect(() => {
    let cancelled = false
    setState({ status: 'loading' })
    setAudioError(null)
    setIsAudioEnded(false)
    setAutoConfirmSubmit(false)
    setResult(null)
    setAnswering(false)
    setSubmitError(null)
    setStartError(null)
    attemptIdRef.current = null
    submittedRef.current = false
    autoStartedMockRef.current = false
    usePlayerStore.getState().reset()
    useAttemptStore.getState().reset()

    call(() => window.api.paper.detail(paperId))
      .then((detail) => {
        if (!cancelled) setState({ status: 'ready', detail })
      })
      .catch((error: unknown) => {
        if (cancelled) return
        setState({
          status: 'error',
          message: error instanceof Error ? error.message : String(error)
        })
      })

    return () => {
      cancelled = true
    }
  }, [paperId])

  const detail = state.status === 'ready' ? state.detail : null

  /** 全卷题目，按 qNo 升序 —— 与后端判分顺序、结果页顺序保持一致 */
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

  const sentenceStarts = useMemo(() => {
    if (!detail) return []
    return toSentenceStarts(detail.sections.flatMap((section) => section.transcripts))
  }, [detail])

  const audioUrl = detail?.audio ? buildAudioUrl(detail.audio.absolutePath) : null

  const currentQuestion = questions[currentIndex] ?? null

  const startAttempt = useCallback(async () => {
    if (questions.length === 0) return
    setStarting(true)
    setStartError(null)
    setIsAudioEnded(false)
    setAutoConfirmSubmit(false)
    try {
      const { attemptId } = await call(() => window.api.attempt.start({ paperId, mode }))
      // 异步返回期间若已卸载或切换了试卷，立刻放弃该会话，避免残留 in_progress 僵尸记录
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
      if (mode === 'mock') {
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
  }, [paperId, mode, questions])

  // 模考模式下就绪后自动启动作答与连播（每卷仅自动触发一次）
  useEffect(() => {
    if (
      mode === 'mock' &&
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
  }, [mode, state.status, answering, starting, questions.length, startAttempt])

  const handleAudioFinish = useCallback(() => {
    if (mode === 'mock') {
      setIsAudioEnded(true)
      playerEngine.pause()
      setAutoConfirmSubmit(true)
    }
  }, [mode])

  const handleAudioReady = useCallback(() => {
    if (mode === 'mock') {
      playerEngine.setRate(1)
      playerEngine.seekMs(0)
      if (answering) {
        playerEngine.play()
      }
    }
  }, [mode, answering])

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
      submittedRef.current = true
      setResult(submitted)
      setAnswering(false)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      // 主进程抛 IpcFailure，guard 原样透传，渲染端解包后 code 即为 'CONFLICT'
      const conflict = (error as { code?: string }).code === 'CONFLICT'
      setSubmitError(conflict ? `交卷被拦截：${message}` : `交卷失败：${message}`)
    } finally {
      setSubmitting(false)
    }
  }, [submitting])

  const exitAnswering = useCallback(() => {
    abandonIfNeeded()
    playerEngine.pause()
    useAttemptStore.getState().reset()
    setSubmitError(null)
    setIsAudioEnded(false)
    setAutoConfirmSubmit(false)
    setAnswering(false)
  }, [abandonIfNeeded])

  // 快捷键：挂载时绑定、卸载时解绑，绝不把监听漏在 window 上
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
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return
      const target = event.target as HTMLElement | null
      if (target) {
        const tag = target.tagName
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable) {
          return
        }
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return

      switch (event.key) {
        case ' ':
          // 模考中禁止空格暂停
          event.preventDefault()
          if (rules.canTogglePlay) {
            playerEngine.togglePlay()
          }
          break
        case 'ArrowLeft':
          // 答题模式下 ←/→ 归 QuestionCard 管（切上一题/下一题），这里让位
          if (answering) break
          event.preventDefault()
          if (rules.canSeek) {
            jumpSentence(-1)
          }
          break
        case 'ArrowRight':
          if (answering) break
          event.preventDefault()
          if (rules.canSeek) {
            jumpSentence(1)
          }
          break
        case '[':
          event.preventDefault()
          if (rules.showLoopControls) {
            const store = usePlayerStore.getState()
            store.markA(Math.round(store.currentTimeMs))
          }
          break
        case ']':
          event.preventDefault()
          if (rules.showLoopControls) {
            const store = usePlayerStore.getState()
            store.markB(Math.round(store.currentTimeMs))
          }
          break
        case 'Escape':
          event.preventDefault()
          if (rules.showLoopControls) {
            usePlayerStore.getState().clearLoop()
          }
          break
        default:
          break
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [detail, audioUrl, sentenceStarts, answering, rules])

  if (result) {
    return (
      <ResultPage
        result={result}
        paperLabel={
          detail
            ? `${detail.paper.year}年${detail.paper.month}月 第${detail.paper.setNo}套`
            : `试卷 ${result.paperId}`
        }
        onBack={onBack}
        onGoWrongBook={onGoWrongBook}
        onOpenSettings={onOpenSettings}
      />
    )
  }

  const playerCard =
    detail && audioUrl ? (
      <section className="relative overflow-hidden rounded-card border border-line bg-surface shadow-card transition-shadow hover:shadow-md">
        <div className="absolute top-0 inset-x-0 h-1 bg-gradient-to-r from-blue-500 via-indigo-500 to-sky-400" />
        <div className="px-5 pt-5">
          <Waveform
            url={audioUrl}
            peaks={detail.audio?.peaks ?? null}
            knownDurationMs={detail.audio?.durationMs ?? 0}
            interact={rules.interactWaveform}
            disabled={rules.isPlayerDisabled}
            onReady={handleAudioReady}
            onFinish={handleAudioFinish}
            onError={(message) => setAudioError(message)}
          />
        </div>

        {audioError && (
          <div className="mx-4 mt-3 rounded-ctl bg-bad-soft px-3 py-2 text-[12px] leading-relaxed text-bad">
            音频加载失败：{audioError}
            <span className="ml-1 break-all text-bad/70">（{detail.audio?.absolutePath}）</span>
          </div>
        )}

        <div className="px-4 pb-3 pt-2">
          <PlayerControls
            sentenceStarts={sentenceStarts}
            canTogglePlay={rules.canTogglePlay}
            canSeek={rules.canSeek}
            canChangeRate={rules.canChangeRate}
            disabled={rules.isPlayerDisabled}
          />
        </div>

        {rules.showLoopControls && (
          <div className="border-t border-line px-4 py-2.5">
            <LoopControls />
          </div>
        )}
      </section>
    ) : null

  const missingAudio = (
    <Card className="border-warn/25 bg-warn-soft">
      <h2 className="text-[13px] font-medium text-warn">这套试卷没有音频</h2>
      <p className="mt-1 text-[12px] leading-relaxed text-warn/80">
        数据库里缺少 audio_assets 记录，播放器无法工作。请重新执行导入流程。
      </p>
    </Card>
  )

  return (
    <div className="flex h-full flex-col bg-canvas text-ink">
      <header className="shrink-0 border-b border-line bg-surface">
        <div className="flex items-center gap-3 px-8 py-3">
          <Button
            variant="ghost"
            size="sm"
            onClick={answering ? exitAnswering : onBack}
            className="-ml-2 shrink-0"
          >
            <svg
              viewBox="0 0 16 16"
              className="h-3.5 w-3.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M10 3.5L5.5 8L10 12.5" />
            </svg>
            {answering ? (rules.isMock ? '退出模考' : '退出答题') : '返回'}
          </Button>

          <div className="h-4 w-px bg-line-strong" />

          <h1 className="truncate text-[15px] font-medium tracking-tight text-ink">
            {detail
              ? `${detail.paper.year}.${String(detail.paper.month).padStart(2, '0')} · 第 ${detail.paper.setNo} 套`
              : '加载中…'}
          </h1>
          {detail && (
            <>
              <Badge tone="neutral" className="shrink-0">
                {(detail.paper.level ?? '').toUpperCase() === 'CET4' ||
                detail.paper.title.toUpperCase().includes('CET-4')
                  ? 'CET-4'
                  : 'CET-6'}
              </Badge>
              <span className="hidden shrink-0 text-[12px] text-ink-3 sm:inline">
                {detail.paper.questionCount} 题
              </span>
            </>
          )}

          {rules.isMock && !answering && <Badge tone="brand">全真模考</Badge>}

          {answering && (
            <div className="flex shrink-0 items-center gap-2">
              <Badge tone={rules.isMock ? 'brand' : 'neutral'}>
                {rules.isMock ? '全真模考中' : '答题中'}
              </Badge>
              {rules.useCountdown ? (
                <CountdownTimer totalDurationMs={detail?.audio?.durationMs ?? 0} />
              ) : (
                <ElapsedTimer startedAt={startedAt} />
              )}
            </div>
          )}

          <div className="ml-auto flex shrink-0 items-center gap-2">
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
          <div className="px-8 pb-2.5">
            <div className="rounded-ctl bg-bad-soft px-3 py-1.5 text-[12px] text-bad">
              无法开始作答：{startError}
            </div>
          </div>
        )}
      </header>

      <main className="min-h-0 flex-1 overflow-y-auto px-6 py-4 lg:overflow-hidden lg:px-8 lg:py-4">
        {state.status === 'loading' && (
          <div className="flex h-64 items-center justify-center gap-2 text-[13px] text-ink-3">
            <Spinner />
            正在载入试卷…
          </div>
        )}

        {state.status === 'error' && (
          <Card className="mx-auto mt-10 max-w-lg border-bad/25 bg-bad-soft">
            <h2 className="text-[13px] font-medium text-bad">试卷加载失败</h2>
            <p className="selectable mt-2 break-words font-mono text-[12px] leading-relaxed text-bad/80">
              {state.message}
            </p>
            <Button variant="subtle" size="sm" className="mt-4 bg-surface" onClick={onBack}>
              返回列表
            </Button>
          </Card>
        )}

        {state.status === 'ready' && (
          <div className="rise mx-auto flex h-full min-h-0 w-full max-w-[1600px] flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,1.25fr)_minmax(380px,1fr)] lg:items-stretch">
            {/* 左列：播放器固定在顶，听力原文自适应填满剩余高度并在内部流畅滚动 */}
            <div className="flex min-w-0 flex-col gap-4 lg:h-full lg:min-h-0">
              <div className="shrink-0">
                {!state.detail.audio || !audioUrl ? missingAudio : playerCard}
              </div>
              <div className="flex flex-1 min-h-0 flex-col">
                <TranscriptPanel
                  paperId={paperId}
                  sections={state.detail.sections}
                  onSeek={rules.canSeek ? seekTo : () => {}}
                  onOpenSettings={onOpenSettings}
                  forceHideTranscript={rules.forceHideTranscript}
                />
              </div>
            </div>

            {/* 右列：大屏下独立滚动，作答和题目浏览绝不影响左侧播放器和原文 */}
            <div className="flex min-w-0 flex-col gap-4 lg:h-full lg:min-h-0 lg:overflow-y-auto lg:pr-1">
              {answering && currentQuestion ? (
                <>
                  <QuestionCard
                    question={currentQuestion}
                    index={currentIndex}
                    total={questions.length}
                    record={answers[currentQuestion.id]}
                    onSelect={(label: OptionLabel) =>
                      useAttemptStore.getState().select(currentQuestion.id, label)
                    }
                    onToggleFlag={() => useAttemptStore.getState().toggleFlag(currentQuestion.id)}
                    onPrev={() => useAttemptStore.getState().goTo(currentIndex - 1)}
                    onNext={() => useAttemptStore.getState().goTo(currentIndex + 1)}
                    forceHideStem={rules.forceHideStem}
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
                    onJump={(index) => useAttemptStore.getState().goTo(index)}
                    onSubmit={() => void submitAttempt()}
                  />
                </>
              ) : (
                <QuestionList sections={state.detail.sections} />
              )}
            </div>
          </div>
        )}
      </main>

      <footer className="shrink-0 border-t border-line bg-surface px-8 py-2">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-ink-4">
          {rules.canTogglePlay ? (
            <span className="flex items-center gap-1">
              <Kbd>空格</Kbd> 播放/暂停
            </span>
          ) : (
            <span className="flex items-center gap-1 text-ink-3">
              全真模考：全卷连播，不可暂停或快进
            </span>
          )}
          <span className="flex items-center gap-1">
            <Kbd>←</Kbd>
            <Kbd>→</Kbd> {answering ? '切题' : rules.canSeek ? '跳句' : '切题'}
          </span>
          {answering && (
            <span className="flex items-center gap-1">
              <Kbd>A</Kbd>–<Kbd>D</Kbd> 选项
            </span>
          )}
          {rules.showLoopControls && (
            <>
              <span className="flex items-center gap-1">
                <Kbd>[</Kbd>
                <Kbd>]</Kbd> A/B 点
              </span>
              <span className="flex items-center gap-1">
                <Kbd>Esc</Kbd> 清除
              </span>
            </>
          )}
        </div>
      </footer>
    </div>
  )
}

/** 模块级函数：身份恒定，不会让 TranscriptPanel 的 96 行因 props 变化而重渲染 */
function seekTo(ms: number): void {
  usePlayerStore.getState().seek(ms)
}
