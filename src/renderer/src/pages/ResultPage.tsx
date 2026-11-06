import { useState } from 'react'
import type { AttemptResult, SectionCode } from '@shared/types/domain'
import { SECTION_TITLES } from '@shared/types/domain'
import { formatClock } from '../lib/format'

interface ResultPageProps {
  result: AttemptResult
  /** 试卷标题，如「2023年6月 第1套」 */
  paperLabel: string
  onBack: () => void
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
  onBack
}: ResultPageProps): React.JSX.Element {
  const [expandedId, setExpandedId] = useState<number | null>(null)

  const unanswered = result.items.filter((item) => item.selectedLabel === null).length

  return (
    <div className="min-h-full bg-slate-50 px-6 py-8 text-slate-900">
      <div className="mx-auto max-w-3xl">
        <div className="mb-5 flex items-center gap-2">
          <button
            type="button"
            onClick={onBack}
            className="flex items-center gap-1 rounded-md px-2 py-1 text-sm text-slate-500 transition-colors hover:bg-slate-200/60 hover:text-slate-800"
          >
            <svg
              viewBox="0 0 24 24"
              className="h-4 w-4"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M15 18l-6-6 6-6" />
            </svg>
            返回试卷列表
          </button>
          <span className="text-xs text-slate-400">{paperLabel} · 作答结果</span>
        </div>

        <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium text-slate-400">听力得分</span>
                <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[11px] font-semibold text-amber-700">
                  估算分
                </span>
              </div>
              <div className="mt-1 flex items-baseline gap-1.5">
                <span className="font-mono text-4xl font-semibold tracking-tight text-slate-900">
                  {result.scaledScore.toFixed(1)}
                </span>
                <span className="text-sm text-slate-400">/ 248.5</span>
              </div>
            </div>

            <div className="flex gap-6 text-right">
              <div>
                <div className="text-[11px] text-slate-400">正确</div>
                <div className="font-mono text-lg font-semibold text-slate-800">
                  {result.correctCount}
                  <span className="text-xs font-normal text-slate-400"> / {result.totalCount}</span>
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">未作答</div>
                <div className="font-mono text-lg font-semibold text-slate-800">{unanswered}</div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">用时</div>
                <div className="font-mono text-lg font-semibold text-slate-800">
                  {formatClock(result.durationMs)}
                </div>
              </div>
            </div>
          </div>

          <p className="mt-4 rounded-md bg-slate-50 px-3 py-2 text-[11px] leading-relaxed text-slate-400">
            官方报道分采用常模正态转换（公式未公开，依赖当年考生分布），此处为
            <span className="mx-0.5 text-slate-500">按正确率线性换算的估算分</span>
            ，仅供趋势参考，不等同于真实考试成绩。
          </p>
        </section>

        <section className="mt-4 grid gap-3 sm:grid-cols-3">
          {SECTION_CODES.map((code) => {
            const stat = result.sectionStats.find((item) => item.code === code)
            const total = stat?.total ?? 0
            const correct = stat?.correct ?? 0
            const rate = total === 0 ? 0 : Math.round((correct / total) * 100)
            return (
              <div
                key={code}
                className="rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm"
              >
                <div className="flex items-baseline justify-between">
                  <span className="text-xs font-semibold text-slate-600">{SECTION_TITLES[code]}</span>
                  <span className="font-mono text-xs text-slate-400">{rate}%</span>
                </div>
                <div className="mt-2 flex items-baseline gap-1">
                  <span className="font-mono text-2xl font-semibold text-slate-800">{correct}</span>
                  <span className="font-mono text-xs text-slate-400">/ {total}</span>
                </div>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full bg-brand-500"
                    style={{ width: `${rate}%` }}
                  />
                </div>
              </div>
            )
          })}
        </section>

        <section className="mt-4 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="flex items-baseline justify-between border-b border-slate-100 px-5 py-3">
            <h2 className="text-sm font-semibold text-slate-800">逐题详情</h2>
            <span className="text-[11px] text-slate-400">
              点击任意题查看解析 · 答错 {result.totalCount - result.correctCount - unanswered} 题
            </span>
          </div>

          <ul className="divide-y divide-slate-100">
            {result.items.map((item) => {
              const isUnanswered = item.selectedLabel === null
              const expanded = expandedId === item.questionId

              return (
                <li key={item.questionId}>
                  <button
                    type="button"
                    onClick={() => setExpandedId(expanded ? null : item.questionId)}
                    aria-expanded={expanded}
                    className={`flex w-full items-center gap-3 px-5 py-2.5 text-left transition-colors ${
                      item.isCorrect ? 'hover:bg-slate-50' : 'bg-red-50/40 hover:bg-red-50'
                    }`}
                  >
                    <span
                      className={`w-7 shrink-0 font-mono text-xs font-semibold ${
                        item.isCorrect ? 'text-slate-500' : 'text-red-600'
                      }`}
                    >
                      {item.qNo}
                    </span>

                    <span className="flex w-24 shrink-0 items-center gap-1.5 text-xs">
                      <span className="text-slate-400">你的</span>
                      {isUnanswered ? (
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-400">
                          未作答
                        </span>
                      ) : (
                        <span
                          className={`rounded px-1.5 py-0.5 font-mono font-semibold ${
                            item.isCorrect
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-red-100 text-red-700'
                          }`}
                        >
                          {item.selectedLabel}
                        </span>
                      )}
                    </span>

                    <span className="flex w-24 shrink-0 items-center gap-1.5 text-xs">
                      <span className="text-slate-400">正确</span>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono font-semibold text-slate-700">
                        {item.answerLabel}
                      </span>
                    </span>

                    <span className="ml-auto flex items-center gap-2">
                      {item.isCorrect ? (
                        <span className="text-xs font-medium text-emerald-600">✓ 正确</span>
                      ) : (
                        <span className="text-xs font-medium text-red-600">
                          {isUnanswered ? '未作答' : '✗ 错误'}
                        </span>
                      )}
                      <svg
                        viewBox="0 0 24 24"
                        className={`h-3.5 w-3.5 text-slate-300 transition-transform ${
                          expanded ? 'rotate-90' : ''
                        }`}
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
                    <div className="border-t border-slate-100 bg-slate-50/60 px-5 py-3">
                      {item.explanation ? (
                        <p className="selectable text-xs leading-relaxed whitespace-pre-wrap text-slate-600">
                          {item.explanation}
                        </p>
                      ) : (
                        <p className="text-xs leading-relaxed text-slate-400">
                          解析暂未生成。AI 逐题解析将在 M5 接入，届时可在这里查看干扰项剖析与原文定位。
                        </p>
                      )}
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        </section>

        <div className="mt-5 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="rounded-md bg-brand-500 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-brand-600"
          >
            返回试卷列表
          </button>
          <button
            type="button"
            disabled
            title="错题本页面将在 M4 提供；本次答错的题已自动入库"
            className="cursor-not-allowed rounded-md border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-400"
          >
            查看错题本
          </button>
          <span className="text-[11px] text-slate-400">
            答错的 {result.totalCount - result.correctCount - unanswered} 题已自动加入错题本
          </span>
        </div>
      </div>
    </div>
  )
}
