import type { TranscriptLine } from '@shared/types/domain'
import type { DictationResult } from '../../lib/dictation'
import { Badge, Button, Card } from '../ui'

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

  return (
    <Card flush className="my-3 border-brand-200 bg-brand-50/40 p-4">
      <div className="flex items-center justify-between gap-3 border-b border-line/60 pb-3">
        <div className="flex items-center gap-2">
          <Badge tone="brand">Section {sectionCode} 听写小结</Badge>
          <span className="text-[13px] font-medium text-ink">{sectionTitle}</span>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="text-ink-4 hover:text-ink-2 text-[12px]"
          >
            收起
          </button>
        )}
      </div>

      <div className="mt-3 flex items-center gap-6 text-[13px]">
        <div>
          <span className="text-ink-4 text-[12px]">完成句数：</span>
          <span className="font-semibold text-ink ml-1">{totalSentences} 句</span>
        </div>
        <div>
          <span className="text-ink-4 text-[12px]">通过率：</span>
          <span className={`font-semibold ml-1 ${passRate >= 80 ? 'text-good' : 'text-warn'}`}>
            {passRate}% ({passedCount}/{totalSentences})
          </span>
        </div>
      </div>

      {isAllPassed ? (
        <div className="mt-3 rounded-ctl bg-good-soft/40 p-3 text-[12px] font-medium text-good">
          太棒了！本 Section 所有句子均顺利通过听写！
        </div>
      ) : (
        <div className="mt-3">
          <div className="text-[12px] font-medium text-ink-3 mb-2">
            需巩固错句（{failedLines.length} 句）：
          </div>
          <ul className="space-y-2">
            {failedLines.map(({ line, result, inputText }) => (
              <li
                key={line.id}
                className="flex items-start justify-between gap-3 rounded-ctl border border-line bg-surface p-2.5 text-[12px]"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 mb-1">
                    <span className="font-mono text-ink-4">#{line.seq}</span>
                    <Badge tone="bad" className="text-[10px]">
                      得分 {Math.round(result.score * 100)}%
                    </Badge>
                  </div>
                  <div className="text-ink font-medium leading-relaxed">{line.textEn}</div>
                  <div className="text-ink-3 mt-1 text-[11px]">
                    输入：
                    <span className="line-through text-bad/80">{inputText || '（未输入）'}</span>
                  </div>
                </div>

                <Button
                  size="sm"
                  variant="subtle"
                  onClick={() => onJumpToLine(line)}
                  className="shrink-0 text-[11px]"
                >
                  跳回该句重听
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  )
}
