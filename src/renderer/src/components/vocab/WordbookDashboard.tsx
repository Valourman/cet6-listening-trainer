import { useState } from 'react'
import type { WordbookId, WordbookStudyMode, WordbookSummary } from '@shared/types/domain'
import { cn } from '../../lib/cn'
import {
  Badge,
  BookOpenIcon,
  Button,
  KeyboardIcon,
  Segmented,
  SparklesIcon,
  Surface,
  type SegmentedOption
} from '../ui'
import { AutoPronounceToggle } from './PronounceControls'

interface WordbookDashboardProps {
  books: WordbookSummary[]
  activeBookId: WordbookId
  onSelectBook: (id: WordbookId) => void
  onChangeDailyLimit: (limit: number) => Promise<void>
  onStartSession: (bookId: WordbookId, mode: WordbookStudyMode, extraNew?: boolean) => void
}

const DAILY_LIMIT_OPTIONS: SegmentedOption<string>[] = [
  { label: '15 词/天', value: '15' },
  { label: '25 词/天', value: '25' },
  { label: '40 词/天', value: '40' },
  { label: '60 词/天', value: '60' }
]

const LEVEL_BADGE: Record<WordbookSummary['level'], { label: string; tone: 'sectionA' | 'sectionB' | 'brand' }> = {
  CET4: { label: 'CET-4 考纲', tone: 'sectionA' },
  CET6: { label: 'CET-6 考纲', tone: 'sectionB' },
  ALL: { label: '四六级通用', tone: 'brand' }
}

export default function WordbookDashboard({
  books,
  activeBookId,
  onSelectBook,
  onChangeDailyLimit,
  onStartSession
}: WordbookDashboardProps): React.JSX.Element {
  const [updatingLimit, setUpdatingLimit] = useState(false)

  const activeBook = books.find((b) => b.id === activeBookId) ?? books[0]
  const currentLimit = String(activeBook?.dailyNewLimit ?? 25)

  const handleLimitChange = async (val: string): Promise<void> => {
    setUpdatingLimit(true)
    try {
      await onChangeDailyLimit(Number(val))
    } finally {
      setUpdatingLimit(false)
    }
  }

  return (
    <div className="space-y-6">
      {/* 顶部计划条：当前目标与学习强度 */}
      <Surface elevation="raised" padding="md">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-title font-semibold text-ink">每日词书背诵计划</h2>
              <Badge tone="brand">按近 10 年真题考频排序</Badge>
              <Badge tone="neutral">绑定真题原句语境</Badge>
            </div>
            <p className="text-fine text-ink-3">
              采用 SM-2 记忆曲线自动调度：优先复习今日到期单词，再按真题考频推进新词。
            </p>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2.5">
            <AutoPronounceToggle />
            <span className="whitespace-nowrap text-caption font-medium text-ink-2">每日新词目标</span>
            <Segmented
              aria-label="每日新词目标"
              options={DAILY_LIMIT_OPTIONS}
              value={DAILY_LIMIT_OPTIONS.some((o) => o.value === currentLimit) ? currentLimit : '25'}
              onChange={(v) => {
                if (!updatingLimit) void handleLimitChange(v)
              }}
            />
          </div>
        </div>
      </Surface>

      {/* 词书选择卡片矩阵 */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {books.map((book) => {
          const isSelected = book.id === activeBook?.id
          const doneCount = book.masteredCount + book.familiarCount
          const learnedPct = book.totalWords > 0 ? Math.round((book.learnedCount / book.totalWords) * 100) : 0
          const masteredPct = book.totalWords > 0 ? Math.round((doneCount / book.totalWords) * 100) : 0
          const lv = LEVEL_BADGE[book.level]
          const hasQuota = book.dueTodayCount > 0 || book.remainingNewToday > 0

          return (
            <Surface
              key={book.id}
              elevation="raised"
              padding="md"
              className={cn(
                'flex flex-col justify-between transition-[border-color,box-shadow] duration-150',
                isSelected
                  ? 'border-accent ring-1 ring-accent/30'
                  : 'hover:border-line-strong'
              )}
            >
              <div
                role="button"
                tabIndex={0}
                aria-pressed={isSelected}
                aria-label={`选择词书：${book.title}`}
                className="cursor-pointer space-y-3 rounded-ctl focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
                onClick={() => onSelectBook(book.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    onSelectBook(book.id)
                  }
                }}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge tone={lv.tone}>{lv.label}</Badge>
                    {isSelected && <Badge tone="ok">当前词书</Badge>}
                  </div>
                  <span className="tnum font-mono text-caption text-ink-3">
                    {book.totalWords} 词
                  </span>
                </div>

                <div>
                  <h3 className="text-title font-semibold text-ink">{book.title}</h3>
                  <p className="mt-1 text-fine leading-relaxed text-ink-3">{book.subtitle}</p>
                </div>

                {/* 进度条 */}
                <div className="space-y-1.5 pt-1">
                  <div className="flex items-center justify-between text-caption text-ink-3">
                    <span>
                      已学 <strong className="tnum font-mono text-ink">{book.learnedCount}</strong> /{' '}
                      {book.totalWords} ({learnedPct}%)
                    </span>
                    <span>
                      已熟 <strong className="tnum font-mono text-ok">{doneCount}</strong> ({masteredPct}%)
                    </span>
                  </div>
                  <div className="relative h-2 w-full overflow-hidden rounded-pill bg-surface-sunken">
                    <div
                      role="progressbar"
                      aria-label={`${book.title} 已学进度`}
                      aria-valuemin={0}
                      aria-valuemax={book.totalWords}
                      aria-valuenow={book.learnedCount}
                      aria-valuetext={`已学 ${book.learnedCount} / ${book.totalWords} 词 (${learnedPct}%)`}
                      className="absolute inset-y-0 left-0 rounded-pill bg-accent/35 transition-[width] duration-200"
                      style={{ width: `${learnedPct}%` }}
                    />
                    <div
                      role="progressbar"
                      aria-label={`${book.title} 已熟进度`}
                      aria-valuemin={0}
                      aria-valuemax={book.totalWords}
                      aria-valuenow={doneCount}
                      aria-valuetext={`已熟 ${doneCount} / ${book.totalWords} 词 (${masteredPct}%)`}
                      className="absolute inset-y-0 left-0 rounded-pill bg-ok transition-[width] duration-200"
                      style={{ width: `${masteredPct}%` }}
                    />
                  </div>
                </div>

                {/* 今日任务指标 */}
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <div className="rounded-ctl border border-line bg-surface-sunken/60 px-3 py-2">
                    <span className="block text-micro text-ink-3">今日待复习</span>
                    <span className="tnum font-mono text-heading font-semibold text-ink">
                      {book.dueTodayCount}
                    </span>
                  </div>
                  <div className="rounded-ctl border border-line bg-surface-sunken/60 px-3 py-2">
                    <span className="block text-micro text-ink-3">今日剩余新词</span>
                    <span className="tnum font-mono text-heading font-semibold text-accent">
                      {book.remainingNewToday}
                    </span>
                  </div>
                </div>
              </div>

              {/* 三模式开刷按钮（单主按钮 + 双辅按钮，任何宽度下都不折行截断） */}
              <div className="mt-4 space-y-2 border-t border-line pt-3">
                <Button
                  size="sm"
                  variant={isSelected ? 'primary' : 'outline'}
                  leftIcon={<BookOpenIcon size="sm" />}
                  disabled={!hasQuota && book.learnedCount >= book.totalWords}
                  onClick={() => onStartSession(book.id, 'flashcard', !hasQuota)}
                  className="w-full whitespace-nowrap"
                >
                  极速翻卡记忆{hasQuota ? ` (${book.dueTodayCount + book.remainingNewToday} 词)` : ' · 加练'}
                </Button>
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    size="sm"
                    variant="subtle"
                    leftIcon={<SparklesIcon size="xs" />}
                    disabled={!hasQuota && book.learnedCount >= book.totalWords}
                    onClick={() => onStartSession(book.id, 'choice', !hasQuota)}
                    className="whitespace-nowrap px-2.5 text-caption"
                  >
                    四选一快刷
                  </Button>
                  <Button
                    size="sm"
                    variant="subtle"
                    leftIcon={<KeyboardIcon size="xs" />}
                    disabled={!hasQuota && book.learnedCount >= book.totalWords}
                    onClick={() => onStartSession(book.id, 'spelling', !hasQuota)}
                    className="whitespace-nowrap px-2.5 text-caption"
                  >
                    听音拼写
                  </Button>
                </div>
                {!hasQuota && book.learnedCount < book.totalWords && (
                  <p className="text-center text-micro text-ink-3">
                    今日计划已清零，点击任意模式可加练 {book.dailyNewLimit} 个新词
                  </p>
                )}
              </div>
            </Surface>
          )
        })}
      </div>
    </div>
  )
}
