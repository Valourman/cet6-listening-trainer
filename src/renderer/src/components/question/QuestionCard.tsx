import { useEffect } from 'react'
import type { OptionLabel, QuestionDetail } from '@shared/types/domain'
import type { AnswerRecord } from '../../stores/attempt.store'
import { Button, Card, IconButton } from '../ui'
import { cn } from '../../lib/cn'

interface QuestionCardProps {
  question: QuestionDetail
  index: number
  total: number
  record: AnswerRecord | undefined
  onSelect: (label: OptionLabel) => void
  onToggleFlag: () => void
  onPrev: () => void
  onNext: () => void
}

const OPTION_LABELS: readonly OptionLabel[] = ['A', 'B', 'C', 'D'] as const

const TYPE_LABELS: Record<QuestionDetail['type'], string> = {
  long_conversation: '长对话',
  passage: '听力篇章',
  lecture: '讲座讲话'
}

/**
 * 单题作答卡片。
 *
 * 键盘映射（本组件挂载期间独占，播放器的 ←/→ 跳句在答题模式下让位）：
 *   A/B/C/D → 选中该选项
 *   ← 或 J → 上一题，→ 或 K → 下一题
 */
export default function QuestionCard({
  question,
  index,
  total,
  record,
  onSelect,
  onToggleFlag,
  onPrev,
  onNext
}: QuestionCardProps): React.JSX.Element {
  const selected = record?.selectedLabel ?? null
  const flagged = record?.flagged ?? false

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      const target = event.target as HTMLElement | null
      if (target) {
        const tag = target.tagName
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable) {
          return
        }
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return

      const key = event.key
      if (key === 'ArrowLeft' || key === 'j' || key === 'J') {
        event.preventDefault()
        onPrev()
        return
      }
      if (key === 'ArrowRight' || key === 'k' || key === 'K') {
        event.preventDefault()
        onNext()
        return
      }

      const upper = key.toUpperCase()
      if (upper === 'A' || upper === 'B' || upper === 'C' || upper === 'D') {
        event.preventDefault()
        onSelect(upper as OptionLabel)
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onPrev, onNext, onSelect])

  return (
    <Card flush>
      <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-3">
        <div className="min-w-0">
          <div className="flex items-baseline gap-1.5">
            <span className="text-[24px] leading-none font-medium tnum text-ink">
              {question.qNo}
            </span>
            <span className="tnum text-[12px] text-ink-3">/ {total}</span>
          </div>
          <p className="mt-1.5 text-[11px] text-ink-3">{TYPE_LABELS[question.type]}</p>
        </div>

        <IconButton
          label={flagged ? '取消标记' : '标记本题，稍后回看'}
          onClick={onToggleFlag}
          className={cn('shrink-0', flagged && 'text-warn hover:text-warn')}
        >
          <svg
            viewBox="0 0 24 24"
            className="h-4 w-4"
            fill={flagged ? 'currentColor' : 'none'}
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M5 21V4.5" />
            <path d="M5 4.5h11l-1.6 3.5L16 11.5H5z" />
          </svg>
        </IconButton>
      </div>

      <div className="px-5 py-4">
        {question.stem ? (
          <p className="selectable text-[13px] leading-[1.7] text-ink">{question.stem}</p>
        ) : (
          <p className="rounded-ctl bg-surface-sunken px-3 py-2 text-[12px] text-ink-3">
            本题题干在音频中朗读
          </p>
        )}

        <ul className="mt-3 space-y-2">
          {question.options.map((option) => {
            const isSelected = selected === option.label
            const label = OPTION_LABELS.find((item) => item === option.label)
            return (
              <li key={option.label}>
                <button
                  type="button"
                  onClick={() => {
                    if (label) onSelect(label)
                  }}
                  aria-pressed={isSelected}
                  className={cn(
                    'flex w-full items-start gap-2.5 rounded-ctl border px-3 py-2.5 text-left transition-colors',
                    isSelected
                      ? 'border-brand-500 bg-brand-50'
                      : 'border-line hover:border-line-strong hover:bg-surface-sunken'
                  )}
                >
                  <span
                    className={cn(
                      'mt-px flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-medium',
                      isSelected ? 'bg-brand-500 text-white' : 'bg-surface-sunken text-ink-3'
                    )}
                  >
                    {option.label}
                  </span>
                  <span
                    className={cn(
                      'selectable text-[13px] leading-[1.7]',
                      isSelected ? 'text-ink' : 'text-ink-2'
                    )}
                  >
                    {option.content}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      </div>

      <div className="flex items-center justify-between gap-2 border-t border-line px-5 py-3">
        <Button variant="subtle" size="sm" onClick={onPrev} disabled={index === 0}>
          上一题
        </Button>
        <Button variant="subtle" size="sm" onClick={onNext} disabled={index >= total - 1}>
          下一题
        </Button>
      </div>
    </Card>
  )
}
