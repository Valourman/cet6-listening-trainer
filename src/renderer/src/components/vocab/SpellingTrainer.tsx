import { useEffect, useMemo, useRef, useState } from 'react'
import type { WordbookWordCard } from '@shared/types/domain'
import { cn } from '../../lib/cn'
import { speakWord } from '../../lib/pronounce'
import {
  getEffectiveShortcutLabel,
  hasOpenModal,
  hasOpenPopover,
  isImeComposing,
  isShortcutRecording,
  matchesShortcut
} from '../../lib/shortcuts'
import { useSettingsStore } from '../../stores/settings.store'
import { Badge, Button, InlineAlert, Kbd } from '../ui'
import { SentencePronounceButton, USPronounceButton } from './PronounceControls'

interface SpellingTrainerProps {
  card: WordbookWordCard
  submitting: boolean
  variant?: 'spelling' | 'cloze'
  onComplete: (rating: number) => void
  onMarkFamiliar?: () => void
}

interface SentenceSegment {
  type: 'text' | 'blank'
  content: string
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function buildClozeSegments(sentence: string, target: string): {
  segments: SentenceSegment[]
  hasBlank: boolean
} {
  const cleanTarget = target.trim()
  if (!cleanTarget) {
    return { segments: [{ type: 'text', content: sentence }], hasBlank: false }
  }

  const exactEscaped = escapeRegExp(cleanTarget)
  let regex = new RegExp(`\\b${exactEscaped}[a-z]*\\b`, 'gi')
  let matches = Array.from(sentence.matchAll(regex))

  if (matches.length === 0 && cleanTarget.length >= 5 && !cleanTarget.includes(' ')) {
    const stem = escapeRegExp(cleanTarget.slice(0, Math.max(4, cleanTarget.length - 2)))
    regex = new RegExp(`\\b${stem}[a-z]*\\b`, 'gi')
    matches = Array.from(sentence.matchAll(regex))
  }

  if (matches.length === 0) {
    return { segments: [{ type: 'text', content: sentence }], hasBlank: false }
  }

  const segments: SentenceSegment[] = []
  let cursor = 0
  for (const match of matches) {
    const matchIndex = match.index ?? 0
    if (matchIndex > cursor) {
      segments.push({ type: 'text', content: sentence.slice(cursor, matchIndex) })
    }
    segments.push({ type: 'blank', content: match[0] })
    cursor = matchIndex + match[0].length
  }
  if (cursor < sentence.length) {
    segments.push({ type: 'text', content: sentence.slice(cursor) })
  }

  return { segments, hasBlank: true }
}

export default function SpellingTrainer({
  card,
  submitting,
  variant = 'spelling',
  onComplete,
  onMarkFamiliar
}: SpellingTrainerProps): React.JSX.Element {
  const customShortcuts = useSettingsStore((s) => s.customShortcuts)
  const replayLabel = getEffectiveShortcutLabel('vocab.spellingReplay', customShortcuts, '')
  const target = card.word.trim()
  const normalizedTarget = target.toLowerCase()
  const hasExample = Boolean(card.exampleEn && card.exampleEn.trim().length > 0)
  const isCloze = variant === 'cloze'
  const isClozeFallback = isCloze && !hasExample

  const spellingPlaceholder = replayLabel
    ? `在此拼写单词（${replayLabel} 重播发音 · Enter 继续）…`
    : '在此拼写单词（Enter 继续）…'

  const [typed, setTyped] = useState('')
  const [mistakeCount, setMistakeCount] = useState(0)
  const [revealed, setRevealed] = useState(false)
  const [showHint, setShowHint] = useState(false)
  const [solved, setSolved] = useState(false)

  const inputRef = useRef<HTMLInputElement | null>(null)
  const focusTimerRef = useRef<number | null>(null)
  const composingRef = useRef(false)

  useEffect(() => {
    setTyped('')
    setMistakeCount(0)
    setRevealed(false)
    setShowHint(false)
    setSolved(false)
    composingRef.current = false

    if (focusTimerRef.current !== null) {
      window.clearTimeout(focusTimerRef.current)
    }
    focusTimerRef.current = window.setTimeout(() => {
      focusTimerRef.current = null
      if (!hasOpenModal() && !hasOpenPopover()) {
        inputRef.current?.focus()
      }
    }, 60)

    return () => {
      if (focusTimerRef.current !== null) {
        window.clearTimeout(focusTimerRef.current)
        focusTimerRef.current = null
      }
    }
  }, [card.word, target, variant])

  const isMatchedExact = typed.toLowerCase() === normalizedTarget
  const hasMismatch = useMemo(() => {
    const t = typed.toLowerCase()
    return t.length > 0 && !normalizedTarget.startsWith(t)
  }, [typed, normalizedTarget])

  const applyTypedValue = (val: string, prevVal: string): void => {
    const nextLower = val.toLowerCase()
    const prevLower = prevVal.toLowerCase()
    if (nextLower.length > prevLower.length && !normalizedTarget.startsWith(nextLower)) {
      setMistakeCount((c) => c + 1)
    }
    setTyped(val)
    if (nextLower === normalizedTarget) {
      setSolved(true)
    }
  }

  const handleInputChange = (val: string): void => {
    if (solved || submitting) return
    if (composingRef.current) {
      setTyped(val)
      return
    }
    applyTypedValue(val, typed)
  }

  const handleConfirmNext = (): void => {
    if (submitting) return
    if (revealed) {
      onComplete(1)
      return
    }
    if (mistakeCount === 0 && !showHint) {
      onComplete(5)
    } else if (mistakeCount <= 2) {
      onComplete(4)
    } else {
      onComplete(3)
    }
  }

  const handleReveal = (): void => {
    setRevealed(true)
    setTyped(target)
    setSolved(true)
    requestAnimationFrame(() => inputRef.current?.focus())
  }

  const clozeData = useMemo(
    () => (hasExample && card.exampleEn ? buildClozeSegments(card.exampleEn, target) : null),
    [hasExample, card.exampleEn, target]
  )

  const renderClozeSentence = (prominent: boolean): React.JSX.Element | null => {
    if (!hasExample || !card.exampleEn || !clozeData) return null

    return (
      <div
        className={cn(
          'mx-auto max-w-2xl rounded-ctl border border-line bg-surface-sunken/70 text-left',
          prominent ? 'border-accent/25 px-5 py-4' : 'px-3.5 py-2.5'
        )}
      >
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <span className="font-mono text-micro uppercase tracking-wider text-accent">
            {prominent ? '真题语境挖空' : '真题原句语境'}
          </span>
          <div className="flex items-center gap-2">
            {card.sourcePaper && (
              <span className="text-micro text-ink-3">{card.sourcePaper}</span>
            )}
            <SentencePronounceButton sentence={card.exampleEn} />
          </div>
        </div>

        <p
          lang="en"
          className={cn(
            'font-serif leading-relaxed text-ink',
            prominent ? 'text-title font-medium' : 'text-fine text-ink-2'
          )}
        >
          {clozeData.hasBlank
            ? clozeData.segments.map((seg, i) => {
                if (seg.type === 'text') {
                  return <span key={i}>{seg.content}</span>
                }
                if (solved) {
                  return (
                    <span
                      key={i}
                      className="mx-0.5 inline-block rounded-xs bg-ok-soft px-1.5 py-0.5 font-semibold text-ok"
                    >
                      {seg.content}
                    </span>
                  )
                }
                const letterHint = typed.trim()
                  ? typed.trim()
                  : `${'_'.repeat(Math.min(10, Math.max(5, target.length)))}`
                return (
                  <span
                    key={i}
                    aria-label="挖空目标词槽位"
                    className={cn(
                      'mx-1 inline-flex min-w-20 items-center justify-center rounded-xs border-b-2 px-2 py-0.5 font-mono text-body font-semibold',
                      hasMismatch
                        ? 'border-bad bg-bad-soft/60 text-bad'
                        : 'border-accent bg-accent-soft/60 text-accent'
                    )}
                  >
                    {letterHint}
                  </span>
                )
              })
            : solved
              ? card.exampleEn
              : '（当前例句未匹配到精确词形，请结合译文与释义完成拼写）'}
        </p>

        {card.exampleZh && (
          <p className={cn('mt-2 text-ink-3', prominent ? 'text-body' : 'text-caption')}>
            {card.exampleZh}
          </p>
        )}
      </div>
    )
  }

  return (
    <div className="flex flex-1 flex-col justify-between space-y-6 text-center">
      {/* 顶部模式与发音提示区 */}
      <div className="space-y-3 pt-2">
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Badge tone="brand">{isCloze ? '语境填空' : '拼写默写'}</Badge>
          {card.examFreq > 0 && (
            <Badge tone="neutral" className="tnum">
              真题高频 {card.examFreq} 次
            </Badge>
          )}
          {card.pos && card.pos !== 'other' && <Badge tone="neutral">{card.pos}</Badge>}
          {card.phonetic && (!isCloze || solved) && (
            <span className="font-mono text-body text-ink-3">{card.phonetic}</span>
          )}
          <USPronounceButton word={target} shortcutHint={replayLabel || undefined} />
        </div>

        {isCloze ? (
          <div className="space-y-3">
            {isClozeFallback ? (
              <div className="mx-auto max-w-xl space-y-3">
                <InlineAlert tone="warn" className="text-left">
                  该词条暂无真题例句，已自动回退为释义拼写模式。
                </InlineAlert>
                <p className="text-heading font-semibold text-ink">{card.definition}</p>
              </div>
            ) : (
              <>
                {renderClozeSentence(true)}
                <p className="mx-auto max-w-xl text-body text-ink-2">
                  <span className="mr-1.5 text-caption font-medium text-ink-3">词义辅助</span>
                  <span className="font-medium text-ink">{card.definition}</span>
                </p>
              </>
            )}
          </div>
        ) : (
          <>
            <p className="mx-auto max-w-xl text-heading font-semibold text-ink">{card.definition}</p>
            {renderClozeSentence(false)}
          </>
        )}
      </div>

      {/* 逐字母实时对比槽位 */}
      <div className="space-y-4">
        <div
          onClick={() => inputRef.current?.focus()}
          className="mx-auto flex max-w-2xl cursor-text flex-wrap items-center justify-center gap-1 rounded-ctl border border-line bg-canvas px-4 py-4"
        >
          {target.split('').map((ch, idx) => {
            const typedCh = typed[idx]
            const isSpace = ch === ' '
            if (isSpace) {
              return (
                <span
                  key={idx}
                  className="mx-1 inline-block h-8 w-3 border-b-2 border-dashed border-line-strong"
                />
              )
            }
            const hasTyped = typedCh !== undefined
            const isCorrectChar = hasTyped && typedCh.toLowerCase() === ch.toLowerCase()
            const isWrongChar = hasTyped && !isCorrectChar

            return (
              <span
                key={idx}
                className={cn(
                  'inline-flex h-11 min-w-8 items-center justify-center border-b-2 px-1 font-mono text-heading font-bold transition-colors',
                  isCorrectChar && 'border-ok text-ok',
                  isWrongChar && 'border-bad bg-bad-soft/60 text-bad',
                  !hasTyped && 'border-line-strong text-ink-4'
                )}
              >
                {hasTyped ? typedCh : showHint && idx === 0 ? ch : ''}
              </span>
            )
          })}
        </div>

        <div className="mx-auto max-w-md">
          <input
            ref={inputRef}
            type="text"
            value={typed}
            onCompositionStart={() => {
              composingRef.current = true
            }}
            onCompositionEnd={(e) => {
              composingRef.current = false
              if (!solved && !submitting) {
                applyTypedValue(e.currentTarget.value, '')
              }
            }}
            onChange={(e) => handleInputChange(e.target.value)}
            onKeyDown={(e) => {
              if (
                isShortcutRecording() ||
                isImeComposing(e.nativeEvent) ||
                composingRef.current ||
                hasOpenModal() ||
                hasOpenPopover()
              ) {
                return
              }
              if (
                matchesShortcut(
                  e.nativeEvent,
                  'vocab.spellingReplay',
                  useSettingsStore.getState().customShortcuts
                )
              ) {
                e.preventDefault()
                speakWord(target)
                return
              }
              if (e.key === 'Enter' && (isMatchedExact || revealed)) {
                e.preventDefault()
                handleConfirmNext()
              }
            }}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            aria-label={isCloze ? '语境填空拼写输入框' : '拼写输入框'}
            placeholder={spellingPlaceholder}
            className={cn(
              'w-full rounded-ctl border bg-surface px-4 py-2.5 text-center font-mono text-body text-ink outline-none transition-colors focus-visible:ring-2 focus-visible:ring-focus/25',
              hasMismatch
                ? 'border-bad focus:border-bad'
                : isMatchedExact
                  ? 'border-ok focus:border-ok'
                  : 'border-line focus:border-accent'
            )}
          />
          {hasMismatch && (
            <p className="mt-1.5 text-caption text-bad">字母拼写有误，请退格修正或点击提示</p>
          )}
          {isMatchedExact && !revealed && (
            <p className="mt-1.5 text-caption font-medium text-ok">
              拼写正确！按 <Kbd>Enter</Kbd> 进入下一个
            </p>
          )}
        </div>
      </div>

      {/* 底部控制栏 */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4">
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="ghost" onClick={() => setShowHint((v) => !v)}>
            {showHint ? '隐藏首字母' : '提示首字母'}
          </Button>
          {!solved && (
            <Button size="sm" variant="ghost" onClick={handleReveal}>
              看答案
            </Button>
          )}
          {onMarkFamiliar && (
            <Button size="sm" variant="ghost" onClick={onMarkFamiliar} disabled={submitting}>
              太简单 · 标熟跳过
            </Button>
          )}
        </div>

        <Button
          size="sm"
          variant="primary"
          disabled={!isMatchedExact && !revealed}
          loading={submitting}
          onClick={handleConfirmNext}
        >
          {revealed ? '记入错词并继续' : '下一词 (Enter)'}
        </Button>
      </div>
    </div>
  )
}
