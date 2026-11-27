import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import type { AppHealth, AttemptMode, PaperSummary, StatsOverview } from '@shared/types/domain'
import type { LastPracticeRecord } from '../stores/settings.store'
import { cn } from '../lib/cn'
import { PageErrorState } from '../components/layout'
import {
  Badge,
  Button,
  EmptyState,
  PlayIcon,
  RefreshIcon,
  Segmented,
  Select,
  Skeleton,
  Surface,
  type SegmentedOption,
  type SelectOption
} from '../components/ui'

export type LevelFilter = 'all' | 'CET6' | 'CET4'
export type StatusFilter = 'all' | 'practiced' | 'unpracticed'

export interface StartSessionOptions {
  /** 触发进卷的套卷标题 DOM 元素，用于动态绑定唯一 view-transition-name */
  vtTitleEl?: HTMLElement | null
  /** 触发进卷的套卷卡片容器 DOM 元素（可选） */
  vtCardEl?: HTMLElement | null
}

const LEVEL_FILTERS: readonly SegmentedOption<LevelFilter>[] = [
  { value: 'all', label: '全部级别' },
  { value: 'CET6', label: 'CET-6' },
  { value: 'CET4', label: 'CET-4' }
]

const STATUS_FILTERS: readonly SegmentedOption<StatusFilter>[] = [
  { value: 'all', label: '全部状态' },
  { value: 'practiced', label: '已作答' },
  { value: 'unpracticed', label: '未作答' }
]

const SKELETON_CARD_IDS = [1, 2, 3, 4, 5, 6, 7, 8] as const

function nextVtSeq(): string {
  const next = Number(document.documentElement.dataset.vtSeq || '0') + 1
  const token = String(next)
  document.documentElement.dataset.vtSeq = token
  return token
}

function normalizePaperLevel(paper: PaperSummary): 'CET4' | 'CET6' {
  const lv = (paper.level ?? '').toUpperCase()
  if (lv === 'CET4' || paper.title.toUpperCase().includes('CET-4')) return 'CET4'
  return 'CET6'
}

function isPaperPracticed(paper: PaperSummary): boolean {
  return paper.attemptCount > 0 || paper.lastScore !== null
}

function getDurationMinutes(durationMs: number | null): number | null {
  if (durationMs === null || durationMs <= 0) return null
  return Math.round(durationMs / 60000)
}

function getSectionHint(level: 'CET4' | 'CET6'): string {
  return level === 'CET4'
    ? 'Section A 新闻报道 · Section B 长对话 · Section C 听力篇章'
    : 'Section A 长对话 · Section B 听力篇章 · Section C 讲座讲话'
}

/** 基于 paper.id 确定性生成 24 根静态声波装饰高度（纯视觉节奏提示，不冒充真实 peaks） */
function generateMiniWaveBars(paperId: number): number[] {
  const bars: number[] = []
  for (let i = 0; i < 24; i++) {
    const waveA = Math.sin(paperId * 1.73 + i * 0.62)
    const waveB = Math.cos(paperId * 0.91 - i * 1.14)
    const normalized = (waveA * 0.58 + waveB * 0.42 + 1) * 0.5
    const height = Math.round(4 + normalized * 12)
    bars.push(Math.max(4, Math.min(16, height)))
  }
  return bars
}

function groupByYearDesc(list: PaperSummary[]): { year: number; papers: PaperSummary[] }[] {
  const map = new Map<number, PaperSummary[]>()
  for (const paper of list) {
    const arr = map.get(paper.year)
    if (arr) arr.push(paper)
    else map.set(paper.year, [paper])
  }
  return Array.from(map.entries())
    .sort((a, b) => b[0] - a[0])
    .map(([year, items]) => ({ year, papers: items }))
}

function MiniWavePreview({
  paperId,
  level,
  questionCount,
  durationMin
}: {
  paperId: number
  level: 'CET4' | 'CET6'
  questionCount: number
  durationMin: number | null
}): React.JSX.Element {
  const bars = useMemo(() => generateMiniWaveBars(paperId), [paperId])

  return (
    <div
      className="mini-wave-slot mt-3 mb-2.5 flex h-8 items-center justify-between gap-2.5 rounded-sm border border-transparent bg-surface-sunken px-2.5"
      title={`音频声波节奏预览（装饰） · ${getSectionHint(level)}`}
    >
      <svg
        viewBox="0 0 120 18"
        preserveAspectRatio="none"
        aria-hidden="true"
        className="mini-wave-svg h-4 min-w-0 flex-1"
      >
        {bars.map((barH, idx) => (
          <rect
            key={idx}
            x={idx * 5}
            y={(18 - barH) / 2}
            width="2.4"
            height={barH}
            rx="1"
            fill="currentColor"
          />
        ))}
      </svg>
      <span className="tnum shrink-0 whitespace-nowrap font-mono text-micro text-ink-3">
        {questionCount} 题{durationMin !== null ? ` · ${durationMin} 分钟` : ''}
      </span>
    </div>
  )
}

function PaperCard({
  paper,
  onStartSession
}: {
  paper: PaperSummary
  onStartSession: (paperId: number, mode: AttemptMode, options?: StartSessionOptions) => void
}): React.JSX.Element {
  const cardRef = useRef<HTMLElement | null>(null)
  const titleRef = useRef<HTMLSpanElement | null>(null)

  const durationMin = getDurationMinutes(paper.durationMs)
  const level = normalizePaperLevel(paper)
  const isCet4 = level === 'CET4'
  const mm = String(paper.month).padStart(2, '0')

  return (
    <article
      ref={cardRef}
      data-paper-id={paper.id}
      className="paper-card flex flex-col justify-between rounded-card border border-line bg-surface p-4 text-left shadow-card hover:border-accent"
    >
      <div>
        <div className="flex items-start justify-between gap-2">
          <span
            ref={titleRef}
            data-paper-vt-title={paper.id}
            className="inline-flex w-fit items-baseline gap-1.5 whitespace-nowrap"
          >
            <span className="tnum font-display text-heading leading-none tracking-tight text-ink">
              {paper.year}.{mm}
            </span>
            <span className="text-fine font-medium text-ink-2">· 第 {paper.setNo} 套</span>
          </span>

          <Badge tone={isCet4 ? 'neutral' : 'brand'} className="shrink-0 font-mono text-micro">
            {isCet4 ? 'CET-4' : 'CET-6'}
          </Badge>
        </div>

        <MiniWavePreview
          paperId={paper.id}
          level={level}
          questionCount={paper.questionCount}
          durationMin={durationMin}
        />
      </div>

      <div>
        <div className="flex items-center justify-between gap-2 border-t border-line py-2.5">
          <div className="min-w-0">
            {paper.lastScore !== null ? (
              <span
                className="inline-flex items-baseline gap-1.5 whitespace-nowrap"
                title="按题数线性折算，仅供参考"
              >
                <Badge tone="brand" className="shrink-0 whitespace-nowrap px-1.5 py-0 text-micro">
                  估算
                </Badge>
                <span className="tnum font-mono text-title font-semibold text-ink">
                  {paper.lastScore.toFixed(1)}
                </span>
                <span className="tnum whitespace-nowrap text-caption text-ink-3">/ 248.5</span>
              </span>
            ) : (
              <span className="whitespace-nowrap text-caption font-medium text-ink-3">尚未作答</span>
            )}
          </div>

          <span
            className="shrink-0 whitespace-nowrap font-mono text-micro text-ink-3"
            title={getSectionHint(level)}
          >
            {paper.attemptCount > 0 ? `已练 ${paper.attemptCount} 次` : '01·02·03'}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <Button
            variant="outline"
            size="md"
            onClick={() =>
              onStartSession(paper.id, 'practice', {
                vtTitleEl: titleRef.current,
                vtCardEl: cardRef.current
              })
            }
            className="min-h-9 px-2 text-fine"
          >
            自主练习
          </Button>
          <Button
            variant="subtle"
            size="md"
            onClick={() =>
              onStartSession(paper.id, 'mock', {
                vtTitleEl: titleRef.current,
                vtCardEl: cardRef.current
              })
            }
            className="min-h-9 border border-accent/35 bg-accent-soft px-2 text-fine text-accent hover:bg-accent! hover:text-accent-ink!"
          >
            全真模考
          </Button>
        </div>
      </div>
    </article>
  )
}

function LibrarySkeletonGrid(): React.JSX.Element {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="正在读取真题目录">
      <div>
        <div className="mb-4 flex items-baseline justify-between gap-4 border-b border-line-strong pb-2">
          <div className="flex items-baseline gap-3">
            <Skeleton variant="rect" className="h-7 max-w-16 shrink-0" />
            <span className="whitespace-nowrap font-mono text-micro uppercase tracking-wider text-ink-3">
              LOADING ACOUSTIC INDEX…
            </span>
          </div>
          <Skeleton variant="rect" className="h-4 max-w-12 shrink-0" />
        </div>

        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {SKELETON_CARD_IDS.map((idx) => (
            <div
              key={idx}
              className="flex flex-col justify-between rounded-card border border-line bg-surface p-4 shadow-card"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <Skeleton variant="rect" className="h-5 max-w-28" />
                  <Skeleton variant="rect" className="h-5 max-w-12 shrink-0 rounded-pill" />
                </div>
                <Skeleton variant="waveform" bars={24} className="my-3 h-8" />
              </div>
              <div className="border-t border-line pt-2.5">
                <Skeleton variant="text" lines={2} />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

export interface PaperLibraryPageProps {
  papers: PaperSummary[] | null
  error: string | null
  levelFilter: LevelFilter
  onLevelFilterChange: (next: LevelFilter) => void
  statusFilter: StatusFilter
  onStatusFilterChange: (next: StatusFilter) => void
  yearFilter: 'all' | number
  onYearFilterChange: (next: 'all' | number) => void
  statsOverview: StatsOverview | null
  lastPractice: LastPracticeRecord | null
  onReload: () => void
  onStartSession: (paperId: number, mode: AttemptMode, options?: StartSessionOptions) => void
}

export default function PaperLibraryPage({
  papers,
  error,
  levelFilter,
  onLevelFilterChange,
  statusFilter,
  onStatusFilterChange,
  yearFilter,
  onYearFilterChange,
  statsOverview,
  lastPractice,
  onReload,
  onStartSession
}: PaperLibraryPageProps): React.JSX.Element {
  const resumeTitleRef = useRef<HTMLSpanElement | null>(null)
  const [appHealth, setAppHealth] = useState<AppHealth | null>(null)

  // 仅当题库为空时按需获取本地素材根目录路径，供用户直接定位导入位置
  useEffect(() => {
    if (papers === null || papers.length > 0) return
    let cancelled = false
    window.api.app
      ?.health?.()
      .then((health) => {
        if (!cancelled) setAppHealth(health)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [papers])

  const yearBounds = useMemo(() => {
    if (!papers || papers.length === 0) return null
    let minYear = papers[0].year
    let maxYear = papers[0].year
    const yearSet = new Set<number>()
    for (const p of papers) {
      if (p.year < minYear) minYear = p.year
      if (p.year > maxYear) maxYear = p.year
      yearSet.add(p.year)
    }
    const yearsDesc = Array.from(yearSet).sort((a, b) => b - a)
    return { minYear, maxYear, yearsDesc }
  }, [papers])

  const yearOptions = useMemo<SelectOption[]>(() => {
    const base: SelectOption[] = [
      {
        value: 'all',
        label: yearBounds
          ? `全部年份 (${yearBounds.minYear}–${yearBounds.maxYear})`
          : '全部年份'
      }
    ]
    if (!yearBounds) return base
    for (const y of yearBounds.yearsDesc) {
      base.push({ value: String(y), label: `${y} 年` })
    }
    return base
  }, [yearBounds])

  const practicedCount = useMemo(() => {
    if (!papers) return 0
    return papers.filter(isPaperPracticed).length
  }, [papers])

  const todayPracticeCount = useMemo(() => {
    if (!statsOverview?.accuracyTrend?.length) return 0
    const todayUtc = new Date().toISOString().slice(0, 10)
    let count = 0
    for (const pt of statsOverview.accuracyTrend) {
      if (pt.date === todayUtc) {
        count += pt.count
      }
    }
    return count
  }, [statsOverview])

  const resumeTarget = useMemo(() => {
    if (!papers || papers.length === 0) return null
    if (lastPractice) {
      const matched = papers.find((p) => p.id === lastPractice.paperId)
      if (matched) {
        const mode: AttemptMode = lastPractice.mode === 'mock' ? 'mock' : 'practice'
        return { paper: matched, mode, isResume: true }
      }
    }
    const firstPracticed = papers.find(isPaperPracticed)
    if (firstPracticed) {
      return { paper: firstPracticed, mode: 'practice' as AttemptMode, isResume: true }
    }
    return { paper: papers[0], mode: 'practice' as AttemptMode, isResume: false }
  }, [papers, lastPractice])

  const filteredPapers = useMemo(() => {
    if (papers === null) return null
    return papers.filter((p) => {
      if (levelFilter !== 'all' && normalizePaperLevel(p) !== levelFilter) return false
      const practiced = isPaperPracticed(p)
      if (statusFilter === 'practiced' && !practiced) return false
      if (statusFilter === 'unpracticed' && practiced) return false
      if (yearFilter !== 'all' && p.year !== yearFilter) return false
      return true
    })
  }, [papers, levelFilter, statusFilter, yearFilter])

  const yearGroups = useMemo(() => {
    if (!filteredPapers) return []
    return groupByYearDesc(filteredPapers)
  }, [filteredPapers])

  const runWithFilterTransition = useCallback((applyUpdate: () => void) => {
    const reduceMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    const token = nextVtSeq()
    if (!reduceMotion && typeof document.startViewTransition === 'function') {
      document.documentElement.dataset.vtKind = 'filter'
      const cleanup = (): void => {
        if (
          document.documentElement.dataset.vtSeq === token &&
          document.documentElement.dataset.vtKind === 'filter'
        ) {
          delete document.documentElement.dataset.vtKind
        }
      }
      try {
        const transition = document.startViewTransition(() => {
          flushSync(applyUpdate)
        })
        void transition.ready.catch(() => {})
        void transition.updateCallbackDone.catch(() => {})
        void transition.finished.then(cleanup, cleanup)
      } catch {
        cleanup()
        applyUpdate()
      }
    } else {
      if (document.documentElement.dataset.vtKind === 'filter') {
        delete document.documentElement.dataset.vtKind
      }
      applyUpdate()
    }
  }, [])

  const resetAllFilters = useCallback(() => {
    runWithFilterTransition(() => {
      onLevelFilterChange('all')
      onStatusFilterChange('all')
      onYearFilterChange('all')
    })
  }, [runWithFilterTransition, onLevelFilterChange, onStatusFilterChange, onYearFilterChange])

  const handleResumeStart = useCallback(() => {
    if (!resumeTarget) return
    const { paper, mode } = resumeTarget
    const cardTitleEl = document.querySelector<HTMLElement>(`[data-paper-vt-title="${paper.id}"]`)
    const cardEl = document.querySelector<HTMLElement>(`[data-paper-id="${paper.id}"]`)
    const rect = cardTitleEl?.getBoundingClientRect()
    const isCardTitleInViewport =
      Boolean(rect) &&
      rect!.height > 0 &&
      rect!.top >= 48 &&
      rect!.bottom <= window.innerHeight

    onStartSession(paper.id, mode, {
      vtTitleEl: isCardTitleInViewport ? cardTitleEl : resumeTitleRef.current,
      vtCardEl: isCardTitleInViewport ? cardEl : null
    })
  }, [resumeTarget, onStartSession])

  const activeFilterValueCount =
    (levelFilter !== 'all' ? 1 : 0) +
    (statusFilter !== 'all' ? 1 : 0) +
    (yearFilter !== 'all' ? 1 : 0)

  const resumePaper = resumeTarget?.paper ?? null
  const resumeLevelLabel = resumePaper
    ? normalizePaperLevel(resumePaper) === 'CET4'
      ? 'CET-4'
      : 'CET-6'
    : null
  const resumeButtonLabel = resumeTarget
    ? resumeTarget.isResume
      ? resumeTarget.mode === 'mock'
        ? '继续全真模考'
        : '继续上次练习'
      : '快速开始练习'
    : ''

  return (
    <div className="rise">
      {/* 编辑式刊头：左栏刊物标题与学习状态 + 右栏单层续练入口 */}
      <section
        aria-label="真题库刊头与学习状态"
        className="grid grid-cols-1 gap-4 border-b border-line pb-5 lg:grid-cols-[minmax(0,1.35fr)_minmax(340px,0.95fr)] lg:items-end"
      >
        <div className="min-w-0">
          <div className="font-mono text-micro uppercase tracking-wider text-accent">
            {papers && yearBounds
              ? `ARCHIVE · ${yearBounds.minYear}–${yearBounds.maxYear} · ${papers.length} PAPERS READY`
              : 'ARCHIVE · CET-4 & CET-6 LISTENING'}
          </div>
          <div className="mt-1 flex flex-wrap items-baseline gap-3">
            <h1
              tabIndex={-1}
              className="font-display text-display leading-none tracking-tight text-ink focus:outline-none"
            >
              真题库
            </h1>
            <span lang="en" className="font-display text-heading italic text-ink-3">
              Editorial Listening
            </span>
          </div>
          <p className="mt-2 max-w-[62ch] text-fine leading-relaxed text-ink-2">
            {papers && papers.length > 0 ? (
              <span className="tnum">
                已练 <strong className="font-semibold text-ink">{practicedCount}</strong> /{' '}
                {papers.length} 套
                {statsOverview && (
                  <>
                    {' '}
                    · 连续{' '}
                    <strong className="font-semibold text-ink">{statsOverview.streakDays}</strong> 天
                    {' · '}累计 {statsOverview.totalAttempts} 次提交
                  </>
                )}
                {todayPracticeCount > 0 && ` · 今日 ${todayPracticeCount} 题`}
              </span>
            ) : (
              '精选四六级历年听力全真音频与逐句精听时间轴，点击套卷即刻关灯进入 Studio 精听暗场。'
            )}
          </p>
        </div>

        {resumeTarget && resumePaper && (
          <Surface
            elevation="flat"
            padding="sm"
            className="flex flex-wrap items-center justify-between gap-3 sm:flex-nowrap"
          >
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-caption text-ink-3">
                <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-pill bg-ok" />
                <span>
                  {resumeTarget.isResume ? '上次停留在 / 最近练习' : '推荐首练 · 最新真题'}
                </span>
              </div>
              <div className="mt-1 flex flex-wrap items-baseline gap-2">
                <span
                  ref={resumeTitleRef}
                  className="tnum inline-flex w-fit items-baseline gap-1.5 whitespace-nowrap font-display text-heading leading-none text-ink"
                >
                  {resumePaper.year}.{String(resumePaper.month).padStart(2, '0')} · 第{' '}
                  {resumePaper.setNo} 套
                </span>
                {resumeLevelLabel && (
                  <Badge
                    tone={resumeLevelLabel === 'CET-4' ? 'neutral' : 'brand'}
                    className="px-1.5 py-0 font-mono text-micro"
                  >
                    {resumeLevelLabel}
                  </Badge>
                )}
                {resumePaper.lastScore !== null && (
                  <span
                    className="inline-flex items-baseline gap-1"
                    title="按题数线性折算，仅供参考"
                  >
                    <Badge tone="brand" className="shrink-0 whitespace-nowrap px-1.5 py-0 text-micro">
                      估算
                    </Badge>
                    <span className="tnum font-mono text-fine font-semibold text-ink">
                      {resumePaper.lastScore.toFixed(1)}
                    </span>
                  </span>
                )}
              </div>
            </div>

            <Button
              variant="primary"
              size="md"
              leftIcon={<PlayIcon size="sm" />}
              onClick={handleResumeStart}
              className="min-h-9 shrink-0 whitespace-nowrap"
            >
              {resumeButtonLabel}
            </Button>
          </Surface>
        )}
      </section>

      {/* 三维筛选工具条（级别 × 完成状态 × 年份） */}
      {papers && papers.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line py-3.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <Segmented
              aria-label="级别筛选"
              options={LEVEL_FILTERS}
              value={levelFilter}
              onChange={(next) => runWithFilterTransition(() => onLevelFilterChange(next))}
            />
            <Segmented
              aria-label="完成状态筛选"
              options={STATUS_FILTERS}
              value={statusFilter}
              onChange={(next) => runWithFilterTransition(() => onStatusFilterChange(next))}
            />
            <Select
              aria-label="年份筛选"
              size="sm"
              value={String(yearFilter)}
              options={yearOptions}
              onChange={(e) => {
                const val = e.target.value
                runWithFilterTransition(() =>
                  onYearFilterChange(val === 'all' ? 'all' : Number(val))
                )
              }}
              containerClassName="w-48"
            />
            {activeFilterValueCount > 0 && (
              <Button variant="ghost" size="sm" onClick={resetAllFilters} className="min-h-8">
                重置筛选
              </Button>
            )}
          </div>

          <div className="flex items-center gap-3">
            <span className="tnum font-mono text-caption text-ink-3">
              显示 {filteredPapers?.length ?? 0} / {papers.length} 套
            </span>
          </div>
        </div>
      )}

      {/* 状态分支：错误态 / 声波骨架屏 / 空库指引 / 筛选空态 / 年份时间轴 */}
      <div className={cn('pt-5', !error && filteredPapers !== null && 'paper-catalog-vt')}>
        {error && <PageErrorState title="真题库加载失败" message={error} onRetry={onReload} />}

        {!error && filteredPapers === null && <LibrarySkeletonGrid />}

        {!error && filteredPapers !== null && papers!.length === 0 && (
          <EmptyState
            title="题库还是空的"
            hint={
              appHealth?.assetsRoot
                ? `未检测到真题音频素材。请将四级素材放入 cet4/、六级素材放入 cet6/（目录：${appHealth.assetsRoot}），然后重新检测题库。`
                : '应用未检测到真题音频素材。请点击下方按钮打开本地素材目录，将四级（cet4/）或六级（cet6/）音频与题库素材放入后重新检测。'
            }
            action={
              <div className="flex flex-wrap items-center justify-center gap-3">
                <Button
                  variant="primary"
                  size="md"
                  onClick={() => {
                    window.api.app?.openAssetsFolder?.().catch(() => {})
                  }}
                >
                  打开本地素材目录
                </Button>
                <Button
                  variant="outline"
                  size="md"
                  leftIcon={<RefreshIcon size="sm" />}
                  onClick={onReload}
                >
                  重新检测题库
                </Button>
              </div>
            }
          />
        )}

        {!error && filteredPapers !== null && papers!.length > 0 && filteredPapers.length === 0 && (
          <EmptyState
            title="当前筛选条件下没有匹配的真题"
            hint="可以放宽级别、完成状态或年份筛选条件，或一键重置恢复全部真题列表。"
            action={
              <Button variant="primary" size="sm" onClick={resetAllFilters}>
                重置全部筛选
              </Button>
            }
          />
        )}

        {!error && yearGroups.length > 0 && (
          <div className="space-y-8">
            {yearGroups.map((group) => (
              <section key={group.year} aria-label={`${group.year} 年真题`}>
                <div className="mb-4 flex items-baseline justify-between border-b border-line-strong pb-2">
                  <div className="flex items-baseline gap-3">
                    <h2 className="tnum font-display text-display leading-none text-ink">
                      {group.year}
                    </h2>
                    <span className="font-mono text-micro uppercase tracking-wider text-ink-3">
                      ISSUE {group.year} · {group.papers.length} SETS
                    </span>
                  </div>
                  <span className="tnum font-mono text-caption text-ink-3">
                    {group.papers.length} 套
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                  {group.papers.map((paper) => (
                    <PaperCard
                      key={paper.id}
                      paper={paper}
                      onStartSession={onStartSession}
                    />
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
