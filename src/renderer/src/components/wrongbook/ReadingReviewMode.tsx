import { useCallback, useEffect, useMemo, useState } from 'react'
import type { ReadingSectionCode } from '@shared/types/domain'
import type { ReadingWrongBookItem, ReadingWrongBookUpdate } from '@shared/types/wrongbook'
import { cn } from '../../lib/cn'
import { hasOpenModal, hasOpenPopover, isImeComposing, isTextInputTarget } from '../../lib/shortcuts'
import { ContentContainer } from '../layout'
import {
  AlertCircleIcon,
  ArrowRightIcon,
  Badge,
  BookOpenIcon,
  Button,
  CheckCircleIcon,
  ChevronLeftIcon,
  EmptyState,
  Kbd,
  MarkdownView,
  ProgressRing,
  SparklesIcon,
  Surface
} from '../ui'
import LookupableText, { isRecentWordLookupInteraction } from '../vocab/LookupableText'

const SECTION_LABELS: Record<ReadingSectionCode, string> = {
  A: 'Section A · 选词填空',
  B: 'Section B · 长篇匹配',
  C1: 'Section C1 · 仔细阅读',
  C2: 'Section C2 · 仔细阅读'
}

export function ReadingReviewMode({
  questions,
  onExit,
  onUpdate,
  onRequestAi
}: {
  questions: ReadingWrongBookItem[]
  onExit: () => void
  onUpdate: (questionId: number, patch: ReadingWrongBookUpdate) => void
  onRequestAi?: (item: ReadingWrongBookItem) => void
}): React.JSX.Element {
  const [index, setIndex] = useState(0)
  const [selected, setSelected] = useState<string | null>(null)
  const [results, setResults] = useState<boolean[]>([])
  const [finished, setFinished] = useState(false)
  const [showPassage, setShowPassage] = useState(false)

  const total = questions.length
  const current = questions[index]
  const revealed = selected !== null

  const wordByLabel = useMemo(() => {
    const m = new Map<string, string>()
    if (!current) return m
    for (const wb of current.wordBank) {
      m.set(wb.label.toUpperCase(), wb.word)
    }
    return m
  }, [current])

  const formatLabel = (lbl: string | null): string => {
    if (!lbl) return '—'
    const up = lbl.toUpperCase()
    const w = wordByLabel.get(up)
    return w ? `${up}) ${w}` : up
  }

  const choose = useCallback(
    (label: string): void => {
      if (!current || revealed) return
      const upper = label.trim().toUpperCase()
      const correct = upper === current.answerLabel
      setSelected(upper)
      setResults((prev) => [...prev, correct])
      onUpdate(current.questionId, {
        mastered: correct ? 2 : 0,
        incrementReview: true
      })
    },
    [current, revealed, onUpdate]
  )

  const next = useCallback((): void => {
    if (index + 1 >= total) {
      setFinished(true)
    } else {
      setIndex((i) => i + 1)
      setSelected(null)
      setShowPassage(false)
    }
  }, [index, total])

  useEffect(() => {
    if (total === 0 || finished) return

    const onKeyDown = (event: KeyboardEvent): void => {
      if (isImeComposing(event) || hasOpenModal() || hasOpenPopover()) return
      if (isTextInputTarget(event.target)) return
      if (event.metaKey || event.ctrlKey || event.altKey) return

      if (event.key === 'Escape') {
        event.preventDefault()
        onExit()
        return
      }

      if (!revealed && current && current.passageType === 'careful') {
        const upper = event.key.toUpperCase()
        if (current.options.some((o) => o.label.toUpperCase() === upper)) {
          event.preventDefault()
          choose(upper)
        }
        return
      }

      if (
        revealed &&
        (event.key === 'Enter' ||
          event.key === 'ArrowRight' ||
          event.key === 'k' ||
          event.key === 'K')
      ) {
        event.preventDefault()
        next()
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [total, finished, revealed, current, choose, next, onExit])

  if (total === 0) {
    return (
      <ContentContainer width="narrow">
        <EmptyState
          title="当前筛选下没有可重做的阅读错题"
          hint="请返回错题本调整筛选条件，或先完成阅读理解练习。"
          action={
            <Button variant="primary" onClick={onExit}>
              返回阅读错题列表
            </Button>
          }
        />
      </ContentContainer>
    )
  }

  const right = results.filter(Boolean).length
  const wrong = results.length - right
  const accuracyPct = results.length === 0 ? 0 : Math.round((right / results.length) * 100)

  if (finished) {
    return (
      <ContentContainer width="narrow">
        <Surface elevation="raised" padding="lg" className="text-center">
          <div className="flex flex-col items-center">
            <ProgressRing
              value={right}
              max={total}
              size="lg"
              tone={accuracyPct >= 70 ? 'ok' : accuracyPct >= 40 ? 'warn' : 'bad'}
              label="阅读重做正确率"
              valueText={`${accuracyPct}%`}
            />
            <Badge tone="brand" className="mt-4">
              阅读错题重做完成
            </Badge>
            <p className="tnum mt-3 font-display text-display leading-tight text-ink">
              答对 {right} 题 <span className="text-ink-3">/</span> 答错 {wrong} 题
            </p>
            <p className="mt-1.5 text-fine text-ink-3">
              已自动同步掌握度与重练次数（答对标为「已掌握」，答错重置「未掌握」）
            </p>
            <Button variant="primary" className="mt-6" onClick={onExit}>
              返回阅读错题列表
            </Button>
          </div>
        </Surface>
      </ContentContainer>
    )
  }

  const isCorrect = selected === current.answerLabel
  const paragraphLabels = current.paragraphs
    .map((p) => p.label?.trim().toUpperCase())
    .filter((l): l is string => Boolean(l))

  return (
    <ContentContainer width="narrow">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button
            size="sm"
            variant="ghost"
            leftIcon={<ChevronLeftIcon size="sm" />}
            onClick={onExit}
          >
            退出重做
          </Button>
          <div className="h-4 w-px bg-line" aria-hidden="true" />
          <h1 tabIndex={-1} className="text-title font-semibold text-ink focus:outline-none">
            阅读错题重做
          </h1>
          <span className="tnum font-mono text-fine text-ink-3">
            {index + 1} / {total}
          </span>
        </div>

        <div className="hidden items-center gap-3 text-caption text-ink-3 sm:flex">
          {current.passageType === 'careful' && (
            <span className="flex items-center gap-1">
              <Kbd>A</Kbd>–<Kbd>D</Kbd> 作答
            </span>
          )}
          <span className="flex items-center gap-1">
            <Kbd>Enter</Kbd> / <Kbd>→</Kbd> 下一题
          </span>
          <span className="flex items-center gap-1">
            <Kbd>Esc</Kbd> 退出
          </span>
        </div>
      </div>

      <div className="mb-4 h-1.5 overflow-hidden rounded-pill bg-surface-sunken">
        <div
          className="h-full rounded-pill bg-accent transition-[width] duration-200"
          style={{ width: `${((index + 1) / total) * 100}%` }}
        />
      </div>

      <Surface elevation="raised" padding="none">
        <div key={current.questionId} className="card-slide-in">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="tnum font-mono text-body font-semibold text-ink">
                #{String(current.qNo).padStart(2, '0')}
              </span>
              <span className="text-fine text-ink-2">{current.paperTitle}</span>
              <Badge tone="neutral">
                {current.level === 'CET4' ? 'CET-4' : 'CET-6'} · {SECTION_LABELS[current.sectionCode]}
              </Badge>
            </div>
            <div className="flex items-center gap-2">
              {current.paragraphs.length > 0 && (
                <Button
                  size="xs"
                  variant="outline"
                  leftIcon={<BookOpenIcon size="xs" />}
                  onClick={() => setShowPassage((v) => !v)}
                >
                  {showPassage ? '收起原文' : '展开原文'}
                </Button>
              )}
              <span className="tnum font-mono text-caption text-ink-3">
                历史错 {current.wrongCount} 次
              </span>
            </div>
          </div>

          {showPassage && current.paragraphs.length > 0 && (
            <div className="max-h-64 space-y-2.5 overflow-y-auto border-b border-line bg-surface-sunken/50 px-5 py-3.5">
              {current.paragraphs.map((p, idx) => (
                <p
                  key={`${p.label ?? idx}`}
                  lang="en"
                  className="font-serif text-fine leading-[1.72] text-ink-2"
                >
                  {p.label && (
                    <span className="mr-1.5 font-mono text-caption font-semibold text-accent">
                      [{p.label}]
                    </span>
                  )}
                  <LookupableText text={p.textEn} clickLookup />
                </p>
              ))}
            </div>
          )}

          <div className="px-5 py-5">
            <p className="max-w-[70ch] text-reading leading-[1.7] text-ink">
              <LookupableText text={current.stem || `第 ${current.qNo} 题`} clickLookup />
            </p>

            {/* 仔细阅读四选一 */}
            {current.passageType === 'careful' && (
              <ul role="radiogroup" aria-label={`第 ${current.qNo} 题选项`} className="mt-4 space-y-2">
                {current.options.map((o) => {
                  const lbl = o.label.toUpperCase()
                  const isChosen = selected === lbl
                  const isAnswer = lbl === current.answerLabel
                  const handleRowClick = (): void => {
                    if (revealed) return
                    const selText = window.getSelection()?.toString().trim()
                    if ((selText && selText.length > 0) || isRecentWordLookupInteraction()) {
                      return
                    }
                    choose(lbl)
                  }
                  return (
                    <li key={lbl}>
                      <div
                        role="radio"
                        tabIndex={revealed ? -1 : 0}
                        aria-checked={isChosen}
                        aria-disabled={revealed}
                        onClick={handleRowClick}
                        onKeyDown={(e) => {
                          if (!revealed && (e.key === 'Enter' || e.key === ' ')) {
                            e.preventDefault()
                            choose(lbl)
                          }
                        }}
                        className={cn(
                          'flex min-h-11 w-full items-start gap-3 rounded-ctl border p-3 text-left transition-colors',
                          !revealed &&
                            'cursor-pointer border-line bg-surface-sunken text-ink-2 hover:border-line-strong hover:text-ink',
                          revealed && isAnswer && 'border-ok bg-ok-soft text-ok',
                          revealed && isChosen && !isAnswer && 'border-bad bg-bad-soft text-bad',
                          revealed && !isAnswer && !isChosen && 'border-line bg-surface text-ink-3 opacity-60'
                        )}
                      >
                        <span
                          className={cn(
                            'mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-sm border font-mono text-caption font-semibold',
                            !revealed && 'border-line-strong bg-surface text-ink-2',
                            revealed && isAnswer && 'border-ok bg-ok text-ok-ink',
                            revealed && isChosen && !isAnswer && 'border-bad bg-bad text-bad-ink',
                            revealed && !isAnswer && !isChosen && 'border-line bg-surface-sunken text-ink-3'
                          )}
                        >
                          {lbl}
                        </span>
                        <LookupableText
                          text={o.content}
                          clickLookup
                          className={cn(
                            'max-w-[68ch] flex-1 text-reading leading-[1.68]',
                            revealed && isAnswer ? 'font-medium text-ok' : 'text-ink-2'
                          )}
                        />
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}

            {/* 选词填空 15 词库 */}
            {current.passageType === 'banked_cloze' && (
              <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
                {current.wordBank.map((wb) => {
                  const lbl = wb.label.toUpperCase()
                  const isChosen = selected === lbl
                  const isAnswer = lbl === current.answerLabel
                  return (
                    <button
                      key={lbl}
                      type="button"
                      disabled={revealed}
                      onClick={() => choose(lbl)}
                      className={cn(
                        'flex items-center gap-2 rounded-ctl border px-3 py-2 text-left text-fine transition-colors',
                        !revealed &&
                          'cursor-pointer border-line bg-surface-sunken text-ink-2 hover:border-accent hover:text-ink',
                        revealed && isAnswer && 'border-ok bg-ok-soft font-semibold text-ok',
                        revealed && isChosen && !isAnswer && 'border-bad bg-bad-soft text-bad',
                        revealed && !isAnswer && !isChosen && 'border-line bg-surface text-ink-3 opacity-60'
                      )}
                    >
                      <span className="font-mono font-semibold">{lbl})</span>
                      <span className="truncate font-serif">{wb.word}</span>
                    </button>
                  )
                })}
              </div>
            )}

            {/* 长篇匹配段落字母选择 */}
            {current.passageType === 'matching' && (
              <div className="mt-4 flex flex-wrap gap-2">
                {(paragraphLabels.length > 0
                  ? paragraphLabels
                  : ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J']
                ).map((lbl) => {
                  const isChosen = selected === lbl
                  const isAnswer = lbl === current.answerLabel
                  return (
                    <button
                      key={lbl}
                      type="button"
                      disabled={revealed}
                      onClick={() => choose(lbl)}
                      className={cn(
                        'flex h-10 min-w-10 items-center justify-center rounded-ctl border px-3 font-mono text-body font-semibold transition-colors',
                        !revealed &&
                          'cursor-pointer border-line bg-surface-sunken text-ink-2 hover:border-accent hover:text-accent',
                        revealed && isAnswer && 'border-ok bg-ok text-ok-ink',
                        revealed && isChosen && !isAnswer && 'border-bad bg-bad text-bad-ink',
                        revealed && !isAnswer && !isChosen && 'border-line bg-surface text-ink-3 opacity-55'
                      )}
                    >
                      {lbl}
                    </button>
                  )
                })}
              </div>
            )}
          </div>

          {revealed && (
            <div className="rise-subtle space-y-4 border-t border-line bg-surface-sunken/50 px-5 py-4">
              <div className="grid grid-cols-1 gap-3 border-b border-line pb-4 sm:grid-cols-2">
                <div className="flex items-center gap-2.5">
                  {isCorrect ? (
                    <CheckCircleIcon size="md" className="shrink-0 text-ok" />
                  ) : (
                    <AlertCircleIcon size="md" className="shrink-0 text-bad" />
                  )}
                  <div>
                    <div className="text-caption text-ink-3">你的作答</div>
                    <div
                      className={cn(
                        'font-mono text-body font-semibold',
                        isCorrect ? 'text-ok' : 'text-bad'
                      )}
                    >
                      {formatLabel(selected)} · {isCorrect ? '正确（已掌握）' : '错误（待复习）'}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2.5 sm:border-l sm:border-line sm:pl-4">
                  <CheckCircleIcon size="md" className="shrink-0 text-ok" />
                  <div>
                    <div className="text-caption text-ink-3">正确答案</div>
                    <div className="font-mono text-body font-semibold text-ok">
                      {formatLabel(current.answerLabel)}
                    </div>
                  </div>
                </div>
              </div>

              {current.locateParagraphText && (
                <div className="rounded-ctl border border-accent/25 bg-surface px-3.5 py-2.5">
                  <div className="mb-1 text-micro font-semibold text-accent uppercase">
                    原文定位 · Paragraph {current.locatePara}
                  </div>
                  <p lang="en" className="font-serif text-fine leading-[1.7] text-ink">
                    {current.locateParagraphText}
                  </p>
                </div>
              )}

              {current.explanation && (
                <div className="rounded-ctl border border-line bg-surface px-3.5 py-3">
                  <MarkdownView text={current.explanation} />
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                {onRequestAi ? (
                  <Button
                    size="sm"
                    variant="subtle"
                    leftIcon={<SparklesIcon size="xs" />}
                    onClick={() => onRequestAi(current)}
                  >
                    AI 深度精讲
                  </Button>
                ) : (
                  <span />
                )}
                <Button variant="primary" rightIcon={<ArrowRightIcon size="xs" />} onClick={next}>
                  {index + 1 >= total ? '完成重做' : '下一题'}
                </Button>
              </div>
            </div>
          )}
        </div>
      </Surface>
    </ContentContainer>
  )
}
