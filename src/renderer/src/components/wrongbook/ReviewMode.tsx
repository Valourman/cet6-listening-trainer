import { useCallback, useEffect, useState } from 'react'
import type { WrongBookItem } from '@shared/types/domain'
import { cn } from '../../lib/cn'
import { hasOpenModal, hasOpenPopover, isImeComposing, isTextInputTarget } from '../../lib/shortcuts'
import {
  AlertCircleIcon,
  ArrowRightIcon,
  Badge,
  Button,
  CheckCircleIcon,
  ChevronLeftIcon,
  EmptyState,
  Kbd,
  ProgressRing,
  Surface
} from '../ui'
import { ContentContainer } from '../layout'
import AiExplanation from '../ai/AiExplanation'
import LookupableText, { isRecentWordLookupInteraction } from '../vocab/LookupableText'
import { deriveWrongItemMeta } from './derive'
import type { WrongBookPatch } from './m4-api'

/** 解析字段当前 domain 未定义，预留可选：后端未来带上即可直接显示。 */
type ReviewQuestion = WrongBookItem & { explanation?: string | null }

/**
 * 快速复习：页内卡片模式，逐题作答即时判定。
 * 刻意绕开已验收的作答事务——不建 attempt、不调 attempt:submit、不改 wrong_count，
 * 只把 mastered 按结果落库（答对 2 / 答错 0）。
 */
export function ReviewMode({
  questions,
  onExit,
  onUpdate,
  onOpenSettings
}: {
  questions: ReviewQuestion[]
  onExit: () => void
  onUpdate: (questionId: number, patch: WrongBookPatch) => void
  onOpenSettings?: () => void
}): React.JSX.Element {
  const [index, setIndex] = useState(0)
  const [selected, setSelected] = useState<string | null>(null)
  const [results, setResults] = useState<boolean[]>([])
  const [finished, setFinished] = useState(false)

  const total = questions.length
  const current = questions[index]
  const revealed = selected !== null

  const choose = useCallback(
    (label: string): void => {
      if (!current || revealed) return
      const correct = label === current.answerLabel
      setSelected(label)
      setResults((prev) => [...prev, correct])
      onUpdate(current.questionId, { mastered: correct ? 2 : 0 })
    },
    [current, revealed, onUpdate]
  )

  const next = useCallback((): void => {
    if (index + 1 >= total) {
      setFinished(true)
    } else {
      setIndex((i) => i + 1)
      setSelected(null)
    }
  }, [index, total])

  // 键盘快捷键：A–D 选择，揭示后 Enter / ArrowRight / K 下一题，Esc 退出（带弹窗/Popover/输入框守卫）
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

      if (!revealed && current) {
        const upper = event.key.toUpperCase()
        if (current.options.some((o) => o.label === upper)) {
          event.preventDefault()
          choose(upper)
        }
        return
      }

      if (revealed && (event.key === 'Enter' || event.key === 'ArrowRight' || event.key === 'k' || event.key === 'K')) {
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
          title="当前筛选下没有可复习的错题"
          hint="请返回错题本调整筛选条件，或先完成真题练习。"
          action={
            <Button variant="primary" onClick={onExit}>
              返回错题列表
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
              label="快速复习正确率"
              valueText={`${accuracyPct}%`}
            />
            <Badge tone="brand" className="mt-4">
              快速复习完成
            </Badge>
            <p className="tnum mt-3 font-display text-display leading-tight text-ink">
              答对 {right} 题 <span className="text-ink-3">/</span> 答错 {wrong} 题
            </p>
            <p className="mt-1.5 text-fine text-ink-3">
              错题掌握度已按本次作答结果同步更新（答对已标为「已掌握」，答错标为「未掌握」）
            </p>
            <Button variant="primary" className="mt-6" onClick={onExit}>
              返回错题列表
            </Button>
          </div>
        </Surface>
      </ContentContainer>
    )
  }

  const isCorrect = selected === current.answerLabel
  const meta = deriveWrongItemMeta(current)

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
            退出复习
          </Button>
          <div className="h-4 w-px bg-line" aria-hidden="true" />
          <h1 tabIndex={-1} className="text-title font-semibold text-ink focus:outline-none">
            快速复习
          </h1>
          <span className="tnum font-mono text-fine text-ink-3">
            {index + 1} / {total}
          </span>
        </div>

        <div className="hidden items-center gap-3 text-caption text-ink-3 sm:flex">
          <span className="flex items-center gap-1">
            <Kbd>A</Kbd>–<Kbd>D</Kbd> 作答
          </span>
          <span className="flex items-center gap-1">
            <Kbd>Enter</Kbd> / <Kbd>→</Kbd> 下一题
          </span>
          <span className="flex items-center gap-1">
            <Kbd>Esc</Kbd> 退出
          </span>
        </div>
      </div>

      {/* 顶部进度条（使用语义 bg-accent） */}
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
              {meta.level} · Section {current.section} · {meta.typeLabel}
            </Badge>
          </div>
          <span className="tnum font-mono text-caption text-ink-3">
            历史错 {current.wrongCount} 次
          </span>
        </div>

        <div className="px-5 py-5">
          {current.stem ? (
            <p className="max-w-[68ch] text-reading leading-[1.68] text-ink">
              <LookupableText text={current.stem} questionId={current.questionId} clickLookup />
            </p>
          ) : (
            <p className="rounded-ctl border border-line bg-surface-sunken px-3 py-2 text-fine text-ink-3">
              本题题干在音频中朗读，请根据选项回顾记忆（点击英文可查词）
            </p>
          )}

          <ul role="radiogroup" aria-label={`第 ${current.qNo} 题选项`} className="mt-4 space-y-2">
            {current.options.map((o) => {
              const isChosen = selected === o.label
              const isAnswer = o.label === current.answerLabel
              const handleRowClick = (): void => {
                if (revealed) return
                const selText = window.getSelection()?.toString().trim()
                if ((selText && selText.length > 0) || isRecentWordLookupInteraction()) {
                  return
                }
                choose(o.label)
              }
              return (
                <li key={o.label}>
                  <div
                    role="radio"
                    tabIndex={revealed ? -1 : 0}
                    aria-checked={isChosen}
                    aria-disabled={revealed}
                    onClick={handleRowClick}
                    onKeyDown={(e) => {
                      if (!revealed && (e.key === 'Enter' || e.key === ' ')) {
                        e.preventDefault()
                        choose(o.label)
                      }
                    }}
                    className={cn(
                      'flex min-h-11 w-full items-start gap-3 rounded-ctl border p-3 text-left transition-[transform,color,background-color,border-color] duration-[var(--dur-fast)]',
                      !revealed &&
                        'cursor-pointer border-line bg-surface-sunken text-ink-2 hover:border-line-strong hover:text-ink motion-safe:active:scale-[0.995]',
                      revealed && isAnswer && 'border-ok bg-ok-soft text-ok',
                      revealed && isChosen && !isAnswer && 'border-bad bg-bad-soft text-bad',
                      revealed &&
                        !isAnswer &&
                        !isChosen &&
                        'border-line bg-surface text-ink-3 opacity-60'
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
                      {o.label}
                    </span>
                    <LookupableText
                      text={o.content}
                      questionId={current.questionId}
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
        </div>

        {revealed && (
          <div className="rise-subtle border-t border-line bg-surface-sunken/50 px-5 py-4 space-y-4">
            {/* 双栏对比：你的作答 vs 正确答案（颜色 + 图标 + 文字） */}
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
                    {selected} · {isCorrect ? '回答正确（已标为已掌握）' : '回答错误（已重置为未掌握）'}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2.5 sm:border-l sm:border-line sm:pl-4">
                <CheckCircleIcon size="md" className="shrink-0 text-ok" />
                <div>
                  <div className="text-caption text-ink-3">正确答案</div>
                  <div className="font-mono text-body font-semibold text-ok">
                    {current.answerLabel}
                  </div>
                </div>
              </div>
            </div>

            {current.explanation && (
              <p className="selectable max-w-[68ch] whitespace-pre-wrap text-body leading-[1.68] text-ink-2">
                {current.explanation}
              </p>
            )}

            <AiExplanation questionId={current.questionId} onOpenSettings={onOpenSettings} />

            <div className="flex justify-end pt-1">
              <Button
                variant="primary"
                rightIcon={<ArrowRightIcon size="xs" />}
                onClick={next}
              >
                {index + 1 >= total ? '完成复习' : '下一题'}
              </Button>
            </div>
          </div>
        )}
        </div>
      </Surface>
    </ContentContainer>
  )
}
