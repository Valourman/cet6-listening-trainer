import { useRef, useState, type ReactNode } from 'react'
import { cn } from '../../lib/cn'
import { isImeComposing } from '../../lib/shortcuts'
import { CloseIcon, PenLineIcon, PlusIcon } from '../ui'

/** ISO / SQLite 时间串 → 相对时间或 MM-DD */
export function formatWrongShortDate(iso: string): string {
  const t = Date.parse(iso)
  if (Number.isNaN(t)) return iso.slice(5, 10) || iso
  const diff = Date.now() - t
  const day = 86_400_000
  if (diff >= 0 && diff < day) return '今天'
  if (diff >= day && diff < 7 * day) return `${Math.floor(diff / day)} 天前`
  return new Date(t).toISOString().slice(5, 10)
}

interface WrongCardMetaEditorProps {
  tags: string[]
  presetTags: readonly string[]
  note: string | null
  notePlaceholder: string
  emptyNoteText: string
  tagInputAriaLabel: string
  noteInputAriaLabel: string
  onToggleTag: (tag: string) => void
  onRemoveTag: (tag: string) => void
  onAddTag: (tag: string) => void
  onCommitNote: (nextNote: string | null) => void
  /** 标签栏右侧扩展槽位（如阅读卡片的「AI 深度精讲」按钮） */
  tagBarRight?: ReactNode
}

/**
 * 错题卡片共用的「标签 + 笔记」编辑器，统一听力错题 / 阅读错题 / 写译复盘三处样式与交互。
 */
export function WrongCardMetaEditor({
  tags,
  presetTags,
  note,
  notePlaceholder,
  emptyNoteText,
  tagInputAriaLabel,
  noteInputAriaLabel,
  onToggleTag,
  onRemoveTag,
  onAddTag,
  onCommitNote,
  tagBarRight
}: WrongCardMetaEditorProps): React.JSX.Element {
  const [addingTag, setAddingTag] = useState(false)
  const [tagDraft, setTagDraft] = useState('')
  const [editingNote, setEditingNote] = useState(false)
  const [noteDraft, setNoteDraft] = useState('')
  const cancelingNoteRef = useRef(false)

  const customTags = tags.filter((t) => !presetTags.includes(t))

  const commitTag = (): void => {
    const clean = tagDraft.trim()
    if (clean && !tags.includes(clean)) {
      onAddTag(clean)
    }
    setTagDraft('')
    setAddingTag(false)
  }

  const startNote = (): void => {
    cancelingNoteRef.current = false
    setNoteDraft(note ?? '')
    setEditingNote(true)
  }

  const commitNote = (): void => {
    if (cancelingNoteRef.current) {
      cancelingNoteRef.current = false
      setEditingNote(false)
      setNoteDraft(note ?? '')
      return
    }
    setEditingNote(false)
    const next = noteDraft.trim()
    if (next !== (note ?? '')) {
      onCommitNote(next === '' ? null : next)
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-1.5">
        {presetTags.map((t) => {
          const on = tags.includes(t)
          return (
            <button
              key={t}
              type="button"
              aria-pressed={on}
              onClick={() => onToggleTag(t)}
              className={cn(
                'inline-flex min-h-6 items-center rounded-pill border px-2.5 text-caption transition-colors',
                on
                  ? 'border-accent/35 bg-accent-soft font-medium text-accent'
                  : 'border-line bg-surface-sunken text-ink-3 hover:border-line-strong hover:text-ink-2'
              )}
            >
              {t}
            </button>
          )
        })}

        {customTags.map((t) => (
          <span
            key={t}
            className="inline-flex min-h-6 items-center gap-1 rounded-pill border border-accent/35 bg-accent-soft pl-2.5 pr-1 text-caption font-medium text-accent"
          >
            <span>{t}</span>
            <button
              type="button"
              onClick={() => onRemoveTag(t)}
              aria-label={`移除标签 ${t}`}
              className="inline-flex h-5 w-5 items-center justify-center rounded-pill text-accent hover:bg-accent/15 hover:text-accent-hover"
            >
              <CloseIcon size="xs" />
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
              if (e.key === 'Enter' && !isImeComposing(e.nativeEvent)) {
                e.currentTarget.blur()
              }
              if (e.key === 'Escape') {
                setTagDraft('')
                setAddingTag(false)
              }
            }}
            placeholder="输入标签名"
            aria-label={tagInputAriaLabel}
            className="h-6 w-28 rounded-ctl border border-line-strong bg-surface-sunken px-2 text-caption text-ink outline-none focus:border-focus"
          />
        ) : (
          <button
            type="button"
            onClick={() => setAddingTag(true)}
            className="inline-flex min-h-6 items-center gap-1 rounded-pill border border-dashed border-line-strong px-2.5 text-caption text-ink-3 transition-colors hover:border-accent/50 hover:text-ink-2"
          >
            <PlusIcon size="xs" />
            <span>自定义</span>
          </button>
        )}

        {tagBarRight}
      </div>

      <div>
        {editingNote ? (
          <textarea
            autoFocus
            value={noteDraft}
            onChange={(e) => setNoteDraft(e.target.value)}
            onBlur={commitNote}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault()
                e.stopPropagation()
                cancelingNoteRef.current = true
                setNoteDraft(note ?? '')
                setEditingNote(false)
              }
            }}
            rows={2}
            placeholder={notePlaceholder}
            aria-label={noteInputAriaLabel}
            className="selectable w-full resize-none rounded-ctl border border-line-strong bg-surface-sunken p-2.5 text-fine leading-relaxed text-ink outline-none focus:border-focus"
          />
        ) : (
          <button
            type="button"
            onClick={startNote}
            className="flex min-h-8 w-full items-start gap-2 rounded-ctl border border-line bg-surface-sunken/70 px-3 py-1.5 text-left text-fine transition-colors hover:border-line-strong"
          >
            <PenLineIcon size="sm" className="mt-0.5 shrink-0 text-ink-3" />
            <span
              className={cn(
                'line-clamp-2 whitespace-pre-wrap break-words',
                note ? 'selectable text-ink-2' : 'text-ink-3'
              )}
            >
              {note || emptyNoteText}
            </span>
          </button>
        )}
      </div>
    </div>
  )
}
