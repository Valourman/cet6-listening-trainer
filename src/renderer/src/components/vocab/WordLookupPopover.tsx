import { useEffect, useRef, useState } from 'react'
import type { VocabLookupResult } from '@shared/types/domain'
import { call } from '../../lib/ipc'
import { Badge, Button, Spinner } from '../ui'

interface WordLookupPopoverProps {
  word: string
  x: number
  y: number
  onClose: () => void
  sourceQuestionId?: number | null
}

export default function WordLookupPopover({
  word,
  x,
  y,
  onClose,
  sourceQuestionId
}: WordLookupPopoverProps): React.JSX.Element {
  const [loading, setLoading] = useState(true)
  const [result, setResult] = useState<VocabLookupResult | null>(null)
  const [adding, setAdding] = useState(false)
  const [added, setAdded] = useState(false)
  const [customDef, setCustomDef] = useState('')
  const closeTimerRef = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current)
        closeTimerRef.current = null
      }
    }
  }, [])

  useEffect(() => {
    let active = true
    setLoading(true)
    setAdded(false)
    call(() => window.api.vocab.lookup(word))
      .then((res) => {
        if (!active) return
        setResult(res)
        setCustomDef(res.definition || '')
      })
      .catch((err) => {
        console.error('查词失败', err)
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [word])

  const handlePronounce = (): void => {
    try {
      const u = new SpeechSynthesisUtterance(word)
      u.lang = 'en-US'
      window.speechSynthesis.speak(u)
    } catch {
      // 忽略语音不可用
    }
  }

  const handleAddToVocab = async (): Promise<void> => {
    if (!word) return
    setAdding(true)
    try {
      await call(() =>
        window.api.vocab.add({
          word,
          definition: customDef || result?.definition || '暂无释义',
          phonetic: result?.phonetic,
          sourceQuestionId
        })
      )
      setAdded(true)
      if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current)
      closeTimerRef.current = window.setTimeout(() => {
        closeTimerRef.current = null
        onClose()
      }, 1200)
    } catch (err) {
      alert(`加入生词本失败：${err instanceof Error ? err.message : String(err)}`)
    } finally {
      setAdding(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 overflow-hidden" onClick={onClose}>
      <div
        className="absolute w-72 rounded-card border border-line bg-surface p-4 shadow-float animate-fade-in text-ink"
        style={{
          top: Math.min(y + 12, window.innerHeight - 200),
          left: Math.max(16, Math.min(x - 144, window.innerWidth - 300))
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-line pb-2.5">
          <div className="flex items-center gap-2">
            <span className="text-[16px] font-semibold tracking-tight text-ink">
              {result?.word || word}
            </span>
            <button
              type="button"
              onClick={handlePronounce}
              className="text-ink-3 hover:text-brand-600 transition-colors p-0.5"
              title="朗读发音"
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              >
                <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
              </svg>
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="text-ink-4 hover:text-ink-2 p-1 text-[13px]"
          >
            ✕
          </button>
        </div>

        <div className="mt-3 min-h-[48px]">
          {loading ? (
            <div className="flex items-center justify-center py-3 text-[12px] text-ink-3 gap-1.5">
              <Spinner />
              正在查询六级词典…
            </div>
          ) : result?.found ? (
            <div className="text-[13px] leading-relaxed text-ink-2 whitespace-pre-wrap">
              {result.definition}
            </div>
          ) : (
            <div className="space-y-2">
              <p className="text-[12px] text-ink-4">词典中暂未收录该词，可手动输入释义：</p>
              <input
                type="text"
                value={customDef}
                onChange={(e) => setCustomDef(e.target.value)}
                placeholder="例如：n. 概念；想法"
                className="w-full rounded-ctl border border-line bg-canvas px-2.5 py-1.5 text-[12px] text-ink focus:border-brand-500 focus:outline-none"
              />
            </div>
          )}
        </div>

        <div className="mt-3.5 flex items-center justify-between border-t border-line pt-2.5">
          {added ? (
            <Badge tone="ok">已存入生词本</Badge>
          ) : (
            <Button
              variant="primary"
              size="sm"
              onClick={handleAddToVocab}
              disabled={loading || adding}
              className="w-full"
            >
              {adding ? (
                <span className="flex items-center gap-1.5">
                  <Spinner /> 正在存入…
                </span>
              ) : (
                '一键加入生词本'
              )}
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}
