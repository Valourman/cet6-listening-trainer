import { useState } from 'react'
import type { DrillFilter, SectionCode } from '@shared/types/domain'
import { cn } from '../../lib/cn'
import { Button } from '../ui'

interface DrillConfigModalProps {
  isOpen: boolean
  onClose: () => void
  availableTags: string[]
  onStartDrill: (filter: DrillFilter) => Promise<boolean>
}

const COUNT_OPTIONS = [5, 10, 15, 20] as const
const SECTION_OPTIONS: { code: SectionCode; label: string }[] = [
  { code: 'A', label: 'Section A (短新闻 / 长对话)' },
  { code: 'B', label: 'Section B (长对话 / 篇章)' },
  { code: 'C', label: 'Section C (篇章 / 讲座讲话)' }
]

export default function DrillConfigModal({
  isOpen,
  onClose,
  availableTags,
  onStartDrill
}: DrillConfigModalProps): React.JSX.Element | null {
  const [selectedTags, setSelectedTags] = useState<string[]>([])
  const [selectedSections, setSelectedSections] = useState<SectionCode[]>(['A', 'B', 'C'])
  const [count, setCount] = useState<number>(10)
  const [submitting, setSubmitting] = useState(false)
  const [emptyHint, setEmptyHint] = useState<string | null>(null)

  if (!isOpen) return null

  const toggleTag = (tag: string): void => {
    setEmptyHint(null)
    setSelectedTags((prev) => (prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]))
  }

  const toggleSection = (code: SectionCode): void => {
    setEmptyHint(null)
    setSelectedSections((prev) => {
      if (prev.includes(code)) {
        if (prev.length === 1) return prev // 至少保留一个
        return prev.filter((s) => s !== code)
      }
      return [...prev, code]
    })
  }

  const handleStart = async (): Promise<void> => {
    setSubmitting(true)
    setEmptyHint(null)
    try {
      const filter: DrillFilter = {
        count,
        sections: selectedSections.length === 3 ? undefined : selectedSections,
        tags: selectedTags.length > 0 ? selectedTags : undefined
      }
      const hasQuestions = await onStartDrill(filter)
      if (!hasQuestions) {
        setEmptyHint('当前筛选没有可练的错题，试试放宽条件')
      }
    } catch (e) {
      setEmptyHint(e instanceof Error ? e.message : '组卷失败，请重试')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="drill-dialog-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-xs p-4 animate-fade-in"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-card border border-line bg-surface p-6 shadow-float"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-line pb-4">
          <div>
            <h2 id="drill-dialog-title" className="text-[17px] font-medium text-ink">
              自适应组卷
            </h2>
            <p className="mt-0.5 text-[12px] text-ink-3">
              按错题标签与题型跨卷抽题，针对性复练巩固
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-ink-3 hover:text-ink transition-colors p-1"
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <path d="M18 6L6 18M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="mt-5 space-y-4 text-[13px]">
          {/* 题量选择 */}
          <div>
            <label className="block font-medium text-ink-2 mb-2">训练题量</label>
            <div className="grid grid-cols-4 gap-2">
              {COUNT_OPTIONS.map((num) => {
                const active = count === num
                return (
                  <button
                    key={num}
                    type="button"
                    onClick={() => {
                      setCount(num)
                      setEmptyHint(null)
                    }}
                    className={cn(
                      'rounded-ctl border py-2 text-center font-medium transition-colors',
                      active
                        ? 'border-brand-500 bg-brand-50 text-brand-600'
                        : 'border-line bg-surface-sunken/60 text-ink-3 hover:text-ink hover:bg-surface'
                    )}
                  >
                    {num} 题
                  </button>
                )
              })}
            </div>
          </div>

          {/* Section 多选 */}
          <div>
            <label className="block font-medium text-ink-2 mb-2">题型范围（可多选）</label>
            <div className="space-y-1.5">
              {SECTION_OPTIONS.map(({ code, label }) => {
                const checked = selectedSections.includes(code)
                return (
                  <button
                    key={code}
                    type="button"
                    onClick={() => toggleSection(code)}
                    className={cn(
                      'flex w-full items-center justify-between rounded-ctl border px-3 py-2 text-left transition-colors',
                      checked
                        ? 'border-brand-300 bg-brand-50/50 text-ink'
                        : 'border-line bg-surface-sunken/40 text-ink-3 hover:bg-surface'
                    )}
                  >
                    <span>{label}</span>
                    <span
                      className={cn(
                        'flex h-4 w-4 items-center justify-center rounded border text-[11px]',
                        checked
                          ? 'border-brand-600 bg-brand-600 text-white'
                          : 'border-line bg-surface'
                      )}
                    >
                      {checked && '✓'}
                    </span>
                  </button>
                )
              })}
            </div>
          </div>

          {/* 标签过滤 */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="font-medium text-ink-2">错因标签筛选</label>
              {selectedTags.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedTags([])}
                  className="text-[11px] text-brand-600 hover:underline"
                >
                  清空筛选（不限）
                </button>
              )}
            </div>
            {availableTags.length === 0 ? (
              <p className="text-[12px] text-ink-4">错题本中暂无可用标签，将抽取任意错题。</p>
            ) : (
              <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto p-1">
                {availableTags.map((tag) => {
                  const active = selectedTags.includes(tag)
                  return (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => toggleTag(tag)}
                      className={cn(
                        'rounded-full px-2.5 py-1 text-[12px] transition-colors',
                        active
                          ? 'bg-brand-600 font-medium text-white shadow-xs'
                          : 'bg-surface-sunken text-ink-3 hover:bg-line/60 hover:text-ink'
                      )}
                    >
                      {tag}
                    </button>
                  )
                })}
              </div>
            )}
            <p className="mt-1 text-[11px] text-ink-4">未选择任何标签时默认包含全部错题。</p>
          </div>
        </div>

        {emptyHint && (
          <div className="mt-4 rounded-ctl bg-warn-soft/80 border border-warn/30 px-3 py-2 text-[12px] text-warn">
            {emptyHint}
          </div>
        )}

        <div className="mt-6 flex items-center justify-end gap-3 border-t border-line pt-4">
          <Button variant="ghost" onClick={onClose} disabled={submitting}>
            取消
          </Button>
          <Button variant="primary" onClick={handleStart} disabled={submitting}>
            {submitting ? '正在组卷…' : '开始练习'}
          </Button>
        </div>
      </div>
    </div>
  )
}
