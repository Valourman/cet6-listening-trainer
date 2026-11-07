import { useState } from 'react'
import type { WrongBookItem } from '@shared/types/domain'
import { cn } from '../../lib/cn'
import { Button, Card } from '../ui'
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
  onUpdate
}: {
  questions: ReviewQuestion[]
  onExit: () => void
  onUpdate: (questionId: number, patch: WrongBookPatch) => void
}): React.JSX.Element {
  const [index, setIndex] = useState(0)
  const [selected, setSelected] = useState<string | null>(null)
  const [results, setResults] = useState<boolean[]>([])
  const [finished, setFinished] = useState(false)

  const total = questions.length

  if (total === 0) {
    return (
      <Card className="p-8 text-center">
        <p className="text-[13px] text-ink-2">当前筛选下没有可复习的错题</p>
        <Button className="mt-4" onClick={onExit}>
          返回列表
        </Button>
      </Card>
    )
  }

  const right = results.filter(Boolean).length
  const wrong = results.length - right

  if (finished) {
    return (
      <Card className="p-8 text-center">
        <p className="text-[15px] font-medium text-ink">复习完成</p>
        <p className="mt-3 tnum text-[24px] font-medium text-ink">
          对 {right} <span className="text-ink-3">/</span> 错 {wrong}
        </p>
        <p className="mt-1.5 text-[11px] text-ink-3">错题掌握度已按作答结果更新</p>
        <Button className="mt-6" onClick={onExit}>
          返回列表
        </Button>
      </Card>
    )
  }

  const current = questions[index]
  const revealed = selected !== null
  const isCorrect = selected === current.answerLabel

  const choose = (label: string): void => {
    if (revealed) return
    const correct = label === current.answerLabel
    setSelected(label)
    setResults((prev) => [...prev, correct])
    onUpdate(current.questionId, { mastered: correct ? 2 : 0 })
  }

  const next = (): void => {
    if (index + 1 >= total) {
      setFinished(true)
    } else {
      setIndex((i) => i + 1)
      setSelected(null)
    }
  }

  return (
    <div>
      <div className="mb-4 flex items-center justify-between gap-3">
        <div className="flex items-baseline gap-2">
          <h2 className="text-[15px] font-medium text-ink">快速复习</h2>
          <span className="tnum text-[12px] text-ink-3">
            {index + 1} / {total}
          </span>
        </div>
        <Button size="sm" variant="ghost" onClick={onExit}>
          退出复习
        </Button>
      </div>

      <div className="mb-3 h-1 overflow-hidden rounded-full bg-surface-sunken">
        <div
          className="h-full rounded-full bg-brand-500 transition-all"
          style={{ width: `${((index + 1) / total) * 100}%` }}
        />
      </div>

      <Card className="p-5">
        <p className="text-[11px] text-ink-3">
          #{current.qNo} · {current.paperTitle} · Section {current.section}
        </p>
        <p className="mt-2 selectable text-[13px] leading-relaxed text-ink">
          {current.stem ?? '本题题干在音频中朗读'}
        </p>

        <div className="mt-4 space-y-2">
          {current.options.map((o) => {
            const isChosen = selected === o.label
            const isAnswer = o.label === current.answerLabel
            return (
              <button
                key={o.label}
                type="button"
                disabled={revealed}
                onClick={() => choose(o.label)}
                className={cn(
                  'flex w-full items-baseline gap-2 rounded-ctl border px-3 py-2 text-left text-[13px] transition-colors',
                  !revealed && 'border-line bg-surface hover:border-brand-200 hover:bg-brand-50',
                  revealed && isAnswer && 'border-ok bg-ok-soft text-ok',
                  revealed && isChosen && !isAnswer && 'border-bad bg-bad-soft text-bad',
                  revealed && !isAnswer && !isChosen && 'border-line bg-surface text-ink-3 opacity-60'
                )}
              >
                <span className="font-mono text-ink-3">{o.label}.</span>
                <span className="selectable">{o.content}</span>
              </button>
            )
          })}
        </div>

        {revealed && (
          <div className="mt-4 border-t border-line pt-4">
            <p
              className={cn(
                'text-[13px] font-medium',
                isCorrect ? 'text-ok' : 'text-bad'
              )}
            >
              {isCorrect ? '回答正确' : `回答错误 · 正确答案 ${current.answerLabel}`}
            </p>
            <div className="mt-2 rounded-ctl bg-surface-sunken px-3 py-2 text-[12px] leading-relaxed text-ink-2">
              {current.explanation ?? '本题暂无解析，AI 逐题解析将在 M5 接入。'}
            </div>
            <Button className="mt-3" onClick={next}>
              {index + 1 >= total ? '完成' : '下一题'}
            </Button>
          </div>
        )}
      </Card>
    </div>
  )
}
