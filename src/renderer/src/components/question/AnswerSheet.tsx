import { useState } from 'react'
import type { SectionCode } from '@shared/types/domain'
import type { AnswerRecord } from '../../stores/attempt.store'

export interface AnswerSheetItem {
  index: number
  /** 题目主键，answers 的 key */
  questionId: number
  qNo: number
  section: SectionCode
}

interface AnswerSheetProps {
  items: AnswerSheetItem[]
  answers: Record<number, AnswerRecord>
  currentIndex: number
  submitting: boolean
  /** 交卷失败时的提示（如重复交卷的 [CONFLICT]） */
  submitError: string | null
  onJump: (index: number) => void
  onSubmit: () => void
}

/**
 * 答题卡：25 题网格 + 统计 + 交卷入口。
 *
 * 纯展示组件，不持有任何作答数据 —— 数据源只有 `attempt.store`，
 * 这样「已答 / 未答 / 标记」三态永远与 store 一致，不会出现副本不同步。
 */
export default function AnswerSheet({
  items,
  answers,
  currentIndex,
  submitting,
  submitError,
  onJump,
  onSubmit
}: AnswerSheetProps): React.JSX.Element {
  const [confirming, setConfirming] = useState(false)

  const total = items.length
  let answered = 0
  let flagged = 0
  for (const item of items) {
    const record = answers[item.questionId]
    if (record?.selectedLabel) answered += 1
    if (record?.flagged) flagged += 1
  }
  const unanswered = total - answered

  return (
    <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="flex items-baseline justify-between gap-2 border-b border-slate-100 px-4 py-3">
        <h2 className="text-sm font-semibold text-slate-800">答题卡</h2>
        <span className="text-[11px] text-slate-400">共 {total} 题</span>
      </div>

      <div className="px-4 pt-3 pb-2">
        <div className="grid grid-cols-5 gap-2">
          {items.map((item) => {
            const record = answers[item.questionId]
            const isAnswered = Boolean(record?.selectedLabel)
            const isFlagged = Boolean(record?.flagged)
            const isCurrent = item.index === currentIndex

            return (
              <button
                key={item.index}
                type="button"
                onClick={() => onJump(item.index)}
                aria-label={`第 ${item.qNo} 题${isAnswered ? '，已作答' : '，未作答'}${
                  isFlagged ? '，已标记' : ''
                }`}
                aria-current={isCurrent ? 'true' : undefined}
                className={`relative flex h-9 items-center justify-center rounded-md border font-mono text-xs font-semibold transition-colors ${
                  isAnswered
                    ? 'border-brand-500 bg-brand-500 text-white'
                    : 'border-slate-200 bg-white text-slate-500 hover:border-slate-300 hover:bg-slate-50'
                } ${isCurrent ? 'ring-2 ring-brand-300 ring-offset-1' : ''}`}
              >
                {item.qNo}
                {isFlagged && (
                  <span
                    aria-hidden="true"
                    className="absolute top-0.5 right-0.5 h-1.5 w-1.5 rounded-full bg-amber-400"
                  />
                )}
              </button>
            )
          })}
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-400">
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-brand-500" />
            已答
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm border border-slate-300 bg-white" />
            未答
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
            标记
          </span>
        </div>
      </div>

      <div className="border-t border-slate-100 px-4 py-3">
        <p className="text-xs text-slate-500">
          已答 <span className="font-mono font-semibold text-slate-800">{answered}</span> / {total}
          <span className="mx-1.5 text-slate-300">·</span>
          标记 <span className="font-mono font-semibold text-slate-800">{flagged}</span>
        </p>

        {submitError && (
          <div className="mt-2 rounded-md bg-red-50 px-2.5 py-2 text-[11px] leading-relaxed text-red-600">
            {submitError}
          </div>
        )}

        <button
          type="button"
          disabled={submitting}
          onClick={() => setConfirming(true)}
          className="mt-2.5 w-full rounded-md bg-brand-500 px-3 py-2 text-sm font-medium text-white transition-colors hover:bg-brand-600 disabled:cursor-not-allowed disabled:bg-slate-300"
        >
          {submitting ? '提交中…' : '交卷'}
        </button>
      </div>

      {confirming && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 px-6">
          <div className="w-full max-w-sm rounded-xl bg-white p-5 shadow-xl">
            <h3 className="text-sm font-semibold text-slate-800">
              {unanswered > 0 ? `还有 ${unanswered} 题未作答，确认交卷？` : '确认交卷？'}
            </h3>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
              交卷后立即判分，未作答的题按答错计入正确率，但不会进错题本。
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirming(false)}
                className="rounded-md px-3 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100"
              >
                再检查一下
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirming(false)
                  onSubmit()
                }}
                className="rounded-md bg-brand-500 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-brand-600"
              >
                确认交卷
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
