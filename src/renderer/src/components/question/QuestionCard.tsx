import { useEffect } from 'react'
import type { OptionLabel, QuestionDetail, QuestionOptionFocus } from '@shared/types/domain'
import type { AnswerRecord } from '../../stores/attempt.store'
import { useSettingsStore } from '../../stores/settings.store'
import { Badge, BookOpenIcon, Button, FlagIcon, IconButton, Kbd, SparklesIcon, Surface } from '../ui'
import { cn } from '../../lib/cn'
import { hasOpenModal, isImeComposing, isTextInputTarget } from '../../lib/shortcuts'
import LookupableText, { isRecentWordLookupInteraction } from '../vocab/LookupableText'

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
  /** 是否允许选项辅助（非模考模式） */
  allowOptionAid?: boolean
  questionFocus?: QuestionOptionFocus
  onOpenVocabScan?: () => void
  onOpenAiPreview?: () => void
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
  forceHideStem = false,
  allowOptionAid = false,
  questionFocus,
  onOpenVocabScan,
  onOpenAiPreview
}: QuestionCardProps): React.JSX.Element {
  const selected = record?.selectedLabel ?? null
  const flagged = record?.flagged ?? false

  const hideStemSetting = useSettingsStore((state) => state.hideStem)
  const highlightOptionFocus = useSettingsStore((state) => state.highlightOptionFocus)
  const setHighlightOptionFocus = useSettingsStore((state) => state.setHighlightOptionFocus)
  const clickWordLookup = useSettingsStore((state) => state.clickWordLookup)
  const setClickWordLookup = useSettingsStore((state) => state.setClickWordLookup)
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
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-line px-5 py-3.5">
        <div className="min-w-0">
          <div className="flex items-baseline gap-2">
            <span className="font-display text-display leading-none text-ink tnum">
              {String(question.qNo).padStart(2, '0')}
            </span>
            <span className="font-mono text-caption text-ink-3 tnum">
              / {total} · {typeInfo.code}
            </span>
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <Badge tone={typeInfo.tone}>{typeInfo.label}</Badge>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {allowOptionAid && (
            <>
              <Button
                size="xs"
                variant={highlightOptionFocus ? 'primary' : 'subtle'}
                aria-pressed={highlightOptionFocus}
                onClick={() => setHighlightOptionFocus(!highlightOptionFocus)}
                title="淡化同题共有骨架，突出差异焦点词"
              >
                差异词
              </Button>
              <Button
                size="xs"
                variant={clickWordLookup ? 'primary' : 'subtle'}
                aria-pressed={clickWordLookup}
                onClick={() => setClickWordLookup(!clickWordLookup)}
                title="点击或划选选项单词即可查词"
              >
                点词查
              </Button>
              {onOpenVocabScan && (
                <IconButton
                  label="听前生词扫盲卡"
                  variant="outline"
                  size="sm"
                  onClick={onOpenVocabScan}
                >
                  <BookOpenIcon size="sm" />
                </IconButton>
              )}
              {onOpenAiPreview && (
                <IconButton
                  label="本节 AI 选项速通"
                  variant="outline"
                  size="sm"
                  onClick={onOpenAiPreview}
                >
                  <SparklesIcon size="sm" />
                </IconButton>
              )}
            </>
          )}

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
      </div>

      <div className="px-5 py-4">
        {isStemHidden ? (
          <p className="rounded-ctl border border-line bg-surface-sunken px-3 py-2 text-fine text-ink-3">
            {forceHideStem
              ? '全真模考模式：题干在音频中朗读（已锁定隐藏）'
              : '考场真题模拟：题干在音频中朗读（已开启隐藏）'}
          </p>
        ) : question.stem ? (
          <p className="max-w-[68ch] text-reading leading-[1.68] text-ink">
            <LookupableText
              text={question.stem}
              questionId={question.id}
              disabled={!allowOptionAid}
              clickLookup={clickWordLookup}
            />
          </p>
        ) : (
          <p className="rounded-ctl border border-line bg-surface-sunken px-3 py-2 text-fine text-ink-3">
            题干将在音频中朗读，试卷只展示选项（点击选项或按键盘 A–D 作答）
          </p>
        )}

        <ul role="radiogroup" aria-label={`第 ${question.qNo} 题选项`} className="mt-3.5 space-y-2">
          {question.options.map((option) => {
            const isSelected = selected === option.label
            const label = OPTION_LABELS.find((item) => item === option.label)
            const handleChoose = (): void => {
              const selText = window.getSelection()?.toString().trim()
              if ((selText && selText.length > 0) || isRecentWordLookupInteraction()) {
                return
              }
              if (label) onSelect(label)
            }

            return (
              <li key={option.label}>
                <div
                  role="radio"
                  tabIndex={0}
                  aria-checked={isSelected}
                  onClick={handleChoose}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      e.stopPropagation()
                      if (label) onSelect(label)
                    }
                  }}
                  className={cn(
                    'flex min-h-11 w-full cursor-pointer items-start gap-3 rounded-ctl border p-3 text-left transition-[transform,color,background-color,border-color] duration-[var(--dur-fast)] motion-safe:active:scale-[0.995]',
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
                  <LookupableText
                    text={option.content}
                    questionId={question.id}
                    disabled={!allowOptionAid}
                    clickLookup={clickWordLookup}
                    highlightFocus={highlightOptionFocus}
                    focusWords={questionFocus?.focusByLabel[option.label]}
                    sharedWords={questionFocus?.sharedTokens}
                    className={cn(
                      'max-w-[68ch] flex-1 text-reading leading-[1.68]',
                      isSelected ? 'font-medium text-ink' : 'text-ink-2'
                    )}
                  />
                </div>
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
