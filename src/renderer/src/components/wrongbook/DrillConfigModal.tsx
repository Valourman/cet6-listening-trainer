import { useEffect, useState } from 'react'
import type { DrillFilter, SectionCode } from '@shared/types/domain'
import { cn } from '../../lib/cn'
import { Button, CheckIcon, Dialog, InlineAlert, SectionLabel } from '../ui'

interface DrillConfigModalProps {
  isOpen: boolean
  onClose: () => void
  availableTags: string[]
  onStartDrill: (filter: DrillFilter) => Promise<boolean>
}

const COUNT_OPTIONS = [5, 10, 15, 20] as const
const SECTION_OPTIONS: { code: SectionCode; label: string }[] = [
  { code: 'A', label: 'Section A · 长对话 / 新闻' },
  { code: 'B', label: 'Section B · 听力篇章' },
  { code: 'C', label: 'Section C · 讲座讲话 / 篇章' }
]

export default function DrillConfigModal({
  isOpen,
  onClose,
  availableTags,
  onStartDrill
}: DrillConfigModalProps): React.JSX.Element {
  const [selectedTags, setSelectedTags] = useState<string[]>([])
  const [selectedSections, setSelectedSections] = useState<SectionCode[]>(['A', 'B', 'C'])
  const [count, setCount] = useState<number>(10)
  const [submitting, setSubmitting] = useState(false)
  const [emptyHint, setEmptyHint] = useState<string | null>(null)

  useEffect(() => {
    if (isOpen) {
      setEmptyHint(null)
    }
  }, [isOpen])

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
        setEmptyHint('当前筛选没有可练的错题，请尝试放宽题型或标签条件。')
      }
    } catch (e) {
      setEmptyHint(e instanceof Error ? e.message : '组卷失败，请重试')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog
      open={isOpen}
      onClose={() => {
        if (!submitting) onClose()
      }}
      lightDismiss={!submitting}
      size="md"
      title="自适应组卷"
      description="按错题标签与题型跨卷抽题，针对性复练巩固"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={submitting}>
            取消
          </Button>
          <Button variant="primary" onClick={() => void handleStart()} loading={submitting}>
            {submitting ? '正在组卷…' : '开始练习'}
          </Button>
        </>
      }
    >
      <div className="space-y-5 text-body">
        {/* 01 · 训练题量 */}
        <section>
          <SectionLabel index="01" className="mb-2.5">
            训练题量
          </SectionLabel>
          <div className="grid grid-cols-4 gap-2">
            {COUNT_OPTIONS.map((num) => {
              const active = count === num
              return (
                <button
                  key={num}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setCount(num)
                    setEmptyHint(null)
                  }}
                  className={cn(
                    'tnum min-h-9 rounded-ctl border py-2 text-center font-mono text-fine font-medium transition-colors',
                    active
                      ? 'border-accent bg-accent-soft text-accent'
                      : 'border-line bg-surface-sunken text-ink-3 hover:border-line-strong hover:text-ink'
                  )}
                >
                  {num} 题
                </button>
              )
            })}
          </div>
        </section>

        {/* 02 · 题型范围 */}
        <section>
          <SectionLabel index="02" className="mb-2.5">
            题型范围（可多选，至少保留一项）
          </SectionLabel>
          <div className="space-y-1.5">
            {SECTION_OPTIONS.map(({ code, label }) => {
              const checked = selectedSections.includes(code)
              return (
                <button
                  key={code}
                  type="button"
                  aria-pressed={checked}
                  onClick={() => toggleSection(code)}
                  className={cn(
                    'flex min-h-10 w-full items-center justify-between rounded-ctl border px-3 py-2 text-left text-fine transition-colors',
                    checked
                      ? 'border-accent/40 bg-accent-soft text-ink'
                      : 'border-line bg-surface-sunken text-ink-3 hover:border-line-strong hover:text-ink'
                  )}
                >
                  <span>{label}</span>
                  <span
                    aria-hidden="true"
                    className={cn(
                      'flex h-4 w-4 shrink-0 items-center justify-center rounded-xs border transition-colors',
                      checked
                        ? 'border-accent bg-accent text-accent-ink'
                        : 'border-line-strong bg-surface'
                    )}
                  >
                    {checked && <CheckIcon size="xs" />}
                  </span>
                </button>
              )
            })}
          </div>
        </section>

        {/* 03 · 错因标签筛选 */}
        <section>
          <SectionLabel
            index="03"
            className="mb-2.5"
            aside={
              selectedTags.length > 0 ? (
                <button
                  type="button"
                  onClick={() => setSelectedTags([])}
                  className="text-caption font-medium text-accent hover:underline"
                >
                  清空筛选（不限）
                </button>
              ) : undefined
            }
          >
            错因标签筛选
          </SectionLabel>

          {availableTags.length === 0 ? (
            <p className="text-fine text-ink-3">错题本中暂无可用标签，将抽取任意错题。</p>
          ) : (
            <div className="flex max-h-36 flex-wrap gap-1.5 overflow-y-auto py-0.5">
              {availableTags.map((tag) => {
                const active = selectedTags.includes(tag)
                return (
                  <button
                    key={tag}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggleTag(tag)}
                    className={cn(
                      'inline-flex min-h-7 items-center rounded-pill border px-2.5 text-fine transition-colors',
                      active
                        ? 'border-accent bg-accent font-medium text-accent-ink'
                        : 'border-line bg-surface-sunken text-ink-3 hover:border-line-strong hover:text-ink'
                    )}
                  >
                    {tag}
                  </button>
                )
              })}
            </div>
          )}
          <p className="mt-1.5 text-caption text-ink-3">未选择任何标签时默认包含全部错题。</p>
        </section>

        {emptyHint && <InlineAlert tone="warn">{emptyHint}</InlineAlert>}
      </div>
    </Dialog>
  )
}
