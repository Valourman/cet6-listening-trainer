import { useEffect, useRef } from 'react'
import type { TranscriptLine } from '@shared/types/domain'
import {
  shouldHandleDictationKey,
  type DictationResult,
  type DictationToken
} from '../../lib/dictation'
import { Badge } from '../ui'
import { cn } from '../../lib/cn'

interface DictationRowProps {
  line: TranscriptLine
  isActive: boolean
  isFocused: boolean
  inputText: string
  result: DictationResult | null
  onInputChange: (val: string) => void
  onSubmit: () => void
  onReplay: () => void
  onSelect: () => void
}

function TokenView({ token }: { token: DictationToken }): React.JSX.Element {
  if (token.type === 'correct') {
    return <span className="text-ink font-medium">{token.text}</span>
  }
  if (token.type === 'missing') {
    return (
      <span
        title="漏词"
        className="rounded-xs border-b-2 border-bad bg-bad-soft/40 px-1 font-medium text-bad"
      >
        {token.text}
      </span>
    )
  }
  if (token.type === 'extra') {
    return (
      <span title="多词" className="px-1 text-bad/70 line-through">
        {token.text}
      </span>
    )
  }
  // wrong: 错词对照
  return (
    <span
      title="错词"
      className="inline-flex items-baseline gap-1 rounded-xs bg-bad-soft/30 px-1 py-0.5"
    >
      <span className="text-[12px] text-bad line-through">{token.actual}</span>
      <span className="text-[13px] font-medium text-good">{token.expected}</span>
    </span>
  )
}

export default function DictationRow({
  line,
  isActive,
  isFocused,
  inputText,
  result,
  onInputChange,
  onSubmit,
  onReplay,
  onSelect
}: DictationRowProps): React.JSX.Element {
  const inputRef = useRef<HTMLInputElement | null>(null)
  const isComposingRef = useRef(false)

  useEffect(() => {
    if (isFocused && inputRef.current) {
      inputRef.current.focus()
    }
  }, [isFocused])

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>): void => {
    const action = shouldHandleDictationKey({
      key: event.key,
      shiftKey: event.shiftKey,
      isComposing: isComposingRef.current || event.nativeEvent.isComposing
    })

    if (action === 'submit') {
      event.preventDefault()
      onSubmit()
    } else if (action === 'replay') {
      event.preventDefault()
      onReplay()
    }
  }

  return (
    <div
      onClick={onSelect}
      aria-current={isActive ? 'true' : undefined}
      className={cn(
        'group relative rounded-ctl border-l-4 p-3 transition-all duration-150',
        isActive
          ? 'border-brand-500 bg-brand-50/70 shadow-xs ring-1 ring-brand-100'
          : 'border-transparent bg-surface hover:bg-surface-sunken/60'
      )}
    >
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <div className="flex items-center gap-1.5">
          <span className="tnum font-mono text-[11px] text-ink-4">#{line.seq}</span>
          {line.speaker && (
            <span className="rounded-xs bg-surface-sunken px-1 text-[11px] font-mono text-ink-3">
              {line.speaker}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {result && (
            <Badge tone={result.passed ? 'ok' : 'bad'} className="text-[10px]">
              {result.passed ? '通过' : '未通过'} {Math.round(result.score * 100)}%
            </Badge>
          )}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              onReplay()
            }}
            title="重听本句 (Shift+Enter)"
            className="rounded-ctl p-1 text-ink-4 hover:bg-surface-sunken hover:text-ink-2 transition-colors"
          >
            <svg
              width="13"
              height="13"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
              <path d="M3 3v5h5" />
            </svg>
          </button>
        </div>
      </div>

      {/* 判分后的逐词渲染结果 */}
      {result && (
        <div className="mb-2 rounded-ctl border border-line/60 bg-surface px-3 py-2 text-[13px] leading-relaxed">
          <div className="text-[11px] text-ink-4 mb-1">对照反馈：</div>
          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
            {result.tokens.map((token, idx) => (
              <TokenView key={idx} token={token} />
            ))}
          </div>
          {line.textZh && (
            <div className="mt-1.5 pt-1.5 border-t border-line/40 text-[12px] text-ink-3">
              {line.textZh}
            </div>
          )}
        </div>
      )}

      {/* 逐句听写输入框 */}
      <div className="flex items-center gap-2">
        <input
          ref={inputRef}
          type="text"
          value={inputText}
          placeholder="听写输入（按 Enter 判分进入下一句，Shift+Enter 重听）…"
          onChange={(e) => onInputChange(e.target.value)}
          onKeyDown={handleKeyDown}
          onCompositionStart={() => {
            isComposingRef.current = true
          }}
          onCompositionEnd={() => {
            isComposingRef.current = false
          }}
          className={cn(
            'flex-1 rounded-ctl border px-3 py-1.5 text-[13px] transition-colors',
            'focus:outline-hidden focus:ring-1 focus:ring-brand-500',
            result
              ? result.passed
                ? 'border-good/40 bg-good-soft/20 text-ink'
                : 'border-bad/40 bg-bad-soft/20 text-ink'
              : 'border-line bg-surface text-ink'
          )}
        />
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            onSubmit()
          }}
          className="shrink-0 rounded-ctl bg-brand-500 px-3 py-1.5 text-[12px] font-medium text-white hover:bg-brand-600 transition-colors"
        >
          判分
        </button>
      </div>
    </div>
  )
}
