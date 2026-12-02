import { memo, useEffect, useMemo, useRef, useState } from 'react'
import type { TranscriptLine } from '@shared/types/domain'
import { type DictationResult, type DictationToken } from '../../lib/dictation'
import { call } from '../../lib/ipc'
import { getEffectiveShortcutLabel, isShortcutRecording, matchesShortcut } from '../../lib/shortcuts'
import { useSettingsStore } from '../../stores/settings.store'
import { Badge, Button, IconButton, RotateCcwIcon, toast } from '../ui'
import { cn } from '../../lib/cn'
import SpeakerBadge from './SpeakerBadge'
import { resolveSpeaker } from './speaker'

const DICTATION_STOP_WORDS = new Set([
  'about', 'after', 'again', 'against', 'always', 'another', 'around', 'because', 'before',
  'being', 'below', 'between', 'could', 'doing', 'during', 'every', 'first', 'found', 'great',
  'having', 'their', 'there', 'these', 'thing', 'think', 'those', 'through', 'today', 'under',
  'until', 'using', 'where', 'which', 'while', 'would', 'yours', 'myself', 'other'
])

/** 从单句听写差异提取失分实词（小写、去重、长度≥4） */
export function extractMissedDictationWords(result: DictationResult | null): string[] {
  if (!result) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const t of result.tokens) {
    const raw = t.type === 'missing' ? t.text : t.type === 'wrong' ? t.expected : ''
    const w = raw.toLowerCase().replace(/^[^a-z]+|[^a-z]+$/g, '')
    if (w.length < 4 || DICTATION_STOP_WORDS.has(w) || seen.has(w)) continue
    seen.add(w)
    out.push(w)
  }
  return out
}

/** 生成关键词首字母+词长挖空轮廓（虚词/短词直接保留，按英文词段逐段挖空消除引号/连字符泄题） */
function buildClozeHint(sentence: string): string {
  return sentence.replace(/[A-Za-z]+/g, (word) => {
    if (word.length <= 3) return word
    return `${word[0]}${'_'.repeat(Math.min(8, word.length - 1))}`
  })
}

interface DictationRowProps {
  line: TranscriptLine
  isActive: boolean
  isFocused: boolean
  inputText: string
  result: DictationResult | null
  onInputChange: (val: string) => void
  onSubmit: (inputText: string) => void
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

const DictationRow = memo(function DictationRow({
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
  const [draft, setDraft] = useState(inputText)
  const [showClozeHint, setShowClozeHint] = useState(false)
  const [addingWrongWords, setAddingWrongWords] = useState(false)
  const [addedWrongWords, setAddedWrongWords] = useState(false)
  const customShortcuts = useSettingsStore((s) => s.customShortcuts)
  const submitLabel = getEffectiveShortcutLabel('dictation.submit', customShortcuts, '')
  const replayLabel = getEffectiveShortcutLabel('dictation.replay', customShortcuts, '')

  useEffect(() => {
    setDraft(inputText)
  }, [inputText])

  const { speaker, cleanText } = useMemo(
    () => resolveSpeaker(line.speaker, line.textEn),
    [line.speaker, line.textEn]
  )
  const missedWords = useMemo(() => extractMissedDictationWords(result), [result])
  const missedSignature = useMemo(() => missedWords.join('|'), [missedWords])
  const mountedRef = useRef(true)
  const missedSignatureRef = useRef(missedSignature)
  missedSignatureRef.current = missedSignature

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  useEffect(() => {
    setAddedWrongWords(false)
  }, [missedSignature])

  const clozeHint = useMemo(
    () => (showClozeHint ? buildClozeHint(cleanText) : ''),
    [showClozeHint, cleanText]
  )

  const handleCollectMissedWords = async (e: React.MouseEvent): Promise<void> => {
    e.stopPropagation()
    if (missedWords.length === 0 || addingWrongWords) return
    const reqSig = missedSignature
    setAddingWrongWords(true)
    try {
      const enriched = await Promise.all(
        missedWords.map(async (w) => {
          try {
            const hit = await call(() => window.api.vocab.lookup(w))
            return {
              word: hit.found ? hit.word : w,
              phonetic: hit.phonetic ?? null,
              definition: hit.definition || '听写错词',
              sourceContext: cleanText
            }
          } catch {
            return { word: w, phonetic: null, definition: '听写错词', sourceContext: cleanText }
          }
        })
      )
      const res = await call(() => window.api.vocab.addBatch(enriched))
      if (!mountedRef.current) return
      if (missedSignatureRef.current === reqSig) {
        setAddedWrongWords(true)
      }
      toast.success(`已收录 ${res.added} 个听写错词到生词本${res.skipped ? `（跳过 ${res.skipped} 个已存在）` : ''}`)
    } catch (err) {
      if (mountedRef.current) {
        toast.error(`收录失败：${err instanceof Error ? err.message : String(err)}`)
      }
    } finally {
      if (mountedRef.current) {
        setAddingWrongWords(false)
      }
    }
  }

  useEffect(() => {
    if (isFocused && inputRef.current) {
      inputRef.current.focus()
    }
  }, [isFocused])

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>): void => {
    if (isComposingRef.current || event.nativeEvent.isComposing || isShortcutRecording()) {
      return
    }

    const custom = useSettingsStore.getState().customShortcuts
    if (matchesShortcut(event.nativeEvent, 'dictation.replay', custom)) {
      event.preventDefault()
      onReplay()
      return
    }
    if (matchesShortcut(event.nativeEvent, 'dictation.submit', custom)) {
      event.preventDefault()
      onSubmit(draft)
      return
    }
  }

  const inputPlaceholder = useMemo(() => {
    if (submitLabel && replayLabel) {
      return `听写输入（按 ${submitLabel} 判分进入下一句，${replayLabel} 重听）…`
    }
    if (submitLabel) {
      return `听写输入（按 ${submitLabel} 判分进入下一句）…`
    }
    if (replayLabel) {
      return `听写输入（按 ${replayLabel} 重听）…`
    }
    return '听写输入…'
  }, [submitLabel, replayLabel])

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onSelect()
        }
      }}
      aria-current={isActive ? 'true' : undefined}
      className={cn(
        'group relative cursor-pointer rounded-ctl border-l-2 p-3 transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus',
        isActive
          ? 'border-l-accent bg-accent-soft/65'
          : 'border-l-transparent bg-surface-sunken/50 hover:bg-surface-sunken'
      )}
    >
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <span className="font-mono text-caption text-ink-3 tnum">#{line.seq}</span>
          <SpeakerBadge speaker={speaker} />
        </div>

        <div className="flex items-center gap-2">
          {!result && (
            <Button
              size="xs"
              variant={showClozeHint ? 'primary' : 'outline'}
              aria-pressed={showClozeHint}
              onClick={(e) => {
                e.stopPropagation()
                setShowClozeHint((v) => !v)
              }}
              title="显示实词首字母与词长轮廓提示，降低盲打门槛"
            >
              {showClozeHint ? '隐藏挖空提示' : '首字母提示'}
            </Button>
          )}
          {result && missedWords.length > 0 && (
            <Button
              size="xs"
              variant="outline"
              loading={addingWrongWords}
              disabled={addedWrongWords}
              onClick={(e) => void handleCollectMissedWords(e)}
            >
              {addedWrongWords ? '错词已入本' : `收错词入本 (${missedWords.length})`}
            </Button>
          )}
          {result && (
            <Badge tone={result.passed ? 'ok' : 'bad'} className="font-mono text-micro tnum">
              {result.passed ? '通过' : '未通过'} {Math.round(result.score * 100)}%
            </Badge>
          )}
          <IconButton
            label={replayLabel ? `重听本句 (${replayLabel})` : '重听本句'}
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

      {!result && showClozeHint && clozeHint && (
        <p
          lang="en"
          className="mb-2 rounded-ctl border border-dashed border-accent/35 bg-surface px-3 py-1.5 font-mono text-fine leading-relaxed text-ink-2"
        >
          {clozeHint}
        </p>
      )}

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
          value={draft}
          aria-label={`第 ${line.seq} 句听写输入`}
          placeholder={inputPlaceholder}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => {
            if (draft !== inputText) {
              onInputChange(draft)
            }
          }}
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
            onSubmit(draft)
          }}
          className="shrink-0"
        >
          判分
        </Button>
      </div>
    </div>
  )
})

export default DictationRow
