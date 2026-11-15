import { useState } from 'react'
import type { AttemptResult, SectionCode } from '@shared/types/domain'
import { SECTION_TITLES } from '@shared/types/domain'
import { formatClock } from '../lib/format'
import { Badge, Button, Card } from '../components/ui'
import AiExplanation from '../components/ai/AiExplanation'
import { cn } from '../lib/cn'

interface ResultPageProps {
  result: AttemptResult
  /** 试卷标题，如「2023年6月 第1套」 */
  paperLabel: string
  onBack: () => void
  onGoWrongBook?: () => void
  onOpenSettings?: () => void
}

const SECTION_CODES: readonly SectionCode[] = ['A', 'B', 'C'] as const

/**
 * 结果页。
 *
 * ⚠️ 分数口径见 docs/01 §5：`scaledScore` 是 `correct/25*248.5` 的**线性近似**，
 * 官方报道分走常模正态转换（公式未公开），所以这里必须写「估算分」并附说明，
 * 不允许呈现为「你的六级分数」。
 */
export default function ResultPage({
  result,
  paperLabel,
  onBack,
  onGoWrongBook,
  onOpenSettings
}: ResultPageProps): React.JSX.Element {
  const [expandedId, setExpandedId] = useState<number | null>(null)

  const unanswered = result.items.filter((item) => item.selectedLabel === null).length
  const wrong = result.totalCount - result.correctCount - unanswered

  return (
    <div className="min-h-full bg-canvas px-6 py-8 text-ink">
      <div className="mx-auto max-w-3xl">
        <div className="mb-3 flex items-center justify-center gap-2">
          <span className="text-[12px] text-ink-3">{paperLabel} · 作答结果</span>
          <Badge tone={result.mode === 'mock' ? 'brand' : 'neutral'}>
            {result.mode === 'mock' ? '全真模考' : '自主练习'}
          </Badge>
        </div>

        <Card className="relative overflow-hidden flex flex-col items-center py-8 text-center shadow-md">
          <div className="absolute top-0 inset-x-0 h-1.5 bg-gradient-to-r from-brand-500 via-indigo-500 to-emerald-400" />
          <div className="flex items-baseline gap-2">
            <span className="text-[52px] leading-none font-bold tnum bg-gradient-to-br from-ink to-brand-700 bg-clip-text text-transparent">
              {result.scaledScore.toFixed(1)}
            </span>
            <span className="tnum text-[14px] text-ink-3">/ 248.5</span>
          </div>

          <div className="mt-3">
            <Badge tone="brand">估算分</Badge>
          </div>
          <p className="mt-2 text-[11px] text-ink-4">官方采用常模转换，此分数仅供趋势参考</p>

          <p className="mt-4 flex items-center gap-2 rounded-full border border-line bg-surface-sunken/60 px-4 py-1.5 text-[12px] text-ink-3">
            <span>
              正确 <span className="font-semibold text-ok">{result.correctCount}</span>/
              {result.totalCount}
            </span>
            <span className="text-ink-4">·</span>
            <span>
              未作答 <span className="font-semibold text-ink-2">{unanswered}</span>
            </span>
            <span className="text-ink-4">·</span>
            <span>
              用时{' '}
              <span className="font-semibold text-ink-2">{formatClock(result.durationMs)}</span>
            </span>
          </p>
        </Card>

        <Card className="mt-4 grid gap-6 sm:grid-cols-3">
          {SECTION_CODES.map((code) => {
            const stat = result.sectionStats.find((item) => item.code === code)
            const total = stat?.total ?? 0
            const correct = stat?.correct ?? 0
            const rate = total === 0 ? 0 : Math.round((correct / total) * 100)
            const barBg =
              code === 'A'
                ? 'bg-[var(--color-sec-a)]'
                : code === 'B'
                  ? 'bg-[var(--color-sec-b)]'
                  : 'bg-[var(--color-sec-c)]'
            const tone = code === 'A' ? 'sectionA' : code === 'B' ? 'sectionB' : 'sectionC'

            return (
              <div key={code}>
                <div className="flex items-center justify-between">
                  <span className="text-[12px] font-medium text-ink-2">{SECTION_TITLES[code]}</span>
                  <Badge tone={tone}>{code}</Badge>
                </div>
                <div className="mt-2 flex items-baseline gap-1">
                  <span className="text-[18px] font-semibold tnum text-ink">{correct}</span>
                  <span className="text-[12px] tnum text-ink-3">/ {total}</span>
                  <span className="ml-auto text-[11px] tnum font-medium text-ink-3">{rate}%</span>
                </div>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-sunken">
                  <div
                    className={cn('h-full rounded-full transition-all duration-300', barBg)}
                    style={{ width: `${rate}%` }}
                  />
                </div>
              </div>
            )
          })}
        </Card>

        <Card flush className="mt-4">
          <div className="flex items-baseline justify-between border-b border-line px-5 py-3">
            <h2 className="text-[13px] font-medium text-ink">逐题详情</h2>
            <span className="tnum text-[11px] text-ink-3">答错 {wrong} 题</span>
          </div>

          <ul>
            {result.items.map((item) => {
              const isUnanswered = item.selectedLabel === null
              const expanded = expandedId === item.questionId

              return (
                <li key={item.questionId} className="border-b border-line last:border-0">
                  <button
                    type="button"
                    onClick={() => setExpandedId(expanded ? null : item.questionId)}
                    aria-expanded={expanded}
                    className={cn(
                      'flex w-full items-center gap-3 px-5 py-2.5 text-left transition-colors',
                      item.isCorrect
                        ? 'hover:bg-surface-sunken'
                        : 'bg-bad-soft/40 hover:bg-bad-soft'
                    )}
                  >
                    <span className="w-6 shrink-0 text-[12px] tnum text-ink-3">{item.qNo}</span>

                    <span className="flex items-center gap-1.5 text-[12px]">
                      <span className={cn('font-mono', isUnanswered ? 'text-ink-4' : 'text-ink-2')}>
                        {isUnanswered ? '—' : item.selectedLabel}
                      </span>
                      <span className="text-ink-4">→</span>
                      <span className="font-mono text-ink">{item.answerLabel}</span>
                    </span>

                    <span className="ml-auto flex items-center gap-2">
                      <span
                        className={cn(
                          'text-[12px]',
                          item.isCorrect ? 'text-ok' : isUnanswered ? 'text-ink-4' : 'text-bad'
                        )}
                      >
                        {item.isCorrect ? '正确' : isUnanswered ? '未作答' : '错误'}
                      </span>
                      <svg
                        viewBox="0 0 24 24"
                        className={cn(
                          'h-3.5 w-3.5 text-ink-4 transition-transform',
                          expanded && 'rotate-90'
                        )}
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <path d="M9 6l6 6-6 6" />
                      </svg>
                    </span>
                  </button>

                  {expanded && (
                    <div className="border-t border-line bg-surface-sunken px-5 py-3">
                      {item.explanation && (
                        <p className="selectable text-[12px] leading-relaxed whitespace-pre-wrap text-ink-2 mb-2">
                          {item.explanation}
                        </p>
                      )}
                      <AiExplanation questionId={item.questionId} onOpenSettings={onOpenSettings} />
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        </Card>

        <div className="mt-5 flex flex-wrap items-center gap-3">
          <Button variant="subtle" onClick={onBack}>
            返回试卷列表
          </Button>
          {onGoWrongBook && (
            <Button variant="subtle" onClick={onGoWrongBook} title="前往错题本集中攻克所有错题">
              查看错题本
            </Button>
          )}
          <span className="tnum text-[11px] text-ink-4">答错的 {wrong} 题已自动加入错题本</span>
        </div>
      </div>
    </div>
  )
}
