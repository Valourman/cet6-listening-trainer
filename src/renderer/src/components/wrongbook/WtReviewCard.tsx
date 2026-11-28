import { useState } from 'react'
import type { MasteredLevel } from '@shared/types/domain'
import {
  WT_REVIEW_PRESET_TAGS,
  type WtReviewItem,
  type WtReviewUpdate
} from '@shared/types/wrongbook'
import { cn } from '../../lib/cn'
import {
  Badge,
  Button,
  ChevronDownIcon,
  ChevronRightIcon,
  CloseIcon,
  IconButton,
  MarkdownView,
  PenLineIcon,
  PlusIcon,
  Surface,
  Tabs,
  type BadgeTone,
  type TabItem
} from '../ui'
import LookupableText from '../vocab/LookupableText'
import { Segmented, type SegmentedOption } from './Segmented'

export type WtReviewPatchInput = WtReviewUpdate | ((current: WtReviewItem) => WtReviewUpdate)

type ViewPane = 'draft' | 'feedback' | 'reference'

const PRESET_TAGS: readonly string[] = WT_REVIEW_PRESET_TAGS

const STATUS_OPTIONS: SegmentedOption<MasteredLevel>[] = [
  { label: '待复盘', value: 0 },
  { label: '复盘中', value: 1 },
  { label: '已复盘', value: 2 }
]

function shortDate(iso: string): string {
  const t = Date.parse(iso)
  if (Number.isNaN(t)) return iso.slice(5, 10) || iso
  const diff = Date.now() - t
  const day = 86_400_000
  if (diff >= 0 && diff < day) return '今天'
  if (diff >= day && diff < 7 * day) return `${Math.floor(diff / day)} 天前`
  return new Date(t).toISOString().slice(5, 10)
}

function formatDuration(ms: number): string {
  if (!ms || ms <= 0) return ''
  const sec = Math.round(ms / 1000)
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return m > 0 ? `${m}分${s}秒` : `${s}秒`
}

function scoreTone(score: number | null): BadgeTone {
  if (score === null) return 'neutral'
  if (score < 63.9) return 'bad'
  if (score < 74.6) return 'warn'
  return 'ok'
}

function scoreLabel(item: WtReviewItem): string {
  if (item.aiScore === null) return '待评分'
  const suffix = item.aiModel ? 'AI 评分' : item.fromMock ? '模考自评' : '评分'
  return `${item.aiScore.toFixed(1)} / 106.5 · ${suffix}`
}

export function WtReviewCard({
  item,
  expanded,
  collapsible,
  onToggle,
  onUpdate,
  onGoWt
}: {
  item: WtReviewItem
  expanded: boolean
  collapsible: boolean
  onToggle: () => void
  onUpdate: (submissionId: number, patch: WtReviewPatchInput) => void
  onGoWt?: () => void
}): React.JSX.Element {
  const [pane, setPane] = useState<ViewPane>(item.aiFeedback ? 'feedback' : 'draft')
  const [showPrompt, setShowPrompt] = useState(true)
  const [showRefZh, setShowRefZh] = useState(false)
  const [editingNote, setEditingNote] = useState(false)
  const [noteDraft, setNoteDraft] = useState('')
  const [addingTag, setAddingTag] = useState(false)
  const [tagDraft, setTagDraft] = useState('')

  const customTags = item.tags.filter((t) => !PRESET_TAGS.includes(t))
  const isWriting = item.taskType === 'writing'
  const update = (input: WtReviewPatchInput): void => onUpdate(item.submissionId, input)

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

  const paneItems: TabItem<ViewPane>[] = [
    { value: 'draft', label: '我的原稿' },
    {
      value: 'feedback',
      label: item.aiFeedback ? 'AI 批改诊断' : 'AI 批改诊断（暂无）'
    },
    { value: 'reference', label: isWriting ? '参考范文' : '参考译文' }
  ]

  // 已复盘默认折叠
  if (!expanded) {
    return (
      <Surface elevation="flat" padding="none" className="px-4 py-2.5">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={false}
          className="flex min-h-7 w-full items-center gap-2.5 text-left"
        >
          <Badge tone={isWriting ? 'sectionA' : 'sectionB'}>{isWriting ? '写作' : '翻译'}</Badge>
          <span className="min-w-0 flex-1 truncate text-fine text-ink-2">
            {item.title}
            {item.topicSummary ? ` · ${item.topicSummary}` : ''}
          </span>
          {item.aiScore !== null && (
            <Badge tone={scoreTone(item.aiScore)} className="tnum font-mono">
              {item.aiScore.toFixed(1)}
            </Badge>
          )}
          <Badge tone="ok">已复盘</Badge>
          <ChevronRightIcon size="sm" className="shrink-0 text-ink-3" />
        </button>
      </Surface>
    )
  }

  return (
    <Surface elevation="raised" padding="none">
      {/* 第 1 层：元数据顶栏 */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <Badge tone={isWriting ? 'sectionA' : 'sectionB'}>
            {item.level === 'CET4' ? 'CET-4' : 'CET-6'} · {isWriting ? '写作' : '翻译'}
          </Badge>
          <span className="truncate text-fine font-semibold text-ink">{item.title}</span>
          {item.topicSummary && (
            <span className="truncate text-caption text-ink-3">{item.topicSummary}</span>
          )}
          <Badge tone={scoreTone(item.aiScore)} className="tnum font-mono">
            {scoreLabel(item)}
          </Badge>
          <Badge tone={item.fromMock ? 'warn' : 'neutral'}>
            {item.fromMock ? '全真模考' : '专项练习'}
          </Badge>
          <span className="tnum font-mono text-caption text-ink-3">
            {item.wordCount} 词
            {formatDuration(item.durationMs) ? ` · ${formatDuration(item.durationMs)}` : ''}
          </span>
          <span className="tnum font-mono text-caption text-ink-3">
            {shortDate(item.updatedAt)}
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
            aria-label="写译复盘状态"
            options={STATUS_OPTIONS}
            value={item.status}
            onChange={(v) => update({ status: v })}
          />
        </div>
      </div>

      {/* 第 2 层：三视图对照区 */}
      <div className="border-b border-line px-4 pt-2 pb-4">
        <Tabs<ViewPane>
          aria-label="写译内容视图"
          items={paneItems}
          value={pane}
          onChange={setPane}
        />

        <div className="mt-3.5">
          {pane === 'draft' && (
            <div className="space-y-3">
              {item.promptText && (
                <div className="rounded-ctl border border-line bg-surface-sunken/60 px-3.5 py-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-micro font-semibold tracking-wider text-ink-3 uppercase">
                      {isWriting ? '题目要求 (Directions)' : `翻译原文${item.category ? ` · ${item.category}` : ''}`}
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowPrompt((v) => !v)}
                      className="text-caption text-accent hover:underline"
                    >
                      {showPrompt ? '收起题面' : '展开题面'}
                    </button>
                  </div>
                  {showPrompt && (
                    <div className="mt-1.5 space-y-1.5">
                      <p className="whitespace-pre-wrap text-fine leading-relaxed text-ink-2">
                        {item.promptText}
                      </p>
                      {item.openingSentence && (
                        <p className="rounded-xs border border-accent/25 bg-accent-soft/40 px-2.5 py-1.5 font-serif text-fine text-ink">
                          <span className="mr-1.5 font-sans text-caption font-medium text-accent">
                            给定首句：
                          </span>
                          {item.openingSentence}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}

              <div className="rounded-ctl border border-line bg-surface px-4 py-3">
                <div className="mb-1.5 flex items-center justify-between text-caption text-ink-3">
                  <span>我的作答原稿</span>
                  <span className="tnum font-mono">共 {item.wordCount} 词</span>
                </div>
                <p
                  lang="en"
                  className="selectable whitespace-pre-wrap font-serif text-reading leading-[1.78] text-ink"
                >
                  {item.userContent}
                </p>
              </div>
            </div>
          )}

          {pane === 'feedback' && (
            <div>
              {item.aiFeedback ? (
                <div className="rounded-ctl border border-line bg-surface px-4 py-3.5">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2 text-caption text-ink-3">
                    <span>AI 阅卷红笔精批与升格建议</span>
                    {item.aiModel && <span className="font-mono">{item.aiModel}</span>}
                  </div>
                  <MarkdownView text={item.aiFeedback} />
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center gap-2.5 rounded-ctl border border-dashed border-line-strong bg-surface-sunken/40 px-4 py-8 text-center">
                  <p className="text-fine font-medium text-ink-2">该作答尚未进行 AI 批改</p>
                  <p className="max-w-md text-caption text-ink-3">
                    可先切到「{isWriting ? '参考范文' : '参考译文'}」自行对照复盘，或前往写作翻译工作台请求 AI 逐句批改打分。
                  </p>
                  <div className="flex items-center gap-2 pt-1">
                    <Button size="xs" variant="outline" onClick={() => setPane('reference')}>
                      查看{isWriting ? '参考范文' : '参考译文'}
                    </Button>
                    {onGoWt && (
                      <Button size="xs" variant="primary" onClick={onGoWt}>
                        前往写作翻译
                      </Button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {pane === 'reference' && (
            <div className="space-y-3">
              {item.referenceText ? (
                <div className="rounded-ctl border border-ok/30 bg-surface px-4 py-3.5">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <span className="text-micro font-semibold tracking-wider text-ok uppercase">
                      {isWriting ? '官方高分参考范文（点击英文可查词）' : '权威参考译文（点击英文可查词）'}
                    </span>
                    {item.referenceZh && (
                      <button
                        type="button"
                        onClick={() => setShowRefZh((v) => !v)}
                        className="text-caption text-accent hover:underline"
                      >
                        {showRefZh ? '隐藏中文参考' : '查看中文对照'}
                      </button>
                    )}
                  </div>
                  <p
                    lang="en"
                    className="selectable whitespace-pre-wrap font-serif text-reading leading-[1.78] text-ink"
                  >
                    <LookupableText text={item.referenceText} clickLookup />
                  </p>
                  {showRefZh && item.referenceZh && (
                    <p className="mt-3 whitespace-pre-wrap border-t border-line pt-3 text-fine leading-relaxed text-ink-3">
                      {item.referenceZh}
                    </p>
                  )}
                </div>
              ) : (
                <p className="rounded-ctl border border-line bg-surface-sunken px-3.5 py-4 text-center text-fine text-ink-3">
                  暂未找到对应套卷的参考范文数据
                </p>
              )}
            </div>
          )}
        </div>
      </div>

      {/* 第 3 层：短板标签与复盘笔记 */}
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
              aria-label="自定义写译短板标签"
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
              placeholder="记录句式升格要点、常见语法失分点或高频表达积累…"
              aria-label="写译复盘笔记"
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
                {item.note || '添加写译复盘笔记…'}
              </span>
            </button>
          )}
        </div>
      </div>
    </Surface>
  )
}
