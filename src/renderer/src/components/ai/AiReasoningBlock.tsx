import { useEffect, useState } from 'react'
import { cn } from '../../lib/cn'
import { ChevronDownIcon, ChevronRightIcon, Collapsible, Spinner } from '../ui'

export interface AiReasoningBlockProps {
  reasoning: string
  isThinking?: boolean
  className?: string
}

/**
 * 轻量可折叠 AI 推理思考过程展示块。
 * 当 reasoning 为空白时返回 null，对非推理模型零视觉影响。
 */
export default function AiReasoningBlock({
  reasoning,
  isThinking = false,
  className
}: AiReasoningBlockProps): React.JSX.Element | null {
  const trimmed = reasoning.trim()
  const hasReasoning = trimmed.length > 0
  const [manualOpen, setManualOpen] = useState<boolean | null>(null)

  useEffect(() => {
    if (!hasReasoning) {
      setManualOpen(null)
    }
  }, [hasReasoning])

  if (!hasReasoning) return null

  const expanded = manualOpen ?? isThinking

  return (
    <div
      className={cn(
        'rounded-ctl border border-line bg-surface text-caption text-ink-3',
        className
      )}
    >
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setManualOpen(!expanded)}
        className="flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-2 text-left text-caption font-medium text-ink-3 transition-colors hover:text-ink"
      >
        <span className="flex items-center gap-1.5">
          {expanded ? <ChevronDownIcon size="xs" /> : <ChevronRightIcon size="xs" />}
          {isThinking ? (
            <>
              <Spinner size="sm" label="深度思考中" />
              <span className="text-accent">深度思考中…</span>
            </>
          ) : (
            <span>深度思考过程</span>
          )}
        </span>
        <span className="tnum text-micro text-ink-3">
          {expanded ? '收起' : '展开'} · {trimmed.length} 字
        </span>
      </button>

      <Collapsible open={expanded}>
        <div className="max-h-64 overflow-y-auto border-t border-line px-3 py-2.5">
          <p className="selectable whitespace-pre-wrap text-caption leading-relaxed text-ink-3">
            {trimmed}
          </p>
        </div>
      </Collapsible>
    </div>
  )
}
