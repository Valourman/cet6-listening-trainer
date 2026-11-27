import { useEffect, useRef } from 'react'
import type { TranscriptLine } from '@shared/types/domain'
import {
  shouldHandleDictationKey,
  type DictationResult,
  type DictationToken
} from '../../lib/dictation'
import { Badge, Button, IconButton, RotateCcwIcon } from '../ui'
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
    return <span className="font-medium text-ink">{token.text}</span>
  }
  if (token.type === 'missing') {
    return (
      <span
        title="漏词补全"
        className="inline-flex items-center gap-1 rounded-xs border border-dashed border-ok bg-ok-soft px-1.5 py-0.5 font-medium text-ok"
      >
        <span aria-hidden="true" className="font-mono text-micro font-bold">
          [+]
        </span>
        <span>{token.text}</span>
      </span>
    )
  }
  if (token.type === 'extra') {
    return (
      <span
        title="多余词"
        className="inline-flex items-center gap-1 border-b-2 border-dotted border-warn bg-warn-soft/60 px-1 py-0.5 text-warn"
      >
        <span aria-hidden="true" className="font-mono text-micro font-bold">
          [−]
        </span>
        <span className="line-through">{token.text}</span>
      </span>
    )
  }
  return (
    <span
      title="错词对照"
      className="inline-flex items-baseline gap-1.5 rounded-xs border border-bad/40 bg-bad-soft/60 px-1.5 py-0.5"
    >
      <span aria-hidden="true" className="font-mono text-micro font-bold text-bad">
        [×]
      </span>
      <span className="text-fine text-bad line-through decoration-double">{token.actual}</span>
      <span className="text-body font-semibold text-ok underline decoration-solid">
        {token.expected}
      </span>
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
        'group relative rounded-ctl border-l-2 p-3 transition-colors duration-150',
        isActive
          ? 'border-l-accent bg-accent-soft/65'
          : 'border-l-transparent bg-surface-sunken/50 hover:bg-surface-sunken'
      )}
    >
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <span className="font-mono text-caption text-ink-3 tnum">#{line.seq}</span>
          {line.speaker && (
            <span className="rounded-xs border border-line bg-surface px-1.5 py-0.5 font-mono text-caption text-ink-2">
              {line.speaker}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {result && (
            <Badge tone={result.passed ? 'ok' : 'bad'} className="font-mono text-micro tnum">
              {result.passed ? '通过' : '未通过'} {Math.round(result.score * 100)}%
            </Badge>
          )}
          <IconButton
            label="重听本句 (Shift+Enter)"
            size="sm"
            variant="outline"
            onClick={(e) => {
              e.stopPropagation()
              onReplay()
            }}
          >
            <RotateCcwIcon size="sm" />
          </IconButton>
        </div>
      </div>

      {/* 判分后的逐词四维差异反馈（颜色 + 线型 + 符号前缀 + 图例） */}
      {result && (
        <div className="selectable mb-2 rounded-ctl border border-line bg-surface px-3 py-2.5 text-body leading-relaxed">
          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-caption text-ink-3">
            <span>对照反馈：</span>
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-micro">
              <span className="text-ok">[+] 虚线框 漏词</span>
              <span className="text-warn">[−] 点线 多余</span>
              <span className="text-bad">[×] 双删线 错词→正解</span>
            </span>
          </div>
          <div lang="en" className="selectable flex flex-wrap items-center gap-x-1.5 gap-y-1.5">
            {result.tokens.map((token, idx) => (
              <TokenView key={idx} token={token} />
            ))}
          </div>
          {line.textZh && (
            <div className="selectable mt-2 border-t border-line pt-1.5 text-fine text-ink-3">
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
          aria-label={`第 ${line.seq} 句听写输入`}
          placeholder="听写输入（按 Enter 判分进入下一句，Shift+Enter 重听）…"
          onChange={(e) => onInputChange(e.target.value)}
          onKeyDown={handleKeyDown}
          onClick={(e) => e.stopPropagation()}
          onCompositionStart={() => {
            isComposingRef.current = true
          }}
          onCompositionEnd={() => {
            isComposingRef.current = false
          }}
          className={cn(
            'selectable min-h-8 flex-1 rounded-ctl border px-3 py-1.5 text-body transition-colors',
            'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus',
            result
              ? result.passed
                ? 'border-ok/50 bg-ok-soft/30 text-ink'
                : 'border-bad/50 bg-bad-soft/30 text-ink'
              : 'border-line-strong bg-surface text-ink placeholder:text-ink-4'
          )}
        />
        <Button
          variant="primary"
          size="sm"
          onClick={(e) => {
            e.stopPropagation()
            onSubmit()
          }}
          className="shrink-0"
        >
          判分
        </Button>
      </div>
    </div>
  )
}
