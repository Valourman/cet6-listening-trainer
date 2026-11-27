import { useEffect } from 'react'
import type { OptionLabel, QuestionDetail } from '@shared/types/domain'
import type { AnswerRecord } from '../../stores/attempt.store'
import { useSettingsStore } from '../../stores/settings.store'
import { Badge, Button, FlagIcon, IconButton, Kbd, Surface } from '../ui'
import { cn } from '../../lib/cn'
import { hasOpenModal, isImeComposing, isTextInputTarget } from '../../lib/shortcuts'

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
  { label: string; code: string; tone: 'sectionA' | 'sectionB' | 'sectionC' }
> = {
  news: { label: '新闻报道', code: '01 · NEWS', tone: 'sectionA' },
  long_conversation: { label: '长对话', code: '01 · SECTION A', tone: 'sectionA' },
  passage: { label: '听力篇章', code: '02 · SECTION B', tone: 'sectionB' },
  lecture: { label: '讲座讲话', code: '03 · SECTION C', tone: 'sectionC' }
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
      if (isImeComposing(event) || hasOpenModal()) return
      if (isTextInputTarget(event.target)) return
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

  const typeInfo = TYPE_CONFIG[question.type]

  return (
    <Surface elevation="raised" padding="none">
      <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-3.5">
        <div className="min-w-0">
          <div className="flex items-baseline gap-2">
            <span className="font-display text-display leading-none text-ink tnum">
              {String(question.qNo).padStart(2, '0')}
            </span>
            <span className="font-mono text-caption text-ink-3 tnum">
              / {total} · {typeInfo.code}
            </span>
          </div>
          <div className="mt-1.5">
            <Badge tone={typeInfo.tone}>{typeInfo.label}</Badge>
          </div>
        </div>

        <IconButton
          label={flagged ? '取消标记本题' : '标记本题，稍后回看'}
          active={flagged}
          variant="outline"
          size="sm"
          onClick={onToggleFlag}
          className={cn('shrink-0', flagged && 'border-warn/40 bg-warn-soft text-warn')}
        >
          <FlagIcon filled={flagged} size="sm" />
        </IconButton>
      </div>

      <div className="px-5 py-4">
        {isStemHidden ? (
          <p className="rounded-ctl border border-line bg-surface-sunken px-3 py-2 text-fine text-ink-3">
            {forceHideStem
              ? '全真模考模式：题干在音频中朗读（已锁定隐藏）'
              : '考场真题模拟：题干在音频中朗读（已开启隐藏）'}
          </p>
        ) : question.stem ? (
          <p
            lang="en"
            className="selectable max-w-[68ch] text-reading leading-[1.68] text-ink"
          >
            {question.stem}
          </p>
        ) : (
          <p className="rounded-ctl border border-line bg-surface-sunken px-3 py-2 text-fine text-ink-3">
            题干将在音频中朗读，试卷只展示选项（点击选项或按键盘 A–D 作答）
          </p>
        )}

        <ul className="mt-3.5 space-y-2">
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
                    'flex min-h-11 w-full items-start gap-3 rounded-ctl border p-3 text-left transition-[transform,color,background-color,border-color] duration-[var(--dur-fast)] motion-safe:active:scale-[0.995]',
                    isSelected
                      ? 'border-accent bg-accent-soft text-ink'
                      : 'border-line bg-surface-sunken text-ink-2 hover:border-line-strong hover:text-ink'
                  )}
                >
                  <span
                    className={cn(
                      'mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-sm border font-mono text-caption font-semibold transition-colors',
                      isSelected
                        ? 'border-accent bg-accent text-accent-ink'
                        : 'border-line-strong bg-surface text-ink-2'
                    )}
                  >
                    {option.label}
                  </span>
                  <span
                    lang="en"
                    className={cn(
                      'selectable max-w-[68ch] text-reading leading-[1.68]',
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
          <span>上一题</span>
          <Kbd>← / J</Kbd>
        </Button>
        <Button variant="subtle" size="sm" onClick={onNext} disabled={index >= total - 1}>
          <span>下一题</span>
          <Kbd>→ / K</Kbd>
        </Button>
      </div>
    </Surface>
  )
}
