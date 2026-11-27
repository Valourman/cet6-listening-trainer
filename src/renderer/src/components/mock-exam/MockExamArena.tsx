import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type Ref,
  type RefObject
} from 'react'
import type {
  MockDraftPayload,
  MockExamPayload,
  MockExamStage,
  MockScoreReportData,
  ReadingSectionCode
} from '@shared/types/domain'
import { buildAudioUrl } from '../../../../shared/audio-url'
import { call } from '../../lib/ipc'
import { cn } from '../../lib/cn'
import ReadingExamPane from '../reading/ReadingExamPane'
import HandwritingUploadModal from '../writing-translation/HandwritingUploadModal'
import {
  AlertTriangleIcon,
  Badge,
  Button,
  ClockIcon,
  Dialog,
  FlagIcon,
  InlineAlert,
  LockIcon,
  Surface,
  Textarea,
  toast
} from '../ui'

interface MockExamArenaProps {
  payload: MockExamPayload
  onExitArena: () => void
  onSubmitted: (report: MockScoreReportData) => void
  onOpenSettings?: () => void
}

const STAGE1_WRITING_SEC = 30 * 60
const LISTENING_BUFFER_SEC = 120
const STAGE3_CARD2_SEC = 70 * 60

type Card2Tab = ReadingSectionCode | 'translation'

interface MockExamTimerHandle {
  getSnapshot: () => {
    stageElapsedMs: MockDraftPayload['stageElapsedMs']
    listeningBufferRemainingSec: number
  }
}

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec))
  const m = Math.floor(s / 60)
  const rem = s % 60
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`
}

function countEnglishWords(text: string): number {
  const t = text.trim()
  return t ? t.split(/\s+/).filter(Boolean).length : 0
}

/** 独立叶计时器：隔离每秒刷新，避免整个考场与 30 题阅读区每秒重渲染，且不在 state updater 中触发副作用 */
function MockExamTimer({
  stage,
  isStrict,
  initialStageElapsedMs,
  initialBufferRemainingSec,
  audioEnded,
  audioDurationSec,
  audioRef,
  submittingRef,
  onStageTimeout,
  onBufferTimeout,
  onCard2Timeout,
  ref
}: {
  stage: MockExamStage
  isStrict: boolean
  initialStageElapsedMs: MockDraftPayload['stageElapsedMs']
  initialBufferRemainingSec: number
  audioEnded: boolean
  audioDurationSec: number
  audioRef: RefObject<HTMLAudioElement | null>
  submittingRef: RefObject<boolean>
  onStageTimeout: (nextStage: MockExamStage) => void
  onBufferTimeout: () => void
  onCard2Timeout: () => void
  ref?: Ref<MockExamTimerHandle>
}): React.JSX.Element {
  const [elapsedMs, setElapsedMs] = useState(initialStageElapsedMs)
  const [bufferRemainingSec, setBufferRemainingSec] = useState(initialBufferRemainingSec)
  const [audioSec, setAudioSec] = useState(0)

  const elapsedMsRef = useRef(initialStageElapsedMs)
  const bufferRemainingRef = useRef(initialBufferRemainingSec)
  const firedRef = useRef({
    writing: false,
    buffer: false,
    reading_translation: false
  })

  const onStageTimeoutRef = useRef(onStageTimeout)
  onStageTimeoutRef.current = onStageTimeout
  const onBufferTimeoutRef = useRef(onBufferTimeout)
  onBufferTimeoutRef.current = onBufferTimeout
  const onCard2TimeoutRef = useRef(onCard2Timeout)
  onCard2TimeoutRef.current = onCard2Timeout

  useImperativeHandle(
    ref,
    () => ({
      getSnapshot: () => ({
        stageElapsedMs: { ...elapsedMsRef.current },
        listeningBufferRemainingSec: bufferRemainingRef.current
      })
    }),
    []
  )

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (submittingRef.current) return

      if (stage === 'writing') {
        const nextW = elapsedMsRef.current.writing + 1000
        elapsedMsRef.current = { ...elapsedMsRef.current, writing: nextW }
        setElapsedMs(elapsedMsRef.current)

        if (isStrict && nextW >= STAGE1_WRITING_SEC * 1000 && !firedRef.current.writing) {
          firedRef.current.writing = true
          onStageTimeoutRef.current('listening')
        }
      } else if (stage === 'listening') {
        const nextL = elapsedMsRef.current.listening + 1000
        elapsedMsRef.current = { ...elapsedMsRef.current, listening: nextL }
        setElapsedMs(elapsedMsRef.current)

        if (audioEnded) {
          const nextBuf = Math.max(0, bufferRemainingRef.current - 1)
          bufferRemainingRef.current = nextBuf
          setBufferRemainingSec(nextBuf)

          if (isStrict && nextBuf === 0 && !firedRef.current.buffer) {
            firedRef.current.buffer = true
            onBufferTimeoutRef.current()
          }
        } else {
          const cur = Math.floor(audioRef.current?.currentTime ?? 0)
          setAudioSec(cur)
        }
      } else if (stage === 'reading_translation') {
        const nextRt = elapsedMsRef.current.reading_translation + 1000
        elapsedMsRef.current = { ...elapsedMsRef.current, reading_translation: nextRt }
        setElapsedMs(elapsedMsRef.current)

        if (
          isStrict &&
          nextRt >= STAGE3_CARD2_SEC * 1000 &&
          !firedRef.current.reading_translation
        ) {
          firedRef.current.reading_translation = true
          onCard2TimeoutRef.current()
        }
      }
    }, 1000)
    return () => window.clearInterval(timer)
  }, [stage, isStrict, audioEnded, audioRef, submittingRef])

  let label: string
  let clock: string
  let urgent = false

  if (stage === 'writing') {
    const elapsedSec = Math.floor(elapsedMs.writing / 1000)
    const rem = Math.max(0, STAGE1_WRITING_SEC - elapsedSec)
    label = isStrict ? '写作倒计时' : '写作用时'
    clock = isStrict ? formatClock(rem) : formatClock(elapsedSec)
    urgent = isStrict && rem <= 300
  } else if (stage === 'listening') {
    if (audioEnded) {
      label = '涂卡收卡倒计时'
      clock = formatClock(bufferRemainingSec)
      urgent = bufferRemainingSec <= 30
    } else {
      const remAudio = Math.max(0, audioDurationSec - audioSec)
      label = '听力剩余播音'
      clock = formatClock(remAudio)
      urgent = false
    }
  } else {
    const elapsedSec = Math.floor(elapsedMs.reading_translation / 1000)
    const rem = Math.max(0, STAGE3_CARD2_SEC - elapsedSec)
    label = isStrict ? '答题卡 2 倒计时' : '卡 2 用时'
    clock = isStrict ? formatClock(rem) : formatClock(elapsedSec)
    urgent = isStrict && rem <= 300
  }

  return (
    <div
      className={cn(
        'inline-flex items-center gap-2 rounded-ctl border px-3 py-1 font-mono text-fine font-semibold tnum',
        urgent ? 'border-bad bg-bad-soft text-bad' : 'border-line bg-surface-sunken text-ink'
      )}
    >
      {urgent ? (
        <AlertTriangleIcon size="xs" className="text-bad" />
      ) : (
        <ClockIcon size="xs" className="text-ink-3" />
      )}
      <span className="text-caption font-normal text-ink-3">{label}</span>
      <span>{clock}</span>
    </div>
  )
}

/** 独立音频进度叶组件：仅在时间推进时局部重绘进度条，不触发考场重渲染 */
function MockAudioProgressDisplay({
  audioRef,
  audioDurationSec,
  initialTimeSec,
  answeredCount,
  totalCount
}: {
  audioRef: RefObject<HTMLAudioElement | null>
  audioDurationSec: number
  initialTimeSec: number
  answeredCount: number
  totalCount: number
}): React.JSX.Element {
  const [timeSec, setTimeSec] = useState(initialTimeSec)

  useEffect(() => {
    const el = audioRef.current
    if (!el) return
    const sync = (): void => {
      setTimeSec(Math.floor(el.currentTime || 0))
    }
    el.addEventListener('timeupdate', sync)
    el.addEventListener('seeked', sync)
    return () => {
      el.removeEventListener('timeupdate', sync)
      el.removeEventListener('seeked', sync)
    }
  }, [audioRef])

  const pct =
    audioDurationSec > 0 ? Math.min(100, Math.round((timeSec / audioDurationSec) * 100)) : 0

  return (
    <>
      <div className="h-2 w-full overflow-hidden rounded-pill bg-surface-sunken">
        <div
          className="h-full rounded-pill bg-accent transition-[width] duration-300"
          style={{ width: `${pct}%` }}
        />
      </div>
      <div className="flex justify-between font-mono text-caption text-ink-3 tnum">
        <span>{formatClock(timeSec)}</span>
        <span>
          已选 {answeredCount} / {totalCount} 题
        </span>
        <span>{formatClock(audioDurationSec)}</span>
      </div>
    </>
  )
}

export default function MockExamArena({
  payload,
  onExitArena,
  onSubmitted,
  onOpenSettings
}: MockExamArenaProps): React.JSX.Element {
  const isStrict = payload.mode === 'strict'
  const initialBufferSec = payload.draft.listeningBufferRemainingSec ?? LISTENING_BUFFER_SEC
  const initialAudioEnded =
    Boolean(payload.draft.listeningAudioEnded) || initialBufferSec < LISTENING_BUFFER_SEC
  const initialAudioTimeSec = initialAudioEnded
    ? 0
    : Math.max(0, payload.draft.listeningAudioTimeSec ?? 0)

  const [stage, setStage] = useState<MockExamStage>(
    payload.draft.currentStage === 'done' ? 'writing' : payload.draft.currentStage
  )
  const [writingText, setWritingText] = useState(payload.draft.writingText ?? '')
  const [translationText, setTranslationText] = useState(payload.draft.translationText ?? '')
  const [listeningAnswers, setListeningAnswers] = useState<Record<number, string | null>>(
    payload.draft.listeningAnswers ?? {}
  )
  const [readingAnswers, setReadingAnswers] = useState<Record<number, string | null>>(
    payload.draft.readingAnswers ?? {}
  )
  const [flagged, setFlagged] = useState<Record<string, boolean>>(
    payload.draft.flaggedQuestions ?? {}
  )

  // Stage 2 音频播放与 120s 涂卡缓冲状态
  const [audioEnded, setAudioEnded] = useState(initialAudioEnded)
  const [audioPlaying, setAudioPlaying] = useState(false)
  const [audioDurationSec, setAudioDurationSec] = useState(
    Math.round((payload.listening.audio?.durationMs ?? 1500000) / 1000)
  )

  const [card2Tab, setCard2Tab] = useState<Card2Tab>('A')
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [confirmAction, setConfirmAction] = useState<'to-listening' | 'to-card2' | 'submit' | 'exit' | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null)
  const [handwritingTarget, setHandwritingTarget] = useState<'writing' | 'translation' | null>(null)

  const audioRef = useRef<HTMLAudioElement | null>(null)
  const timerRef = useRef<MockExamTimerHandle | null>(null)
  const dirtyRef = useRef(false)
  const submittingRef = useRef(false)
  const exitedRef = useRef(false)
  const maxReachedAudioTimeRef = useRef(initialAudioTimeSec)
  const restoredSeekRef = useRef(false)
  const mountedRef = useRef(true)

  const getCurrentDraft = useCallback(
    (overrideStage?: MockExamStage): MockDraftPayload => {
      const snap = timerRef.current?.getSnapshot() ?? {
        stageElapsedMs: payload.draft.stageElapsedMs,
        listeningBufferRemainingSec: initialBufferSec
      }
      return {
        currentStage: overrideStage ?? stage,
        stageElapsedMs: snap.stageElapsedMs,
        listeningBufferRemainingSec: snap.listeningBufferRemainingSec,
        listeningAudioTimeSec: Math.floor(maxReachedAudioTimeRef.current),
        listeningAudioEnded: audioEnded,
        writingText,
        translationText,
        listeningAnswers,
        readingAnswers,
        flaggedQuestions: flagged
      }
    },
    [
      payload.draft.stageElapsedMs,
      initialBufferSec,
      stage,
      audioEnded,
      writingText,
      translationText,
      listeningAnswers,
      readingAnswers,
      flagged
    ]
  )

  const getCurrentDraftRef = useRef(getCurrentDraft)
  getCurrentDraftRef.current = getCurrentDraft

  useEffect(() => {
    dirtyRef.current = true
  }, [stage, audioEnded, writingText, translationText, listeningAnswers, readingAnswers, flagged])

  const persistCheckpoint = useCallback(
    async (overrideStage?: MockExamStage) => {
      try {
        const snapshot = getCurrentDraftRef.current(overrideStage)
        await call(() => window.api.mock.saveCheckpoint(payload.sessionId, snapshot))
        dirtyRef.current = false
        if (mountedRef.current) {
          setLastSavedAt(new Date().toLocaleTimeString('zh-CN', { hour12: false }))
        }
      } catch {
        // 断点保存静默重试，不打断作答
      }
    },
    [payload.sessionId]
  )

  // 每 15 秒自动断点防丢保存 + beforeunload/unmount 兜底
  useEffect(() => {
    mountedRef.current = true
    const timer = window.setInterval(() => {
      if (dirtyRef.current && !submittingRef.current && !exitedRef.current) {
        void persistCheckpoint()
      }
    }, 15_000)

    const onBeforeUnload = (): void => {
      if (dirtyRef.current && !submittingRef.current && !exitedRef.current) {
        void persistCheckpoint()
      }
    }
    window.addEventListener('beforeunload', onBeforeUnload)

    return () => {
      mountedRef.current = false
      window.clearInterval(timer)
      window.removeEventListener('beforeunload', onBeforeUnload)
      audioRef.current?.pause()
      if (dirtyRef.current && !submittingRef.current && !exitedRef.current) {
        void persistCheckpoint()
      }
    }
  }, [persistCheckpoint])

  const handleFinalSubmit = useCallback(async () => {
    if (submittingRef.current) return
    submittingRef.current = true
    setSubmitting(true)
    setConfirmAction(null)
    audioRef.current?.pause()
    try {
      const report = await call(() =>
        window.api.mock.submit({
          sessionId: payload.sessionId,
          draft: getCurrentDraftRef.current()
        })
      )
      dirtyRef.current = false
      toast.success('全真模考交卷成功！已生成 710 分成绩单与四维诊断')
      onSubmitted(report)
    } catch (e) {
      submittingRef.current = false
      toast.error(`交卷失败：${e instanceof Error ? e.message : String(e)}`)
    } finally {
      if (mountedRef.current) setSubmitting(false)
    }
  }, [payload.sessionId, onSubmitted])

  const transitionToStage = useCallback(
    (nextStage: MockExamStage) => {
      if (nextStage !== 'listening') {
        audioRef.current?.pause()
      }
      setConfirmAction(null)
      setStage(nextStage)
      void persistCheckpoint(nextStage)
    },
    [persistCheckpoint]
  )

  // Stage 2 自动播放官方音频并锁定 1.0x（已播完进入涂卡缓冲则不再重播）
  useEffect(() => {
    if (stage !== 'listening' || audioEnded) return
    const el = audioRef.current
    if (!el) return
    el.playbackRate = 1.0
    void el.play().then(
      () => setAudioPlaying(true),
      () => setAudioPlaying(false)
    )
  }, [stage, audioEnded])

  const allListeningQuestions = useMemo(
    () => payload.listening.sections.flatMap((s) => s.questions),
    [payload.listening]
  )
  const listeningAnsweredCount = useMemo(
    () => allListeningQuestions.filter((q) => Boolean(listeningAnswers[q.id])).length,
    [allListeningQuestions, listeningAnswers]
  )
  const allReadingQuestions = useMemo(
    () => payload.reading.passages.flatMap((p) => p.questions),
    [payload.reading]
  )
  const readingAnsweredCount = useMemo(
    () => allReadingQuestions.filter((q) => Boolean(readingAnswers[q.id])).length,
    [allReadingQuestions, readingAnswers]
  )
  const readingFlaggedMap = useMemo(
    () =>
      Object.fromEntries(
        allReadingQuestions.map((q) => [q.id, Boolean(flagged[`R-${q.id}`])])
      ),
    [allReadingQuestions, flagged]
  )

  const audioUrl = payload.listening.audio
    ? buildAudioUrl(payload.listening.audio.absolutePath)
    : null

  return (
    <div className="flex h-full flex-col bg-canvas text-ink">
      {/* 顶部考场全局状态条 */}
      <header className="app-drag-region app-titlebar-safe-end flex min-h-14 shrink-0 flex-wrap items-center justify-between gap-3 border-b border-line bg-surface px-4 py-2">
        <div className="app-no-drag flex flex-wrap items-center gap-2.5">
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setConfirmAction('exit')}
          >
            暂离考场
          </Button>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-body font-semibold text-ink">{payload.title}</span>
              <Badge tone={isStrict ? 'brand' : 'neutral'}>
                {isStrict ? '严格考场模式' : '自由模式'}
              </Badge>
              {payload.sharedListeningAudio && (
                <Badge tone="warn">听力同考期共用卷</Badge>
              )}
            </div>
            <div className="flex items-center gap-2 text-micro text-ink-3">
              <span>
                {stage === 'writing'
                  ? '阶段 1/3 · 答题卡 1 正面（写作）'
                  : stage === 'listening'
                    ? '阶段 2/3 · 答题卡 1 背面（听力）'
                    : '阶段 3/3 · 答题卡 2（阅读 + 翻译，卡1已锁）'}
              </span>
              {lastSavedAt && <span>· 断点已保存 {lastSavedAt}</span>}
            </div>
          </div>
        </div>

        <div className="app-no-drag flex flex-wrap items-center gap-2">
          <MockExamTimer
            ref={timerRef}
            stage={stage}
            isStrict={isStrict}
            initialStageElapsedMs={payload.draft.stageElapsedMs}
            initialBufferRemainingSec={initialBufferSec}
            audioEnded={audioEnded}
            audioDurationSec={audioDurationSec}
            audioRef={audioRef}
            submittingRef={submittingRef}
            onStageTimeout={(nextStage) => {
              toast.info('Part I 写作 30 分钟时间到，已自动切换至 Part II 听力')
              transitionToStage(nextStage)
            }}
            onBufferTimeout={() => {
              toast.info('涂卡缓冲结束！已强制收缴答题卡 1，进入答题卡 2（阅读与翻译）')
              transitionToStage('reading_translation')
            }}
            onCard2Timeout={() => {
              toast.info('答题卡 2（70 分钟）时间到，系统正在自动收卷…')
              void handleFinalSubmit()
            }}
          />

          <Button size="sm" variant="outline" onClick={() => setDrawerOpen(true)}>
            答题卡总览
          </Button>

          {stage === 'writing' && (
            <Button
              size="sm"
              variant="primary"
              onClick={() => setConfirmAction('to-listening')}
            >
              交写作并进入听力
            </Button>
          )}
          {stage === 'listening' && (
            <Button
              size="sm"
              variant="primary"
              disabled={isStrict && !audioEnded}
              onClick={() => setConfirmAction('to-card2')}
            >
              {isStrict && !audioEnded ? '音频播完后可收卡' : '收缴答题卡 1 → 卡 2'}
            </Button>
          )}
          {stage === 'reading_translation' && (
            <Button
              size="sm"
              variant="primary"
              loading={submitting}
              onClick={() => setConfirmAction('submit')}
            >
              整卷交卷
            </Button>
          )}
        </div>
      </header>

      {/* 考场主工作区 */}
      <main className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-8">
        <div className="mx-auto max-w-[1440px] space-y-4">
          {/* Stage 1: Part I 写作 */}
          {stage === 'writing' && (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              <Surface elevation="raised" padding="md" className="space-y-3 lg:col-span-5">
                <div className="flex items-center justify-between gap-2">
                  <Badge tone="sectionB">Part I Writing（30 分钟）</Badge>
                  <Badge tone="neutral">
                    {payload.level === 'CET4' ? '120–180 词' : '150–200 词'}
                  </Badge>
                </div>
                <p className="text-body leading-relaxed text-ink">{payload.writing.directions}</p>
                {payload.writing.openingSentence && (
                  <div className="rounded-ctl border border-accent/30 bg-accent-soft/45 p-3">
                    <span className="text-caption font-semibold text-accent">
                      指定给定首句（须原样照抄）：
                    </span>
                    <p className="mt-1 font-mono text-fine text-ink">
                      {payload.writing.openingSentence}
                    </p>
                  </div>
                )}
                {isStrict && (
                  <InlineAlert tone="info">
                    严格考场模式已锁定查词、提纲与 AI 辅助，并禁止提前偷看听力题面。
                  </InlineAlert>
                )}
              </Surface>

              <Surface elevation="raised" padding="md" className="space-y-3 lg:col-span-7">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-body font-semibold text-ink">答题卡 1 正面 · 作文区</span>
                  <div className="flex items-center gap-2">
                    <span className="tnum font-mono text-fine text-ink-3">
                      词数：{countEnglishWords(writingText)} 词
                    </span>
                    <Button
                      size="xs"
                      variant="outline"
                      onClick={() => setHandwritingTarget('writing')}
                    >
                      拍照/粘贴手写卷
                    </Button>
                  </div>
                </div>
                <Textarea
                  aria-label="模考写作输入区"
                  rows={18}
                  value={writingText}
                  onChange={(e) => setWritingText(e.target.value)}
                  placeholder="请在此撰写完整英文作文..."
                  className="resize-y border-line bg-canvas p-4 font-sans text-reading leading-[1.7] text-ink"
                />
              </Surface>
            </div>
          )}

          {/* Stage 2: Part II 听力理解 */}
          {stage === 'listening' && (
            <div className="space-y-4">
              <Surface elevation="raised" padding="md" className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone="brand">Part II Listening Comprehension（25 题）</Badge>
                    <Badge tone={audioEnded ? 'warn' : 'ok'}>
                      {audioEnded
                        ? '音频已结束 · 涂卡缓冲中（见右上角倒计时）'
                        : audioPlaying
                          ? '正在 1.0x 播音中'
                          : '点击播放音频'}
                    </Badge>
                    {isStrict && (
                      <Badge tone="neutral" className="gap-1">
                        <LockIcon size="xs" /> 禁暂停/倍速/拖拽
                      </Badge>
                    )}
                  </div>

                  {!audioPlaying && !audioEnded && audioUrl && (
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => {
                        const el = audioRef.current
                        if (el) {
                          el.playbackRate = 1.0
                          void el.play().then(() => setAudioPlaying(true))
                        }
                      }}
                    >
                      开始播音
                    </Button>
                  )}

                  {!isStrict && audioUrl && !audioEnded && (
                    <Button
                      size="xs"
                      variant="outline"
                      onClick={() => {
                        const el = audioRef.current
                        if (!el) return
                        if (el.paused) {
                          void el.play().then(() => setAudioPlaying(true))
                        } else {
                          el.pause()
                          setAudioPlaying(false)
                        }
                      }}
                    >
                      {audioPlaying ? '暂停' : '继续'}
                    </Button>
                  )}
                </div>

                {audioUrl ? (
                  <div className="space-y-1.5">
                    <audio
                      ref={audioRef}
                      src={audioUrl}
                      onLoadedMetadata={(e) => {
                        const el = e.currentTarget
                        const dur = Math.round(el.duration || 0)
                        if (dur > 0) setAudioDurationSec(dur)
                        if (!audioEnded && !restoredSeekRef.current && initialAudioTimeSec > 0) {
                          restoredSeekRef.current = true
                          if (dur > 0 && initialAudioTimeSec >= dur - 1) {
                            setAudioPlaying(false)
                            setAudioEnded(true)
                          } else {
                            el.currentTime = initialAudioTimeSec
                            maxReachedAudioTimeRef.current = initialAudioTimeSec
                          }
                        }
                      }}
                      onTimeUpdate={(e) => {
                        const el = e.currentTarget
                        const cur = el.currentTime || 0
                        if (isStrict) {
                          if (cur >= maxReachedAudioTimeRef.current) {
                            maxReachedAudioTimeRef.current = cur
                          }
                          if (Math.abs(el.playbackRate - 1) > 0.01) {
                            el.playbackRate = 1.0
                          }
                        } else {
                          maxReachedAudioTimeRef.current = cur
                        }
                      }}
                      onRateChange={(e) => {
                        if (isStrict && Math.abs(e.currentTarget.playbackRate - 1) > 0.01) {
                          e.currentTarget.playbackRate = 1.0
                        }
                      }}
                      onSeeking={(e) => {
                        if (isStrict && stage === 'listening' && !audioEnded) {
                          const target = maxReachedAudioTimeRef.current
                          if (Math.abs(e.currentTarget.currentTime - target) > 1.5) {
                            e.currentTarget.currentTime = target
                          }
                        }
                      }}
                      onPause={(e) => {
                        if (
                          isStrict &&
                          !e.currentTarget.ended &&
                          stage === 'listening' &&
                          !audioEnded &&
                          !exitedRef.current &&
                          !submittingRef.current
                        ) {
                          void e.currentTarget.play().catch(() => {})
                        }
                      }}
                      onEnded={() => {
                        setAudioPlaying(false)
                        setAudioEnded(true)
                        toast.info('听力录音播放完毕，请在 120 秒内完成答题卡 1 检查！')
                      }}
                    />
                    <MockAudioProgressDisplay
                      audioRef={audioRef}
                      audioDurationSec={audioDurationSec}
                      initialTimeSec={initialAudioTimeSec}
                      answeredCount={listeningAnsweredCount}
                      totalCount={allListeningQuestions.length}
                    />
                  </div>
                ) : (
                  <InlineAlert tone="bad">未找到本套听力音频文件，请先检查本地素材。</InlineAlert>
                )}
              </Surface>

              {/* 听力 25 题选项列表（无题干剧透、无原文、无查词） */}
              <div className="space-y-4">
                {payload.listening.sections.map((sec) => (
                  <Surface key={sec.code} elevation="raised" padding="md" className="space-y-3">
                    <h2 className="border-b border-line pb-2 text-body font-semibold text-ink">
                      {sec.title}
                    </h2>
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                      {sec.questions.map((q) => {
                        const sel = listeningAnswers[q.id] ?? null
                        const flagKey = `L-${q.id}`
                        const isFlagged = !!flagged[flagKey]
                        return (
                          <div
                            key={q.id}
                            className="space-y-2 rounded-ctl border border-line bg-surface-sunken/40 p-3"
                          >
                            <div className="flex items-center justify-between">
                              <span className="tnum font-mono text-fine font-bold text-accent">
                                Q{q.qNo}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setFlagged((prev) => ({ ...prev, [flagKey]: !prev[flagKey] }))
                                }
                                className={cn(
                                  'rounded-sm p-1',
                                  isFlagged ? 'text-warn' : 'text-ink-4 hover:text-ink-2'
                                )}
                              >
                                <FlagIcon size="xs" filled={isFlagged} />
                              </button>
                            </div>
                            <div className="space-y-1.5">
                              {q.options.map((opt) => {
                                const picked = sel === opt.label
                                return (
                                  <button
                                    key={opt.label}
                                    type="button"
                                    onClick={() =>
                                      setListeningAnswers((prev) => ({
                                        ...prev,
                                        [q.id]: picked ? null : opt.label
                                      }))
                                    }
                                    className={cn(
                                      'flex w-full items-start gap-2 rounded-ctl border px-2.5 py-1.5 text-left text-fine transition-colors',
                                      picked
                                        ? 'border-accent bg-accent-soft font-medium text-ink'
                                        : 'border-line bg-surface hover:border-accent/50'
                                    )}
                                  >
                                    <span
                                      className={cn(
                                        'mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-sm font-mono text-caption font-semibold',
                                        picked
                                          ? 'bg-accent text-accent-ink'
                                          : 'bg-surface-sunken text-ink-3'
                                      )}
                                    >
                                      {opt.label}
                                    </span>
                                    <span lang="en" className="flex-1 font-serif">
                                      {opt.content}
                                    </span>
                                  </button>
                                )
                              })}
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  </Surface>
                ))}
              </div>
            </div>
          )}

          {/* Stage 3: 答题卡 2（阅读 + 翻译，70 分钟） */}
          {stage === 'reading_translation' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      ['A', 'Part III 阅读 A (选词 26–35)'],
                      ['B', 'Part III 阅读 B (匹配 36–45)'],
                      ['C1', 'Part III 阅读 C1 (46–50)'],
                      ['C2', 'Part III 阅读 C2 (51–55)'],
                      ['translation', 'Part IV 段落翻译 (汉译英)']
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setCard2Tab(id)}
                      className={cn(
                        'min-h-8 rounded-ctl border px-3 py-1 text-fine font-medium transition-colors',
                        card2Tab === id
                          ? 'border-accent bg-accent-soft text-accent'
                          : 'border-line bg-surface text-ink-2 hover:bg-surface-sunken'
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <Badge tone="neutral" className="gap-1">
                  <LockIcon size="xs" /> 答题卡 1（写作+听力）已锁定收缴
                </Badge>
              </div>

              {card2Tab === 'translation' ? (
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                  <Surface elevation="raised" padding="md" className="space-y-3 lg:col-span-5">
                    <div className="flex items-center justify-between">
                      <Badge tone="sectionA">Part IV Translation</Badge>
                      <Badge tone="neutral">{payload.translation.category}</Badge>
                    </div>
                    <p className="text-body leading-relaxed text-ink">
                      {payload.translation.sourceCn}
                    </p>
                  </Surface>

                  <Surface elevation="raised" padding="md" className="space-y-3 lg:col-span-7">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-body font-semibold text-ink">答题卡 2 · 英语译文区</span>
                      <div className="flex items-center gap-2">
                        <span className="tnum font-mono text-fine text-ink-3">
                          词数：{countEnglishWords(translationText)} 词
                        </span>
                        <Button
                          size="xs"
                          variant="outline"
                          onClick={() => setHandwritingTarget('translation')}
                        >
                          拍照/粘贴手写卷
                        </Button>
                      </div>
                    </div>
                    <Textarea
                      aria-label="模考翻译输入区"
                      rows={15}
                      value={translationText}
                      onChange={(e) => setTranslationText(e.target.value)}
                      placeholder="请在此输入完整英语译文..."
                      className="resize-y border-line bg-canvas p-4 font-sans text-reading leading-[1.7] text-ink"
                    />
                  </Surface>
                </div>
              ) : (
                <ReadingExamPane
                  passages={payload.reading.passages}
                  activeSection={card2Tab}
                  answers={readingAnswers}
                  onSelectAnswer={(qId, lbl) =>
                    setReadingAnswers((prev) => ({ ...prev, [qId]: lbl }))
                  }
                  examStrictMode={isStrict}
                  showPosHints={!isStrict}
                  highlightOptionFocus={!isStrict}
                  flaggedQuestions={readingFlaggedMap}
                  onToggleFlag={(qId) =>
                    setFlagged((prev) => ({ ...prev, [`R-${qId}`]: !prev[`R-${qId}`] }))
                  }
                />
              )}
            </div>
          )}
        </div>
      </main>

      {/* 全局题号速跳答题卡抽屉弹窗 */}
      <Dialog
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title="全卷答题卡进度总览"
        description="点击任意未锁定题块可快速跳转；已收缴的答题卡 1 仅展示状态。"
        size="lg"
        footer={
          <Button variant="primary" size="sm" onClick={() => setDrawerOpen(false)}>
            关闭
          </Button>
        }
      >
        <div className="space-y-4 text-fine">
          <div className="flex items-center justify-between rounded-ctl border border-line bg-surface-sunken/50 px-3 py-2">
            <span>Part I 写作（答题卡 1 正面）</span>
            <Badge tone={stage === 'writing' ? 'brand' : 'neutral'}>
              {stage === 'writing' ? '作答中' : '已收缴锁定'} · {countEnglishWords(writingText)} 词
            </Badge>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="font-semibold">Part II 听力（1–25 题）</span>
              <span className="text-caption text-ink-3">
                已答 {listeningAnsweredCount}/25 {stage === 'reading_translation' ? '· 已锁定' : ''}
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {allListeningQuestions.map((q) => {
                const answered = Boolean(listeningAnswers[q.id])
                return (
                  <span
                    key={q.id}
                    className={cn(
                      'tnum inline-flex h-7 w-7 items-center justify-center rounded-sm border font-mono text-caption',
                      answered
                        ? 'border-accent bg-accent-soft text-accent font-semibold'
                        : 'border-line bg-surface text-ink-3'
                    )}
                  >
                    {q.qNo}
                  </span>
                )
              })}
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="font-semibold">Part III 阅读（26–55 题）</span>
              <span className="text-caption text-ink-3">已答 {readingAnsweredCount}/30</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {allReadingQuestions.map((q) => {
                const answered = Boolean(readingAnswers[q.id])
                const isFlagged = Boolean(flagged[`R-${q.id}`])
                return (
                  <button
                    key={q.id}
                    type="button"
                    disabled={stage !== 'reading_translation'}
                    onClick={() => {
                      setCard2Tab(q.sectionCode)
                      setDrawerOpen(false)
                    }}
                    className={cn(
                      'tnum inline-flex h-7 w-7 items-center justify-center rounded-sm border font-mono text-caption',
                      isFlagged && 'ring-1 ring-warn',
                      answered
                        ? 'border-accent bg-accent-soft text-accent font-semibold'
                        : 'border-line bg-surface text-ink-3'
                    )}
                  >
                    {q.qNo}
                  </button>
                )
              })}
            </div>
          </div>

          <div className="flex items-center justify-between rounded-ctl border border-line bg-surface-sunken/50 px-3 py-2">
            <span>Part IV 段落翻译（答题卡 2）</span>
            <Button
              size="xs"
              variant="ghost"
              disabled={stage !== 'reading_translation'}
              onClick={() => {
                setCard2Tab('translation')
                setDrawerOpen(false)
              }}
            >
              {countEnglishWords(translationText)} 词 · 去作答
            </Button>
          </div>
        </div>
      </Dialog>

      {/* 二次确认弹窗 */}
      <Dialog
        open={confirmAction !== null}
        onClose={() => setConfirmAction(null)}
        size="sm"
        title={
          confirmAction === 'to-listening'
            ? '确认结束写作并进入听力？'
            : confirmAction === 'to-card2'
              ? '确认收缴答题卡 1？'
              : confirmAction === 'submit'
                ? '确认整卷交卷？'
                : '暂离模考考场？'
        }
        footer={
          <>
            <Button size="sm" variant="ghost" onClick={() => setConfirmAction(null)}>
              继续作答
            </Button>
            <Button
              size="sm"
              variant="primary"
              loading={submitting}
              onClick={() => {
                if (confirmAction === 'to-listening') transitionToStage('listening')
                else if (confirmAction === 'to-card2') transitionToStage('reading_translation')
                else if (confirmAction === 'submit') void handleFinalSubmit()
                else if (confirmAction === 'exit') {
                  exitedRef.current = true
                  audioRef.current?.pause()
                  void persistCheckpoint().finally(onExitArena)
                }
              }}
            >
              确认
            </Button>
          </>
        }
      >
        <p className="text-body leading-relaxed text-ink-2">
          {confirmAction === 'to-listening' &&
            '进入 Part II 听力后，Part I 写作正文将被永久锁定且不可修改，确定现在进入听力吗？'}
          {confirmAction === 'to-card2' &&
            '进入答题卡 2 后，答题卡 1（写作 + 听力 25 题）将强制收缴锁定，不可回看修改。'}
          {confirmAction === 'submit' &&
            `当前阅读已答 ${readingAnsweredCount}/30 题、翻译 ${countEnglishWords(translationText)} 词。交卷后将立刻结算 710 分成绩单并同步错题本。`}
          {confirmAction === 'exit' &&
            '系统已自动为您保存断点进度，您可以稍后从「710 分模考大厅」点击继续考场恢复。'}
        </p>
      </Dialog>

      <HandwritingUploadModal
        open={handwritingTarget !== null}
        onClose={() => setHandwritingTarget(null)}
        taskType={handwritingTarget ?? 'writing'}
        setKey={payload.wtSetKey}
        hasExistingDraft={
          handwritingTarget === 'writing'
            ? writingText.trim().length > 0
            : translationText.trim().length > 0
        }
        onOpenSettings={onOpenSettings}
        onApplyTranscript={(text, mode) => {
          if (handwritingTarget === 'writing') {
            setWritingText((prev) => (mode === 'append' && prev.trim() ? `${prev.trimEnd()}\n\n${text}` : text))
          } else {
            setTranslationText((prev) => (mode === 'append' && prev.trim() ? `${prev.trimEnd()}\n\n${text}` : text))
          }
          toast.success('已将手写答题纸转录填入答卷')
        }}
      />
    </div>
  )
}
