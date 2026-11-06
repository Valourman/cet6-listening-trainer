import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { AttemptResult, OptionLabel, PaperDetail } from '@shared/types/domain'
import { buildAudioUrl } from '@shared/audio-url'
import { call } from '../lib/ipc'
import { playerEngine } from '../lib/player-engine'
import { findNextStart, findPrevStart, toSentenceStarts } from '../lib/sentences'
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
import ResultPage from './ResultPage'

interface PlayerPageProps {
  paperId: number
  onBack: () => void
}

type LoadState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; detail: PaperDetail }

export default function PlayerPage({ paperId, onBack }: PlayerPageProps): React.JSX.Element {
  const [state, setState] = useState<LoadState>({ status: 'loading' })
  const [audioError, setAudioError] = useState<string | null>(null)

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
    return () => abandonIfNeeded()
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
    setResult(null)
    setAnswering(false)
    setSubmitError(null)
    setStartError(null)
    attemptIdRef.current = null
    submittedRef.current = false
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
    try {
      const { attemptId } = await call(() =>
        window.api.attempt.start({ paperId, mode: 'mock' })
      )
      attemptIdRef.current = attemptId
      submittedRef.current = false
      useAttemptStore.getState().begin(
        attemptId,
        paperId,
        questions.map((question) => question.id)
      )
      setAnswering(true)
    } catch (error) {
      setStartError(error instanceof Error ? error.message : String(error))
    } finally {
      setStarting(false)
    }
  }, [paperId, questions])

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
      const submitted = await call(() => window.api.attempt.submit({ attemptId: id, answers: payload }))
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
    useAttemptStore.getState().reset()
    setSubmitError(null)
    setAnswering(false)
  }, [abandonIfNeeded])

  // 快捷键：挂载时绑定、卸载时解绑，绝不把监听漏在 window 上
  useEffect(() => {
    if (!detail || !audioUrl) return

    const jumpSentence = (direction: -1 | 1): void => {
      if (sentenceStarts.length === 0) return
      const currentMs = usePlayerStore.getState().currentTimeMs
      const target =
        direction === 1
          ? findNextStart(sentenceStarts, currentMs)
          : findPrevStart(sentenceStarts, currentMs)
      if (target === null) return
      usePlayerStore.getState().seek(target)
    }

    const onKeyDown = (event: KeyboardEvent): void => {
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
          // 必须拦默认行为：否则页面会滚动，焦点在按钮上还会额外触发一次 click
          event.preventDefault()
          playerEngine.togglePlay()
          break
        case 'ArrowLeft':
          // 答题模式下 ←/→ 归 QuestionCard 管（切上一题/下一题），这里让位
          if (answering) break
          event.preventDefault()
          jumpSentence(-1)
          break
        case 'ArrowRight':
          if (answering) break
          event.preventDefault()
          jumpSentence(1)
          break
        case '[':
          event.preventDefault()
          {
            const store = usePlayerStore.getState()
            store.markA(Math.round(store.currentTimeMs))
          }
          break
        case ']':
          event.preventDefault()
          {
            const store = usePlayerStore.getState()
            store.markB(Math.round(store.currentTimeMs))
          }
          break
        case 'Escape':
          event.preventDefault()
          usePlayerStore.getState().clearLoop()
          break
        default:
          break
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [detail, audioUrl, sentenceStarts, answering])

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
      />
    )
  }

  const playerCard = detail && audioUrl ? (
    <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <Waveform
        url={audioUrl}
        peaks={detail.audio?.peaks ?? null}
        knownDurationMs={detail.audio?.durationMs ?? 0}
        onError={(message) => setAudioError(message)}
      />

      {audioError && (
        <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-600">
          音频加载失败：{audioError}
          <span className="ml-1 text-red-400">（文件路径：{detail.audio?.absolutePath}）</span>
        </div>
      )}

      <div className="mt-4">
        <PlayerControls sentenceStarts={sentenceStarts} />
      </div>

      <div className="mt-3 border-t border-slate-100 pt-3">
        <LoopControls />
      </div>
    </section>
  ) : null

  return (
    <div className="flex h-full flex-col bg-slate-50 text-slate-900">
      <header className="shrink-0 border-b border-slate-200 bg-white px-6 py-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={answering ? exitAnswering : onBack}
            className="flex items-center gap-1 rounded-md px-2 py-1 text-sm text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800"
          >
            <svg
              viewBox="0 0 24 24"
              className="h-4 w-4"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M15 18l-6-6 6-6" />
            </svg>
            {answering ? '退出答题' : '返回列表'}
          </button>

          <div className="h-4 w-px bg-slate-200" />

          <h1 className="truncate text-sm font-semibold text-slate-800">
            {detail
              ? `${detail.paper.year}年${detail.paper.month}月 第${detail.paper.setNo}套`
              : '加载中…'}
          </h1>
          {detail && (
            <span className="truncate text-xs text-slate-400" title={detail.paper.title}>
              {detail.paper.title} · {detail.paper.questionCount} 题
            </span>
          )}

          {answering && (
            <>
              <span className="ml-2 rounded bg-brand-50 px-1.5 py-0.5 text-[11px] font-semibold text-brand-600">
                答题中
              </span>
              <ElapsedTimer startedAt={startedAt} />
            </>
          )}

          <div className="ml-auto flex items-center gap-3 text-[11px] text-slate-400">
            {answering ? (
              <>
                <span>
                  <Kbd>A</Kbd>–<Kbd>D</Kbd> 选项
                </span>
                <span>
                  <Kbd>←</Kbd>
                  <Kbd>→</Kbd> 切题
                </span>
                <span>
                  <Kbd>空格</Kbd> 播放/暂停
                </span>
                <span>
                  <Kbd>[</Kbd>
                  <Kbd>]</Kbd> A/B 点
                </span>
              </>
            ) : (
              <>
                <span>
                  <Kbd>空格</Kbd> 播放/暂停
                </span>
                <span>
                  <Kbd>←</Kbd>
                  <Kbd>→</Kbd> 跳句
                </span>
                <span>
                  <Kbd>[</Kbd>
                  <Kbd>]</Kbd> A/B 点
                </span>
                <span>
                  <Kbd>Esc</Kbd> 清除
                </span>
              </>
            )}
          </div>

          {detail && questions.length > 0 && !answering && (
            <button
              type="button"
              disabled={starting}
              onClick={() => void startAttempt()}
              className="ml-3 shrink-0 rounded-md bg-brand-500 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-brand-600 disabled:bg-slate-300"
            >
              {starting ? '准备中…' : '开始作答'}
            </button>
          )}
        </div>

        {startError && (
          <div className="mt-2 rounded-md bg-red-50 px-3 py-1.5 text-[11px] text-red-600">
            无法开始作答：{startError}
          </div>
        )}
      </header>

      <main className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
        {state.status === 'loading' && (
          <div className="flex h-64 items-center justify-center text-sm text-slate-400">
            正在载入试卷…
          </div>
        )}

        {state.status === 'error' && (
          <div className="mx-auto mt-10 max-w-lg rounded-xl border border-red-200 bg-red-50 p-5">
            <h2 className="text-sm font-semibold text-red-700">试卷加载失败</h2>
            <p className="mt-2 selectable break-words font-mono text-xs text-red-600">
              {state.message}
            </p>
            <button
              type="button"
              onClick={onBack}
              className="mt-4 rounded-md bg-white px-3 py-1.5 text-xs font-medium text-red-700 shadow-sm hover:bg-red-100"
            >
              返回列表
            </button>
          </div>
        )}

        {state.status === 'ready' && answering && currentQuestion && (
          <div className="mx-auto grid max-w-[1500px] gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
            <div className="flex min-w-0 flex-col gap-4">
              {!state.detail.audio || !audioUrl ? (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-5">
                  <h2 className="text-sm font-semibold text-amber-800">这套试卷没有音频</h2>
                  <p className="mt-1.5 text-xs text-amber-700">
                    数据库里缺少 audio_assets 记录，播放器无法工作。请重新执行导入流程。
                  </p>
                </div>
              ) : (
                playerCard
              )}

              <TranscriptPanel sections={state.detail.sections} onSeek={seekTo} />
            </div>

            <div className="flex min-w-0 flex-col gap-4">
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
              />

              <AnswerSheet
                items={sheetItems}
                answers={answers}
                currentIndex={currentIndex}
                submitting={submitting}
                submitError={submitError}
                onJump={(index) => useAttemptStore.getState().goTo(index)}
                onSubmit={() => void submitAttempt()}
              />
            </div>
          </div>
        )}

        {state.status === 'ready' && !answering && (
          <div className="mx-auto flex max-w-6xl flex-col gap-4">
            {!state.detail.audio || !audioUrl ? (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-5">
                <h2 className="text-sm font-semibold text-amber-800">这套试卷没有音频</h2>
                <p className="mt-1.5 text-xs text-amber-700">
                  数据库里缺少 audio_assets 记录，播放器无法工作。请重新执行导入流程。
                </p>
              </div>
            ) : (
              playerCard
            )}

            <TranscriptPanel sections={state.detail.sections} onSeek={seekTo} />

            <QuestionList sections={state.detail.sections} />
          </div>
        )}
      </main>
    </div>
  )
}

/** 模块级函数：身份恒定，不会让 TranscriptPanel 的 96 行因 props 变化而重渲染 */
function seekTo(ms: number): void {
  usePlayerStore.getState().seek(ms)
}

function Kbd({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <kbd className="mx-0.5 rounded border border-slate-200 bg-slate-50 px-1 py-0.5 font-mono text-[10px] text-slate-500">
      {children}
    </kbd>
  )
}
