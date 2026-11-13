import { useState } from 'react'
import { WRONGBOOK_PRESET_TAGS, type MasteredLevel, type WrongBookItem } from '@shared/types/domain'
import { cn } from '../../lib/cn'
import { Badge, Button, Card } from '../ui'
import AiExplanation from '../ai/AiExplanation'
import { Segmented, type SegmentedOption } from './Segmented'
import type { WrongBookPatchInput } from './m4-api'

const PRESET_TAGS: readonly string[] = WRONGBOOK_PRESET_TAGS

const LEVEL_OPTIONS: SegmentedOption<MasteredLevel>[] = [
  { label: '未掌握', value: 0 },
  { label: '模糊', value: 1 },
  { label: '已掌握', value: 2 }
]

/** ISO / SQLite 时间串 → 相对时间或 MM-DD。 */
function shortDate(iso: string): string {
  const t = Date.parse(iso)
  if (Number.isNaN(t)) return iso.slice(5, 10) || iso
  const diff = Date.now() - t
  const day = 86_400_000
  if (diff >= 0 && diff < day) return '今天'
  if (diff >= day && diff < 7 * day) return `${Math.floor(diff / day)} 天前`
  return new Date(t).toISOString().slice(5, 10)
}

export function WrongItemCard({
  item,
  expanded,
  collapsible,
  onToggle,
  onUpdate
}: {
  item: WrongBookItem
  expanded: boolean
  collapsible: boolean
  onToggle: () => void
  onUpdate: (questionId: number, patch: WrongBookPatchInput) => void
}): React.JSX.Element {
  const [showAnswer, setShowAnswer] = useState(false)
  const [editingNote, setEditingNote] = useState(false)
  const [noteDraft, setNoteDraft] = useState('')
  const [addingTag, setAddingTag] = useState(false)
  const [tagDraft, setTagDraft] = useState('')

  const customTags = item.tags.filter((t) => !PRESET_TAGS.includes(t))

  const update = (input: WrongBookPatchInput): void => onUpdate(item.questionId, input)

  /** 增量编辑一律用函数形式：从页面维护的最新乐观状态算，连点多个标签不会互相覆盖 */
  const toggleTag = (tag: string): void => {
    update((cur) => ({
      tags: cur.tags.includes(tag) ? cur.tags.filter((t) => t !== tag) : [...cur.tags, tag]
    }))
  }

  const removeTag = (tag: string): void => {
    update((cur) => ({ tags: cur.tags.filter((t) => t !== tag) }))
  }

  const commitTag = (): void => {
    const tag = tagDraft.trim()
    if (tag) {
      update((cur) => (cur.tags.includes(tag) ? {} : { tags: [...cur.tags, tag] }))
    }
    setTagDraft('')
    setAddingTag(false)
  }

  const startNote = (): void => {
    setNoteDraft(item.note ?? '')
    setEditingNote(true)
  }

  const commitNote = (): void => {
    setEditingNote(false)
    const next = noteDraft.trim()
    if (next !== (item.note ?? '')) update({ note: next === '' ? null : next })
  }

  // 已掌握默认折叠：只显示一行摘要，点击展开
  if (!expanded) {
    return (
      <Card className="p-3">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={false}
          className="flex w-full items-center gap-2 text-left"
        >
          <span className="tnum shrink-0 text-[12px] text-ink-3">#{item.qNo}</span>
          <span className="min-w-0 flex-1 truncate text-[12px] text-ink-2">{item.paperTitle}</span>
          <Badge tone="ok">已掌握</Badge>
          <svg
            viewBox="0 0 24 24"
            className="h-3.5 w-3.5 shrink-0 text-ink-4"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M9 6l6 6-6 6" />
          </svg>
        </button>
      </Card>
    )
  }

  return (
    <Card className="p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <span className="tnum text-[13px] font-medium text-ink">#{item.qNo}</span>
          <span className="truncate text-[12px] text-ink-2">{item.paperTitle}</span>
          <Badge>{item.section}</Badge>
          <span className="tnum text-[11px] text-ink-3">错 {item.wrongCount} 次</span>
          <span className="tnum text-[11px] text-ink-3">{shortDate(item.lastWrongAt)}</span>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {collapsible && (
            <button
              type="button"
              onClick={onToggle}
              title="收起"
              aria-label="收起"
              className="rounded-ctl p-1 text-ink-3 hover:bg-surface-sunken hover:text-ink"
            >
              <svg
                viewBox="0 0 24 24"
                className="h-3.5 w-3.5"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M6 9l6 6 6-6" />
              </svg>
            </button>
          )}
          <Segmented
            options={LEVEL_OPTIONS}
            value={item.mastered}
            onChange={(v) => update({ mastered: v })}
          />
        </div>
      </div>

      <div className="mt-3">
        <p
          className={cn(
            'selectable text-[13px] leading-relaxed',
            item.stem ? 'text-ink' : 'text-ink-3'
          )}
        >
          {item.stem ?? '本题题干在音频中朗读'}
        </p>
        <div className="mt-2 grid grid-cols-1 gap-x-5 gap-y-0.5 sm:grid-cols-2">
          {item.options.map((o) => {
            const isAnswer = showAnswer && o.label === item.answerLabel
            return (
              <div
                key={o.label}
                className={cn(
                  'flex items-baseline gap-1.5 rounded-ctl px-1.5 py-0.5 text-[12px]',
                  isAnswer ? 'bg-ok-soft text-ok' : 'text-ink-2'
                )}
              >
                <span className="font-mono text-ink-3">{o.label}.</span>
                <span className={cn('selectable', isAnswer && 'font-medium')}>{o.content}</span>
              </div>
            )
          })}
        </div>
      </div>

      <div className="mt-3">
        {showAnswer ? (
          <div className="flex items-center gap-2 text-[12px]">
            <span className="text-ink-3">正确答案</span>
            <span className="font-mono font-medium text-ok">{item.answerLabel}</span>
            <button
              type="button"
              onClick={() => setShowAnswer(false)}
              className="text-ink-3 hover:text-ink-2"
            >
              收起答案
            </button>
          </div>
        ) : (
          <Button size="sm" variant="ghost" onClick={() => setShowAnswer(true)}>
            显示答案
          </Button>
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        {PRESET_TAGS.map((t) => {
          const on = item.tags.includes(t)
          return (
            <button
              key={t}
              type="button"
              aria-pressed={on}
              onClick={() => toggleTag(t)}
              className={cn(
                'rounded-full px-2 py-0.5 text-[11px] leading-5 transition-colors',
                on
                  ? 'bg-brand-50 font-medium text-brand-600'
                  : 'bg-surface-sunken text-ink-3 hover:text-ink-2'
              )}
            >
              {t}
            </button>
          )
        })}
        {customTags.map((t) => (
          <span
            key={t}
            className="inline-flex items-center gap-1 rounded-full bg-brand-50 px-2 py-0.5 text-[11px] leading-5 text-brand-600"
          >
            {t}
            <button
              type="button"
              onClick={() => removeTag(t)}
              aria-label={`移除标签 ${t}`}
              className="text-brand-600 hover:text-brand-700"
            >
              ×
            </button>
          </span>
        ))}
        {addingTag ? (
          <input
            autoFocus
            value={tagDraft}
            onChange={(e) => setTagDraft(e.target.value)}
            onBlur={commitTag}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur()
              if (e.key === 'Escape') {
                setTagDraft('')
                setAddingTag(false)
              }
            }}
            placeholder="标签名"
            className="h-6 w-24 rounded-ctl border border-line-strong bg-surface-sunken px-2 text-[11px] text-ink outline-none focus:border-brand-500"
          />
        ) : (
          <button
            type="button"
            onClick={() => setAddingTag(true)}
            className="rounded-full border border-dashed border-line-strong px-2 py-0.5 text-[11px] leading-5 text-ink-3 hover:text-ink-2"
          >
            ＋ 自定义
          </button>
        )}
      </div>

      <div className="mt-3">
        {editingNote ? (
          <textarea
            autoFocus
            value={noteDraft}
            onChange={(e) => setNoteDraft(e.target.value)}
            onBlur={commitNote}
            onKeyDown={(e) => {
              if (e.key === 'Escape') e.currentTarget.blur()
            }}
            rows={2}
            placeholder="写点笔记…"
            className="w-full resize-none rounded-ctl border border-line-strong bg-surface-sunken p-2 text-[12px] leading-relaxed text-ink outline-none focus:border-brand-500"
          />
        ) : (
          <button
            type="button"
            onClick={startNote}
            className="flex w-full items-center gap-2 rounded-ctl bg-surface-sunken px-2.5 py-1.5 text-left text-[12px]"
          >
            <svg
              viewBox="0 0 24 24"
              className="h-3.5 w-3.5 shrink-0 text-ink-4"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M12 20h9M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z" />
            </svg>
            <span className={cn('truncate', item.note ? 'selectable text-ink-2' : 'text-ink-4')}>
              {item.note || '添加笔记…'}
            </span>
          </button>
        )}
      </div>
      <AiExplanation questionId={item.questionId} />
    </Card>
  )
}
