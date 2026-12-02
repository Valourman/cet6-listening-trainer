import { useEffect, useMemo, useRef, useState } from 'react'
import type { WordbookWordCard } from '@shared/types/domain'
import { cn } from '../../lib/cn'
import {
  getEffectiveShortcutLabel,
  isImeComposing,
  isShortcutRecording,
  matchesShortcut
} from '../../lib/shortcuts'
import { useSettingsStore } from '../../stores/settings.store'
import { Badge, Button, Kbd } from '../ui'
import { speakUSWord } from '../../lib/pronounce'
import { USPronounceButton } from './PronounceControls'

interface SpellingTrainerProps {
  card: WordbookWordCard
  submitting: boolean
  onComplete: (rating: number) => void
  onMarkFamiliar: () => void
}

function maskTargetInSentence(sentence: string, target: string): string {
  const escaped = target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return sentence.replace(new RegExp(`\\b${escaped}[a-z]*\\b`, 'gi'), '________')
}

export default function SpellingTrainer({
  card,
  submitting,
  onComplete,
  onMarkFamiliar
}: SpellingTrainerProps): React.JSX.Element {
  const customShortcuts = useSettingsStore((s) => s.customShortcuts)
  const replayLabel = getEffectiveShortcutLabel('vocab.spellingReplay', customShortcuts, '')
  const spellingPlaceholder = replayLabel
    ? `在此盲打拼写单词（${replayLabel} 重播美音 · Enter 继续）…`
    : '在此盲打拼写单词（Enter 继续）…'
  const [typed, setTyped] = useState('')
  const [mistakeCount, setMistakeCount] = useState(0)
  const [revealed, setRevealed] = useState(false)
  const [showHint, setShowHint] = useState(false)
  const [solved, setSolved] = useState(false)
  const inputRef = useRef<HTMLInputElement | null>(null)

  const target = card.word.trim()
  const normalizedTarget = target.toLowerCase()

  useEffect(() => {
    setTyped('')
    setMistakeCount(0)
    setRevealed(false)
    setShowHint(false)
    setSolved(false)
    const timer = window.setTimeout(() => inputRef.current?.focus(), 60)
    return () => window.clearTimeout(timer)
  }, [card.word, target])

  const isMatchedExact = typed.toLowerCase() === normalizedTarget
  const hasMismatch = useMemo(() => {
    const t = typed.toLowerCase()
    return t.length > 0 && !normalizedTarget.startsWith(t)
  }, [typed, normalizedTarget])

  const handleInputChange = (val: string): void => {
    if (solved || submitting) return
    // 如果刚刚引入新错误字符，累计错误次数
    const nextLower = val.toLowerCase()
    const prevLower = typed.toLowerCase()
    if (nextLower.length > prevLower.length && !normalizedTarget.startsWith(nextLower)) {
      setMistakeCount((c) => c + 1)
    }
    setTyped(val)

    if (nextLower === normalizedTarget) {
      setSolved(true)
    }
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

  const maskedExample = useMemo(
    () => (card.exampleEn ? maskTargetInSentence(card.exampleEn, target) : null),
    [card.exampleEn, target]
  )

  return (
    <div className="flex flex-1 flex-col justify-between space-y-6 text-center">
      {/* 顶部发音与提示区 */}
      <div className="space-y-3 pt-2">
        <div className="flex items-center justify-center gap-2">
          <Badge tone="brand">听音拼写</Badge>
          {card.examFreq > 0 && (
            <Badge tone="neutral" className="tnum">
              真题高频 {card.examFreq} 次
            </Badge>
          )}
          {card.phonetic && (
            <span className="font-mono text-body text-ink-3">{card.phonetic}</span>
          )}
          <USPronounceButton word={target} shortcutHint={replayLabel || undefined} />
        </div>

        <p className="mx-auto max-w-xl text-heading font-semibold text-ink">{card.definition}</p>

        {maskedExample && (
          <div className="mx-auto max-w-xl rounded-ctl border border-line bg-surface-sunken/70 px-3.5 py-2.5 text-left">
            <p lang="en" className="font-serif text-fine leading-relaxed text-ink-2">
              {solved ? card.exampleEn : maskedExample}
            </p>
            {card.exampleZh && (
              <p className="mt-1 text-caption text-ink-3">{card.exampleZh}</p>
            )}
          </div>
        )}
      </div>

      {/* 逐字母实时对比槽位（Qwerty Learner 体验） */}
      <div className="space-y-4">
        <div
          onClick={() => inputRef.current?.focus()}
          className="mx-auto flex max-w-2xl flex-wrap items-center justify-center gap-1 rounded-ctl border border-line bg-canvas px-4 py-4 cursor-text"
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
            onChange={(e) => handleInputChange(e.target.value)}
            onKeyDown={(e) => {
              if (isShortcutRecording() || isImeComposing(e.nativeEvent)) return
              if (
                matchesShortcut(
                  e.nativeEvent,
                  'vocab.spellingReplay',
                  useSettingsStore.getState().customShortcuts
                )
              ) {
                e.preventDefault()
                speakUSWord(target)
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
            aria-label="拼写输入框"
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
        <div className="flex items-center gap-2">
          <Button size="sm" variant="ghost" onClick={() => setShowHint((v) => !v)}>
            {showHint ? '隐藏首字母' : '提示首字母'}
          </Button>
          {!solved && (
            <Button size="sm" variant="ghost" onClick={handleReveal}>
              看答案
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={onMarkFamiliar} disabled={submitting}>
            太简单 · 标熟跳过
          </Button>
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
