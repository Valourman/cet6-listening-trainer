import { useCallback, useEffect, useState } from 'react'
import type {
  DrillComposeResult,
  DrillItem,
  DrillSubmitResult,
  OptionLabel,
  SectionCode
} from '@shared/types/domain'
import { call } from '../lib/ipc'
import { cn } from '../lib/cn'
import { playerEngine } from '../lib/player-engine'
import { usePlayerStore } from '../stores/player.store'
import Waveform from '../components/player/Waveform'
import { Badge, Button } from '../components/ui'

interface DrillPageProps {
  initialDrill: DrillComposeResult
  onExit: () => void
  onRestart: () => void
}

const OPTION_LABELS: readonly OptionLabel[] = ['A', 'B', 'C', 'D'] as const

const SECTION_BADGES: Record<
  SectionCode,
  { label: string; tone: 'sectionA' | 'sectionB' | 'sectionC' }
> = {
  A: { label: 'Section A · 长对话', tone: 'sectionA' },
  B: { label: 'Section B · 听力篇章', tone: 'sectionB' },
  C: { label: 'Section C · 讲座讲话', tone: 'sectionC' }
}

export default function DrillPage({
  initialDrill,
  onExit,
  onRestart
}: DrillPageProps): React.JSX.Element {
  const [items] = useState<DrillItem[]>(initialDrill.items)
  const [currentIndex, setCurrentIndex] = useState(0)
  const [userAnswers, setUserAnswers] = useState<Record<number, OptionLabel>>({})
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [result, setResult] = useState<DrillSubmitResult | null>(null)

  const playing = usePlayerStore((s) => s.playing)

  const currentItem: DrillItem | undefined = items[currentIndex]

  // 挂载/卸载及切题时重置播放器状态，防止真题页残留 A-B 循环/倍速或上一题时间戳污染
  useEffect(() => {
    usePlayerStore.getState().reset()
    return () => {
      usePlayerStore.getState().reset()
    }
  }, [currentItem?.questionId])

  const handleTogglePlay = useCallback((): void => {
    const store = usePlayerStore.getState()
    if (!store.playing && currentItem) {
      const startMs = currentItem.audioStartMs ?? 0
      const endMs = currentItem.audioEndMs
      if ((endMs != null && store.currentTimeMs >= endMs) || store.currentTimeMs < startMs) {
        store.seek(startMs)
      }
      playerEngine.play()
      return
    }
    playerEngine.togglePlay()
  }, [currentItem])

  // 监听播放时钟：播放到达该题 audioEndMs 时自动暂停
  useEffect(() => {
    if (!currentItem || currentItem.audioEndMs == null) return
    const endMs = currentItem.audioEndMs
    const unsub = usePlayerStore.subscribe((state) => {
      if (state.playing && state.currentTimeMs >= endMs) {
        playerEngine.pause()
      }
    })
    return () => unsub()
  }, [currentItem])

  // 键盘快捷键监听：A/B/C/D 选择，← / → 翻题，空格播放/暂停
  useEffect(() => {
    if (result) return // 结果态不响应答题快捷键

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

      const key = event.key
      if (key === 'ArrowLeft') {
        event.preventDefault()
        setCurrentIndex((prev) => Math.max(0, prev - 1))
        return
      }
      if (key === 'ArrowRight') {
        event.preventDefault()
        setCurrentIndex((prev) => Math.min(items.length - 1, prev + 1))
        return
      }
      if (key === ' ') {
        event.preventDefault()
        handleTogglePlay()
        return
      }

      const upper = key.toUpperCase()
      if (OPTION_LABELS.includes(upper as OptionLabel) && currentItem) {
        event.preventDefault()
        setUserAnswers((prev) => ({
          ...prev,
          [currentItem.questionId]: upper as OptionLabel
        }))
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [items.length, currentItem, result, handleTogglePlay])

  const selectAnswer = (label: OptionLabel): void => {
    if (!currentItem) return
    setUserAnswers((prev) => ({
      ...prev,
      [currentItem.questionId]: label
    }))
  }

  const handleSubmit = async (): Promise<void> => {
    setSubmitting(true)
    setSubmitError(null)
    try {
      const payload = {
        sessionId: initialDrill.sessionId,
        answers: items.map((it) => ({
          questionId: it.questionId,
          selectedLabel: userAnswers[it.questionId] ?? null
        }))
      }
      const res = await call(() => window.api.drill.submit(payload))
      setResult(res)
    } catch (e) {
      setSubmitError(e instanceof Error ? e.message : '交卷失败，请重试')
    } finally {
      setSubmitting(false)
    }
  }

  // 退出确认
  const handleExitConfirm = (): void => {
    if (result || Object.keys(userAnswers).length === 0) {
      onExit()
      return
    }
    if (window.confirm('确定要退出练习吗？未交卷的进度将不会保存。')) {
      onExit()
    }
  }

  // ---- 结果态 ----
  if (result) {
    const accuracy = Math.round((result.correct / (result.total || 1)) * 100)
    const perQuestionMap = new Map(result.perQuestion.map((q) => [q.questionId, q]))

    return (
      <div className="mx-auto max-w-3xl px-6 py-8 animate-fade-in">
        {/* 顶部总分 */}
        <div className="rounded-card border border-line bg-surface p-6 shadow-card text-center">
          <Badge
            tone={result.correct >= result.total * 0.6 ? 'brand' : 'bad'}
            className="text-[12px] px-3 py-1"
          >
            练习完成 · 掌握度已同步
          </Badge>
          <div className="mt-4 flex items-baseline justify-center gap-2">
            <span className="text-[44px] font-bold text-ink tnum">{result.correct}</span>
            <span className="text-[18px] text-ink-3 tnum">/ {result.total} 题正确</span>
          </div>
          <p className="mt-1 text-[13px] text-ink-3">
            正确率 {accuracy}% · 答对题目已提升掌握度，答错题目已重置掌握度并累加错次
          </p>

          <div className="mt-6 flex items-center justify-center gap-3 border-t border-line/60 pt-5">
            <Button variant="ghost" onClick={onExit}>
              返回错题本
            </Button>
            <Button variant="primary" onClick={onRestart}>
              再练一次
            </Button>
          </div>
        </div>

        {/* 逐题对错明细 */}
        <div className="mt-6 space-y-3">
          <h3 className="text-[14px] font-medium text-ink px-1">作答明细</h3>
          {items.map((item, idx) => {
            const qResult = perQuestionMap.get(item.questionId)
            const isCorrect = qResult?.isCorrect ?? false
            const answerLabel = qResult?.answerLabel ?? ''
            const selectedLabel = userAnswers[item.questionId] ?? null

            return (
              <div
                key={item.questionId}
                className={cn(
                  'rounded-card border p-4 transition-all bg-surface',
                  isCorrect ? 'border-line' : 'border-bad/30 bg-bad-soft/10'
                )}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-[14px] font-semibold text-ink">第 {idx + 1} 题</span>
                      <span className="text-[12px] text-ink-3">
                        （{item.paperTitle} 第 {item.qNo} 题）
                      </span>
                      <Badge tone={SECTION_BADGES[item.section].tone}>
                        {SECTION_BADGES[item.section].label}
                      </Badge>
                    </div>
                    {item.stem && (
                      <p className="mt-2 text-[13px] text-ink-2 leading-relaxed">{item.stem}</p>
                    )}
                  </div>

                  <span
                    className={cn(
                      'shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-medium',
                      isCorrect ? 'bg-ok-soft text-ok' : 'bg-bad-soft text-bad'
                    )}
                  >
                    {isCorrect ? '答对' : '答错'}
                  </span>
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2 text-[12px] rounded-ctl bg-surface-sunken/60 p-2.5">
                  <div className="flex items-center gap-1.5">
                    <span className="text-ink-4">你的作答：</span>
                    <span
                      className={cn(
                        'font-bold',
                        !selectedLabel ? 'text-ink-4' : isCorrect ? 'text-ok' : 'text-bad'
                      )}
                    >
                      {selectedLabel || '未作答'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-ink-4">正确答案：</span>
                    <span className="font-bold text-ok">{answerLabel}</span>
                  </div>
                </div>

                {/* 选项明细 */}
                <div className="mt-3 space-y-1 text-[12px]">
                  {item.options.map((opt) => (
                    <div
                      key={opt.label}
                      className={cn(
                        'flex items-start gap-2 rounded px-2 py-1',
                        opt.label === answerLabel
                          ? 'bg-ok-soft/60 font-medium text-ok'
                          : opt.label === selectedLabel && !isCorrect
                            ? 'bg-bad-soft/60 text-bad'
                            : 'text-ink-3'
                      )}
                    >
                      <span className="w-4 font-semibold">{opt.label}.</span>
                      <span className="flex-1">{opt.content}</span>
                    </div>
                  ))}
                </div>
              </div>
            )
          })}
        </div>
      </div>
    )
  }

  // ---- 作答态 ----
  if (!currentItem) {
    return (
      <div className="flex flex-col items-center justify-center py-20">
        <p className="text-[13px] text-ink-3">无作答题目</p>
        <Button variant="ghost" onClick={onExit} className="mt-4">
          返回错题本
        </Button>
      </div>
    )
  }

  const selected = userAnswers[currentItem.questionId] ?? null
  const isLast = currentIndex === items.length - 1

  return (
    <div className="mx-auto max-w-3xl px-6 py-6 animate-fade-in">
      {/* 顶部导航与进度 */}
      <div className="flex items-center justify-between border-b border-line pb-4">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="sm" onClick={handleExitConfirm}>
            退出练习
          </Button>
          <div className="h-4 w-px bg-line" />
          <span className="text-[13px] font-medium text-ink">自适应组卷</span>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-[13px] font-bold text-ink tnum">
            第 {currentIndex + 1} / {items.length} 题
          </span>
        </div>
      </div>

      {/* 题号进度指示点 */}
      <div className="mt-3 flex gap-1.5 overflow-x-auto pb-1">
        {items.map((item, idx) => {
          const isDone = Boolean(userAnswers[item.questionId])
          const isCurrent = idx === currentIndex
          return (
            <button
              key={item.questionId}
              type="button"
              onClick={() => setCurrentIndex(idx)}
              className={cn(
                'h-2 flex-1 min-w-[20px] rounded-full transition-all',
                isCurrent
                  ? 'bg-brand-600 ring-2 ring-brand-300'
                  : isDone
                    ? 'bg-brand-300 hover:bg-brand-400'
                    : 'bg-line hover:bg-ink-4'
              )}
              title={`第 ${idx + 1} 题`}
            />
          )
        })}
      </div>

      {/* 音频播放区域 */}
      <div className="mt-5 rounded-card border border-line bg-surface p-4 shadow-card">
        {currentItem.audioUrl ? (
          <div>
            <div className="mb-2 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="primary"
                  onClick={handleTogglePlay}
                  className="px-3"
                >
                  {playing ? '暂停' : '播放音频'}
                </Button>
                <span className="text-[11px] text-ink-4">（按空格键播放/暂停）</span>
              </div>
              <span className="text-[11px] text-ink-3 truncate max-w-xs">
                {currentItem.paperTitle}
              </span>
            </div>

            <div className="overflow-hidden rounded-ctl bg-surface-sunken/40">
              <Waveform
                key={currentItem.questionId}
                url={currentItem.audioUrl}
                peaks={null}
                knownDurationMs={0}
                onError={() => {
                  // 音频加载错误降级
                }}
                onReady={() => {
                  usePlayerStore.getState().seek(currentItem.audioStartMs ?? 0)
                }}
              />
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-center gap-2 py-4 text-[12px] text-ink-3">
            <span className="rounded bg-surface-sunken px-2 py-1 text-ink-4">提示</span>
            本题所属试卷音频文件未找到，已降级为纯文本作答模式。
          </div>
        )}
      </div>

      {/* 题目卡片 */}
      <div className="mt-5 rounded-card border border-line bg-surface p-6 shadow-card">
        <div className="flex items-center justify-between gap-3 border-b border-line pb-3">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[14px] font-bold text-ink">Q{currentItem.qNo}</span>
            <Badge tone={SECTION_BADGES[currentItem.section].tone}>
              {SECTION_BADGES[currentItem.section].label}
            </Badge>
            {currentItem.tags.map((t) => (
              <span
                key={t}
                className="rounded-full bg-surface-sunken px-2 py-0.5 text-[11px] text-ink-3"
              >
                {t}
              </span>
            ))}
          </div>
          <span className="text-[11px] text-ink-4 shrink-0">{currentItem.paperTitle}</span>
        </div>

        {/* 题干 */}
        <div className="mt-4">
          {currentItem.stem ? (
            <p className="text-[14px] leading-relaxed text-ink selectable">{currentItem.stem}</p>
          ) : (
            <p className="rounded-ctl bg-surface-sunken px-3 py-2 text-[12px] text-ink-3">
              本题题干在音频中朗读
            </p>
          )}
        </div>

        {/* 选项列表 */}
        <div className="mt-5 space-y-2.5">
          {currentItem.options.map((option) => {
            const isSelected = selected === option.label
            return (
              <button
                key={option.label}
                type="button"
                onClick={() => selectAnswer(option.label as OptionLabel)}
                className={cn(
                  'flex w-full items-start gap-3 rounded-ctl border p-3.5 text-left transition-all',
                  isSelected
                    ? 'border-brand-500 bg-brand-50 shadow-sm ring-1 ring-brand-300'
                    : 'border-line bg-surface hover:border-brand-200 hover:bg-surface-sunken/40'
                )}
              >
                <span
                  className={cn(
                    'flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[12px] font-semibold',
                    isSelected
                      ? 'bg-brand-600 text-white shadow-xs'
                      : 'border border-line bg-surface-sunken text-ink-2'
                  )}
                >
                  {option.label}
                </span>
                <span
                  className={cn(
                    'text-[13px] leading-normal pt-0.5',
                    isSelected ? 'text-ink font-medium' : 'text-ink-2'
                  )}
                >
                  {option.content}
                </span>
              </button>
            )
          })}
        </div>

        {submitError && (
          <div className="mt-4 rounded-ctl bg-bad-soft px-3 py-2 text-[12px] text-bad">
            {submitError}
          </div>
        )}

        {/* 翻题与交卷操作 */}
        <div className="mt-6 flex items-center justify-between border-t border-line/60 pt-4">
          <Button
            variant="ghost"
            onClick={() => setCurrentIndex((prev) => Math.max(0, prev - 1))}
            disabled={currentIndex === 0 || submitting}
          >
            上一题
          </Button>

          {isLast ? (
            <Button variant="primary" onClick={handleSubmit} disabled={submitting}>
              {submitting ? '正在交卷…' : '交卷结算'}
            </Button>
          ) : (
            <Button
              variant="primary"
              onClick={() => setCurrentIndex((prev) => Math.min(items.length - 1, prev + 1))}
            >
              下一题
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}
