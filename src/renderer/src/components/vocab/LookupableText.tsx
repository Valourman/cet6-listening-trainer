import { memo, useMemo, useState } from 'react'
import { cn } from '../../lib/cn'
import WordLookupPopover, { type AnchorRect } from './WordLookupPopover'

const TOKEN_RE = /[A-Za-z]+(?:['’-][A-Za-z]+)*/g
const SELECTION_PHRASE_RE = /^[a-zA-Z][a-zA-Z'’\- ]{0,48}[a-zA-Z]$/

let lastLookupInteractionAt = 0

/** 标记刚发生过查词/划词交互，供外层选项容器防止误触选中答案 */
export function markWordLookupInteraction(): void {
  lastLookupInteractionAt = performance.now()
}

export function isRecentWordLookupInteraction(windowMs = 180): boolean {
  return performance.now() - lastLookupInteractionAt < windowMs
}

interface LookupableTextProps {
  text: string
  questionId?: number | null
  /** 模考模式下设为 true：退化为纯文本，禁用点词/划词与差异焦点词高亮 */
  disabled?: boolean
  clickLookup?: boolean
  focusWords?: string[]
  sharedWords?: string[]
  highlightFocus?: boolean
  className?: string
}

interface TextSegment {
  text: string
  isWord: boolean
  lower: string
}

function splitSegments(text: string): TextSegment[] {
  const segments: TextSegment[] = []
  let lastIndex = 0
  TOKEN_RE.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = TOKEN_RE.exec(text)) !== null) {
    if (match.index > lastIndex) {
      segments.push({ text: text.slice(lastIndex, match.index), isWord: false, lower: '' })
    }
    const wordText = match[0]
    segments.push({
      text: wordText,
      isWord: true,
      lower: wordText.toLowerCase().replace(/’/g, "'")
    })
    lastIndex = match.index + wordText.length
  }
  if (lastIndex < text.length) {
    segments.push({ text: text.slice(lastIndex), isWord: false, lower: '' })
  }
  return segments
}

function LookupableText({
  text,
  questionId = null,
  disabled = false,
  clickLookup = false,
  focusWords,
  sharedWords,
  highlightFocus = false,
  className
}: LookupableTextProps): React.JSX.Element {
  const [lookupTarget, setLookupTarget] = useState<{
    word: string
    anchorRect: AnchorRect
  } | null>(null)

  const focusSet = useMemo(
    () => (highlightFocus && !disabled && focusWords?.length ? new Set(focusWords) : null),
    [highlightFocus, disabled, focusWords]
  )
  const sharedSet = useMemo(
    () => (highlightFocus && !disabled && sharedWords?.length ? new Set(sharedWords) : null),
    [highlightFocus, disabled, sharedWords]
  )
  const segments = useMemo(() => splitSegments(text), [text])

  if (disabled) {
    return (
      <span lang="en" className={cn('selectable', className)}>
        {text}
      </span>
    )
  }

  const handleMouseUp = (): void => {
    const sel = window.getSelection()
    if (!sel || sel.isCollapsed) return
    const selected = sel.toString().trim().replace(/\s+/g, ' ')
    const wordCount = selected.split(' ').length
    if (wordCount > 4 || !SELECTION_PHRASE_RE.test(selected)) return
    try {
      const range = sel.getRangeAt(0)
      const rect = range.getBoundingClientRect()
      if (rect.width === 0 && rect.height === 0) return
      markWordLookupInteraction()
      setLookupTarget({
        word: selected,
        anchorRect: {
          left: rect.left,
          top: rect.top,
          width: rect.width,
          height: rect.height
        }
      })
    } catch {
      // ignore range errors
    }
  }

  const handleWordClick = (e: React.MouseEvent<HTMLSpanElement>, word: string): void => {
    if (!clickLookup) return
    const sel = window.getSelection()?.toString().trim()
    if (sel && sel.length > 0) return
    e.stopPropagation()
    markWordLookupInteraction()
    const rect = e.currentTarget.getBoundingClientRect()
    setLookupTarget({
      word,
      anchorRect: {
        left: rect.left,
        top: rect.top,
        width: rect.width,
        height: rect.height
      }
    })
  }

  return (
    <>
      <span
        lang="en"
        onMouseUp={handleMouseUp}
        className={cn('selectable', className)}
      >
        {segments.map((seg, idx) => {
          if (!seg.isWord) {
            return <span key={idx}>{seg.text}</span>
          }
          const isFocus = focusSet?.has(seg.lower) ?? false
          const isShared = !isFocus && (sharedSet?.has(seg.lower) ?? false)

          return (
            <span
              key={idx}
              onClick={clickLookup ? (e) => handleWordClick(e, seg.text) : undefined}
              title={clickLookup ? `点击查词：${seg.text}` : undefined}
              className={cn(
                clickLookup && 'cursor-help rounded-xs transition-colors hover:bg-accent-soft/60',
                isFocus &&
                  'rounded-xs bg-accent-soft/80 px-0.5 font-medium text-ink underline decoration-accent/55 decoration-dotted underline-offset-4',
                isShared && 'text-ink-3 opacity-70'
              )}
            >
              {seg.text}
            </span>
          )
        })}
      </span>

      {lookupTarget && (
        <WordLookupPopover
          key={`${lookupTarget.word}-${Math.round(lookupTarget.anchorRect.left)}-${Math.round(lookupTarget.anchorRect.top)}`}
          word={lookupTarget.word}
          anchorRect={lookupTarget.anchorRect}
          sourceQuestionId={questionId}
          sourceContext={text}
          onClose={() => setLookupTarget((curr) => (curr === lookupTarget ? null : curr))}
        />
      )}
    </>
  )
}

export default memo(LookupableText)
