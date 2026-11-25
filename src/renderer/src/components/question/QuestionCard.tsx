import { useEffect } from 'react'
import type { OptionLabel, QuestionDetail } from '@shared/types/domain'
import type { AnswerRecord } from '../../stores/attempt.store'
import { useSettingsStore } from '../../stores/settings.store'
import { Badge, Button, Card, IconButton } from '../ui'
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
  /** 是否强制隐藏题干（模考模式） */
  forceHideStem?: boolean
}

const OPTION_LABELS: readonly OptionLabel[] = ['A', 'B', 'C', 'D'] as const

const TYPE_CONFIG: Record<
  QuestionDetail['type'],
  { label: string; tone: 'sectionA' | 'sectionB' | 'sectionC' }
> = {
  news: { label: '新闻报道', tone: 'sectionA' },
  long_conversation: { label: '长对话', tone: 'sectionA' },
  passage: { label: '听力篇章', tone: 'sectionB' },
  lecture: { label: '讲座讲话', tone: 'sectionC' }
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
  onNext,
  forceHideStem = false
}: QuestionCardProps): React.JSX.Element {
  const selected = record?.selectedLabel ?? null
  const flagged = record?.flagged ?? false

  const hideStemSetting = useSettingsStore((state) => state.hideStem)
  const isStemHidden = forceHideStem || hideStemSetting

  useEffect(() => {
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
            <span className="text-[24px] leading-none font-bold tnum text-ink">{question.qNo}</span>
            <span className="tnum text-[12px] text-ink-3">/ {total}</span>
          </div>
          <div className="mt-1.5">
            <Badge tone={TYPE_CONFIG[question.type].tone}>{TYPE_CONFIG[question.type].label}</Badge>
          </div>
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
        {isStemHidden ? (
          <p className="rounded-ctl border border-line bg-surface-sunken/60 px-3 py-2 text-[12px] text-ink-3">
            {forceHideStem
              ? '全真模考模式：题干在音频中朗读（已锁定隐藏）'
              : '考场真题模拟：题干在音频中朗读（已开启隐藏）'}
          </p>
        ) : question.stem ? (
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
                    'flex w-full items-start gap-3 rounded-ctl border p-3 text-left transition-all duration-150',
                    isSelected
                      ? 'border-brand-500 bg-brand-50/80 shadow-sm ring-1 ring-brand-300/80'
                      : 'border-line bg-surface hover:border-brand-200 hover:bg-surface-sunken/60 hover:shadow-sm'
                  )}
                >
                  <span
                    className={cn(
                      'mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[12px] font-semibold transition-colors',
                      isSelected
                        ? 'bg-brand-600 text-white shadow-sm'
                        : 'border border-line bg-surface-sunken text-ink-2'
                    )}
                  >
                    {option.label}
                  </span>
                  <span
                    className={cn(
                      'selectable text-[13.5px] leading-[1.65]',
                      isSelected ? 'font-medium text-ink' : 'text-ink-2'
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
