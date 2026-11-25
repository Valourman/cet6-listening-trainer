import { useState } from 'react'
import { createPortal } from 'react-dom'
import type { SectionCode } from '@shared/types/domain'
import type { AnswerRecord } from '../../stores/attempt.store'
import { Button, Card } from '../ui'
import { cn } from '../../lib/cn'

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
  /** 是否为全真模考模式 */
  isMock?: boolean
  /** 音频是否已播完 */
  isAudioEnded?: boolean
  /** 外部触发打开交卷弹窗（如音频播完自动弹出） */
  forceOpenConfirm?: boolean
  /** 关闭弹窗回调 */
  onCloseConfirm?: () => void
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
  isMock = false,
  isAudioEnded = false,
  forceOpenConfirm = false,
  onCloseConfirm,
  onJump,
  onSubmit
}: AnswerSheetProps): React.JSX.Element {
  const [internalConfirming, setInternalConfirming] = useState(false)
  const isConfirming = forceOpenConfirm || internalConfirming

  const handleCloseConfirm = (): void => {
    setInternalConfirming(false)
    onCloseConfirm?.()
  }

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
    <Card flush>
      <div className="flex items-baseline justify-between gap-2 border-b border-line px-5 py-3">
        <h2 className="text-[13px] font-medium text-ink">答题卡</h2>
        <div className="flex items-baseline gap-3">
          <span className="tnum text-[13px] text-ink">
            已答 {answered} <span className="text-ink-3">/ {total}</span>
          </span>
          <span className="tnum text-[11px] text-warn">标记 {flagged}</span>
        </div>
      </div>

      <div className="px-5 py-4">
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
                className={cn(
                  'relative flex aspect-square items-center justify-center rounded-ctl text-[12.5px] font-medium tnum transition-all duration-150',
                  isAnswered
                    ? 'bg-brand-600 font-semibold text-white shadow-sm hover:bg-brand-700'
                    : 'border border-line bg-surface text-ink-3 hover:border-brand-200 hover:bg-surface-sunken hover:text-ink-2',
                  isCurrent && 'ring-2 ring-brand-500 ring-offset-2'
                )}
              >
                {item.qNo}
                {isFlagged && (
                  <span
                    aria-hidden="true"
                    className="absolute top-1 right-1 h-1.5 w-1.5 rounded-full bg-warn"
                  />
                )}
              </button>
            )
          })}
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-ink-3">
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-[3px] bg-brand-500" />
            已答
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-[3px] border border-line bg-surface" />
            未答
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-1.5 w-1.5 rounded-full bg-warn" />
            标记
          </span>
        </div>
      </div>

      <div className="border-t border-line px-5 py-3">
        {submitError && (
          <div className="mb-2 rounded-ctl bg-bad-soft px-3 py-2 text-[12px] leading-relaxed text-bad">
            {submitError}
          </div>
        )}

        <Button
          variant="primary"
          className="h-10 w-full"
          disabled={submitting}
          onClick={() => setInternalConfirming(true)}
        >
          {submitting ? '提交中…' : '交卷'}
        </Button>
      </div>

      {/* 挂到 body 上：页面里带 transform 的动画容器会改变 fixed 的包含块，弹窗会偏出视口中心 */}
      {isConfirming &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 px-6"
          >
            <div className="w-full max-w-sm rounded-card bg-surface p-5 shadow-float">
              <h3 className="text-[13px] font-medium text-ink">
                {isMock && isAudioEnded
                  ? '音频播放完毕，请确认并提交答卷'
                  : isMock && !isAudioEnded
                    ? '提前交卷将无法继续播放音频，确认交卷吗？'
                    : unanswered > 0
                      ? `还有 ${unanswered} 题未作答，确认交卷？`
                      : '确认交卷？'}
              </h3>
              <p className="mt-1.5 text-[12px] leading-relaxed text-ink-2">
                {isMock && !isAudioEnded
                  ? `模考未完，提前交卷后无法回放。${unanswered > 0 ? `当前仍有 ${unanswered} 题未作答。` : ''}`
                  : '交卷后立即判分，未作答的题按答错计入正确率，但不会进错题本。'}
              </p>
              <div className="mt-4 flex justify-end gap-2">
                <Button variant="ghost" size="sm" onClick={handleCloseConfirm}>
                  {isAudioEnded ? '查看答题卡' : '再检查一下'}
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    handleCloseConfirm()
                    onSubmit()
                  }}
                >
                  确认交卷
                </Button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </Card>
  )
}
