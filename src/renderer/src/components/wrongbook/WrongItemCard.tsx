import { useState } from 'react'
import { WRONGBOOK_PRESET_TAGS, type MasteredLevel, type WrongBookItem } from '@shared/types/domain'
import { cn } from '../../lib/cn'
import {
  Badge,
  Button,
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  CloseIcon,
  IconButton,
  PenLineIcon,
  PlusIcon,
  Surface
} from '../ui'
import AiExplanation from '../ai/AiExplanation'
import LookupableText from '../vocab/LookupableText'
import { Segmented, type SegmentedOption } from './Segmented'
import { deriveWrongItemMeta } from './derive'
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
  selected = false,
  onToggleSelect,
  onToggle,
  onUpdate,
  onOpenSettings
}: {
  item: WrongBookItem
  expanded: boolean
  collapsible: boolean
  selected?: boolean
  onToggleSelect?: () => void
  onToggle: () => void
  onUpdate: (questionId: number, patch: WrongBookPatchInput) => void
  onOpenSettings?: () => void
}): React.JSX.Element {
  const [showAnswer, setShowAnswer] = useState(false)
  const [editingNote, setEditingNote] = useState(false)
  const [noteDraft, setNoteDraft] = useState('')
  const [addingTag, setAddingTag] = useState(false)
  const [tagDraft, setTagDraft] = useState('')

  const meta = deriveWrongItemMeta(item)
  const customTags = item.tags.filter((t) => !PRESET_TAGS.includes(t))
  const sectionTone =
    item.section === 'A' ? 'sectionA' : item.section === 'B' ? 'sectionB' : 'sectionC'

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
      <Surface elevation="flat" padding="none" className="px-4 py-2.5">
        <div className="flex items-center gap-2">
          {onToggleSelect && (
            <label className="inline-flex min-h-6 min-w-6 cursor-pointer items-center justify-center">
              <input
                type="checkbox"
                checked={selected}
                onChange={onToggleSelect}
                aria-label={`选择第 ${item.qNo} 题`}
                className="h-4 w-4 rounded-xs border-line-strong accent-accent"
              />
            </label>
          )}
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={false}
            className="flex min-h-7 flex-1 items-center gap-2.5 text-left"
          >
            <span className="tnum shrink-0 font-mono text-fine font-medium text-ink-3">
              #{String(item.qNo).padStart(2, '0')}
            </span>
            <span className="min-w-0 flex-1 truncate text-fine text-ink-2">
              {item.paperTitle} · {meta.typeLabel}
            </span>
            <Badge tone="ok">已掌握</Badge>
            <ChevronRightIcon size="sm" className="shrink-0 text-ink-3" />
          </button>
        </div>
      </Surface>
    )
  }

  return (
    <Surface
      elevation="raised"
      padding="none"
      className={cn(selected && 'border-accent/60')}
    >
      {/* 第 1 层：出处与元数据顶栏 */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
          {onToggleSelect && (
            <label className="inline-flex min-h-6 min-w-6 cursor-pointer items-center justify-center">
              <input
                type="checkbox"
                checked={selected}
                onChange={onToggleSelect}
                aria-label={`选择第 ${item.qNo} 题`}
                className="h-4 w-4 rounded-xs border-line-strong accent-accent"
              />
            </label>
          )}
          <span className="tnum font-mono text-body font-semibold text-ink">
            #{String(item.qNo).padStart(2, '0')}
          </span>
          <span className="truncate text-fine font-medium text-ink-2">{item.paperTitle}</span>
          <Badge tone={sectionTone}>
            {meta.level} · Section {item.section} · {meta.typeLabel}
          </Badge>
          {meta.year && (
            <span className="tnum font-mono text-caption text-ink-3">{meta.year} 年</span>
          )}
          <Badge tone="bad" className="tnum font-mono">
            错 {item.wrongCount} 次
          </Badge>
          <span className="tnum font-mono text-caption text-ink-3">
            {shortDate(item.lastWrongAt)}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {collapsible && (
            <IconButton size="sm" label="收起卡片" onClick={onToggle}>
              <ChevronDownIcon size="sm" />
            </IconButton>
          )}
          <Segmented
            size="sm"
            aria-label="掌握度状态"
            options={LEVEL_OPTIONS}
            value={item.mastered}
            onChange={(v) => update({ mastered: v })}
          />
        </div>
      </div>

      {/* 第 2 层：主阅读区（出版物级英文排版：题干 > 选项） */}
      <div className="border-b border-line px-4 py-4">
        {item.stem ? (
          <p className="max-w-[68ch] text-reading leading-[1.68] text-ink">
            <LookupableText text={item.stem} questionId={item.questionId} clickLookup />
          </p>
        ) : (
          <p className="rounded-ctl border border-line bg-surface-sunken px-3 py-2 text-fine text-ink-3">
            本题题干在音频中朗读，试卷仅展示选项（点击或划选英文即可查词）
          </p>
        )}

        <ul className="mt-3.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
          {item.options.map((o) => {
            const isAnswer = showAnswer && o.label === item.answerLabel
            return (
              <li
                key={o.label}
                className={cn(
                  'flex items-start gap-2.5 rounded-ctl border px-3 py-2',
                  isAnswer
                    ? 'border-ok/40 bg-ok-soft text-ok'
                    : 'border-line bg-surface-sunken/50 text-ink-2'
                )}
              >
                <span
                  className={cn(
                    'mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-sm border font-mono text-micro font-semibold',
                    isAnswer
                      ? 'border-ok bg-ok text-ok-ink'
                      : 'border-line-strong bg-surface text-ink-2'
                  )}
                >
                  {isAnswer ? <CheckIcon size="xs" /> : o.label}
                </span>
                <LookupableText
                  text={o.content}
                  questionId={item.questionId}
                  clickLookup
                  className={cn(
                    'min-w-0 flex-1 text-reading leading-[1.68]',
                    isAnswer ? 'font-medium text-ok' : 'text-ink-2'
                  )}
                />
              </li>
            )
          })}
        </ul>
      </div>

      {/* 第 3 层：答案对比与出处定位条 */}
      <div className="border-b border-line bg-surface-sunken/40 px-4 py-3">
        {showAnswer ? (
          <div className="rise-subtle flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
              <div className="flex items-center gap-2">
                <span className="text-caption text-ink-3">正确答案</span>
                <Badge tone="ok" className="gap-1 font-mono">
                  <CheckIcon size="xs" />
                  {item.answerLabel}
                </Badge>
              </div>
              <div className="h-3.5 w-px bg-line" aria-hidden="true" />
              <div className="flex flex-wrap items-center gap-2 text-caption text-ink-3">
                <span>历史错题记录：</span>
                <span className="tnum font-mono text-ink-2">
                  累计错 {item.wrongCount} 次（列表未保存历史错选字母）
                </span>
              </div>
              <div className="h-3.5 w-px bg-line" aria-hidden="true" />
              <div className="text-caption text-ink-3">
                出处定位：<span className="text-ink-2">{item.paperTitle}</span> · Section{' '}
                {item.section} · 第 {item.qNo} 题
              </div>
            </div>

            <Button size="xs" variant="ghost" onClick={() => setShowAnswer(false)}>
              收起答案
            </Button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button size="sm" variant="outline" onClick={() => setShowAnswer(true)}>
              显示答案与出处
            </Button>
            <span className="tnum text-caption text-ink-3">
              默认隐藏正确答案以防剧透 · 累计错 {item.wrongCount} 次
            </span>
          </div>
        )}
      </div>

      {/* 第 4 层：标签、笔记与 AI 名师解析 */}
      <div className="space-y-3 px-4 py-3.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {PRESET_TAGS.map((t) => {
            const on = item.tags.includes(t)
            return (
              <button
                key={t}
                type="button"
                aria-pressed={on}
                onClick={() => toggleTag(t)}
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
                onClick={() => removeTag(t)}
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
                if (e.key === 'Enter') e.currentTarget.blur()
                if (e.key === 'Escape') {
                  setTagDraft('')
                  setAddingTag(false)
                }
              }}
              placeholder="输入标签名"
              aria-label="自定义错因标签"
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
        </div>

        <div>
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
              placeholder="记录错因、连读难点或生词提示…"
              aria-label="错题笔记"
              className="selectable w-full resize-none rounded-ctl border border-line-strong bg-surface-sunken p-2.5 text-fine leading-relaxed text-ink outline-none focus:border-focus"
            />
          ) : (
            <button
              type="button"
              onClick={startNote}
              className="flex min-h-8 w-full items-center gap-2 rounded-ctl border border-line bg-surface-sunken/70 px-3 py-1.5 text-left text-fine transition-colors hover:border-line-strong"
            >
              <PenLineIcon size="sm" className="shrink-0 text-ink-3" />
              <span className={cn('truncate', item.note ? 'selectable text-ink-2' : 'text-ink-3')}>
                {item.note || '添加复盘笔记…'}
              </span>
            </button>
          )}
        </div>

        <AiExplanation questionId={item.questionId} onOpenSettings={onOpenSettings} />
      </div>
    </Surface>
  )
}
