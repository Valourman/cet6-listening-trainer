import { useEffect } from 'react'
import type { OptionLabel, QuestionDetail } from '@shared/types/domain'
import type { AnswerRecord } from '../../stores/attempt.store'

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
    <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-4 py-3">
        <div className="min-w-0">
          <div className="flex items-baseline gap-2">
            <span className="font-mono text-lg font-semibold text-slate-800">
              {question.qNo}
            </span>
            <span className="text-[11px] text-slate-400">
              第 {index + 1} / {total} 题
            </span>
          </div>
          <p className="mt-0.5 text-[11px] text-slate-400">
            {question.type === 'long_conversation'
              ? '长对话'
              : question.type === 'passage'
                ? '听力篇章'
                : '讲座讲话'}
          </p>
        </div>

        <button
          type="button"
          onClick={onToggleFlag}
          title={flagged ? '取消标记' : '标记本题，稍后回看'}
          className={`flex shrink-0 items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
            flagged
              ? 'border-amber-300 bg-amber-50 text-amber-700'
              : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50'
          }`}
        >
          <svg
            viewBox="0 0 24 24"
            className="h-3.5 w-3.5"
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
          {flagged ? '已标记' : '标记'}
        </button>
      </div>

      <div className="px-4 py-3">
        {question.stem ? (
          <p className="selectable text-sm leading-relaxed text-slate-800">{question.stem}</p>
        ) : (
          <p className="rounded-md bg-slate-50 px-2.5 py-2 text-xs leading-relaxed text-slate-400">
            本题题干在音频中朗读，试卷不印出 —— 请边听边选。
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
                  className={`flex w-full items-start gap-2.5 rounded-lg border px-3 py-2 text-left transition-colors ${
                    isSelected
                      ? 'border-brand-500 bg-brand-50'
                      : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  <span
                    className={`mt-px flex h-5 w-5 shrink-0 items-center justify-center rounded-full border font-mono text-[11px] font-bold ${
                      isSelected
                        ? 'border-brand-500 bg-brand-500 text-white'
                        : 'border-slate-300 text-slate-500'
                    }`}
                  >
                    {option.label}
                  </span>
                  <span
                    className={`selectable text-[13px] leading-relaxed ${
                      isSelected ? 'text-slate-900' : 'text-slate-600'
                    }`}
                  >
                    {option.content}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      </div>

      <div className="flex items-center justify-between gap-2 border-t border-slate-100 px-4 py-2.5">
        <button
          type="button"
          onClick={onPrev}
          disabled={index === 0}
          className="flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:text-slate-300 disabled:hover:bg-transparent"
        >
          <svg
            viewBox="0 0 24 24"
            className="h-3.5 w-3.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M15 18l-6-6 6-6" />
          </svg>
          上一题
        </button>

        <span className="text-[11px] text-slate-300">
          <kbd className="rounded border border-slate-200 bg-slate-50 px-1 font-mono text-[10px]">
            A–D
          </kbd>{' '}
          选择 ·{' '}
          <kbd className="rounded border border-slate-200 bg-slate-50 px-1 font-mono text-[10px]">
            ← →
          </kbd>{' '}
          切题
        </span>

        <button
          type="button"
          onClick={onNext}
          disabled={index >= total - 1}
          className="flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:text-slate-300 disabled:hover:bg-transparent"
        >
          下一题
          <svg
            viewBox="0 0 24 24"
            className="h-3.5 w-3.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M9 6l6 6-6 6" />
          </svg>
        </button>
      </div>
    </section>
  )
}
