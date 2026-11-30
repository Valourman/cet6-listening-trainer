import { useEffect, useMemo, useState } from 'react'
import type { TranscriptLine } from '@shared/types/domain'
import type { DictationResult } from '../../lib/dictation'
import { call } from '../../lib/ipc'
import { Badge, Button, toast } from '../ui'
import { cn } from '../../lib/cn'
import { extractMissedDictationWords } from './DictationRow'
import { resolveSpeaker } from './speaker'

interface FailedItem {
  line: TranscriptLine
  result: DictationResult
  inputText: string
}

interface DictationSectionSummaryProps {
  sectionCode: string
  sectionTitle: string
  totalSentences: number
  passedCount: number
  failedLines: FailedItem[]
  onJumpToLine: (line: TranscriptLine) => void
  onClose?: () => void
}

export default function DictationSectionSummary({
  sectionCode,
  sectionTitle,
  totalSentences,
  passedCount,
  failedLines,
  onJumpToLine,
  onClose
}: DictationSectionSummaryProps): React.JSX.Element {
  const passRate = totalSentences > 0 ? Math.round((passedCount / totalSentences) * 100) : 0
  const isAllPassed = failedLines.length === 0
  const [addingAll, setAddingAll] = useState(false)
  const [addedAll, setAddedAll] = useState(false)

  const missedPairs = useMemo(() => {
    const map = new Map<string, string>()
    for (const item of failedLines) {
      const { cleanText } = resolveSpeaker(item.line.speaker, item.line.textEn)
      for (const w of extractMissedDictationWords(item.result)) {
        if (!map.has(w)) map.set(w, cleanText)
      }
    }
    return Array.from(map.entries()).map(([word, context]) => ({ word, context }))
  }, [failedLines])

  const missedSignature = useMemo(
    () => missedPairs.map((p) => p.word).join('|'),
    [missedPairs]
  )

  useEffect(() => {
    setAddedAll(false)
  }, [missedSignature])

  const handleBatchAddMissed = async (): Promise<void> => {
    if (missedPairs.length === 0 || addingAll) return
    setAddingAll(true)
    try {
      const items = await Promise.all(
        missedPairs.map(async ({ word, context }) => {
          try {
            const hit = await call(() => window.api.vocab.lookup(word))
            return {
              word: hit.found ? hit.word : word,
              phonetic: hit.phonetic ?? null,
              definition: hit.definition || '听写错词',
              sourceContext: context
            }
          } catch {
            return { word, phonetic: null, definition: '听写错词', sourceContext: context }
          }
        })
      )
      const res = await call(() => window.api.vocab.addBatch(items))
      setAddedAll(true)
      toast.success(`已将 ${res.added} 个听写错词批量加入生词本`)
    } catch (e) {
      toast.error(`批量收录失败：${e instanceof Error ? e.message : String(e)}`)
    } finally {
      setAddingAll(false)
    }
  }

  return (
    <div className="my-3 rounded-ctl border border-line-strong bg-surface-sunken p-4">
      <div className="flex items-center justify-between gap-3 border-b border-line pb-3">
        <div className="flex items-center gap-2">
          <Badge tone="brand">Section {sectionCode} 听写小结</Badge>
          <span className="text-body font-medium text-ink">{sectionTitle}</span>
        </div>
        {onClose && (
          <Button variant="ghost" size="sm" onClick={onClose}>
            收起
          </Button>
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-6 text-body">
        <div>
          <span className="text-fine text-ink-3">完成句数：</span>
          <span className="ml-1 font-mono font-semibold text-ink tnum">{totalSentences} 句</span>
        </div>
        <div>
          <span className="text-fine text-ink-3">通过率：</span>
          <span
            className={cn(
              'ml-1 font-mono font-semibold tnum',
              passRate >= 80 ? 'text-ok' : 'text-warn'
            )}
          >
            {passRate}% ({passedCount}/{totalSentences})
          </span>
        </div>
      </div>

      {isAllPassed ? (
        <div className="mt-3 rounded-ctl border border-ok/30 bg-ok-soft p-3 text-fine font-medium text-ok">
          本 Section 所有句子均顺利通过听写。
        </div>
      ) : (
        <div className="mt-3">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className="text-fine font-medium text-ink-2">
              需巩固错句（{failedLines.length} 句）：
            </span>
            {missedPairs.length > 0 && (
              <Button
                size="xs"
                variant="outline"
                loading={addingAll}
                disabled={addedAll}
                onClick={() => void handleBatchAddMissed()}
              >
                {addedAll
                  ? '本节错词已全部入本'
                  : `一键收集 ${missedPairs.length} 个听写错词入生词本`}
              </Button>
            )}
          </div>
          <ul className="space-y-2">
            {failedLines.map(({ line, result, inputText }) => (
              <li
                key={line.id}
                className="flex items-start justify-between gap-3 rounded-ctl border border-line bg-surface p-3 text-fine"
              >
                <div className="min-w-0 flex-1">
                  <div className="mb-1 flex items-center gap-2">
                    <span className="font-mono text-caption text-ink-3 tnum">#{line.seq}</span>
                    <Badge tone="bad" className="font-mono text-micro tnum">
                      得分 {Math.round(result.score * 100)}%
                    </Badge>
                  </div>
                  <div lang="en" className="selectable font-medium leading-relaxed text-ink">
                    {line.textEn}
                  </div>
                  <div className="mt-1 text-caption text-ink-3">
                    输入：
                    <span className="selectable text-bad line-through">
                      {inputText || '（未输入）'}
                    </span>
                  </div>
                </div>

                <Button
                  size="sm"
                  variant="subtle"
                  onClick={() => onJumpToLine(line)}
                  className="shrink-0"
                >
                  跳回重听
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
