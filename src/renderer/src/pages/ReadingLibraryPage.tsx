import { useCallback, useEffect, useMemo, useState } from 'react'
import type {
  ReadingPaperSummary,
  ReadingScope
} from '@shared/types/domain'
import { call } from '../lib/ipc'
import { cn } from '../lib/cn'
import { runViewTransition } from '../lib/view-transition'
import { PageErrorState, PageHeader, PageLoadingState } from '../components/layout'
import {
  Badge,
  Button,
  EmptyState,
  Input,
  SearchIcon,
  Segmented,
  Select,
  Surface,
  type SegmentedOption,
  type SelectOption
} from '../components/ui'
import ReadingWorkspace from '../components/reading/ReadingWorkspace'

interface ReadingLibraryPageProps {
  onOpenSettings?: () => void
  onWorkspaceActiveChange?: (active: boolean) => void
  onMockLockedChange?: (locked: boolean) => void
  onGoWrongBook?: () => void
  initialPaperId?: number | null
  onConsumeInitialPaperId?: () => void
}

type LevelFilter = 'all' | 'CET6' | 'CET4'
type StatusFilter = 'all' | 'practiced' | 'unpracticed'

const LEVEL_FILTERS: SegmentedOption<LevelFilter>[] = [
  { value: 'all', label: '全部级别' },
  { value: 'CET6', label: 'CET-6 六级' },
  { value: 'CET4', label: 'CET-4 四级' }
]

const STATUS_FILTERS: SegmentedOption<StatusFilter>[] = [
  { value: 'all', label: '全部状态' },
  { value: 'practiced', label: '已作答' },
  { value: 'unpracticed', label: '未作答' }
]

export default function ReadingLibraryPage({
  onOpenSettings,
  onWorkspaceActiveChange,
  onMockLockedChange,
  onGoWrongBook,
  initialPaperId = null,
  onConsumeInitialPaperId
}: ReadingLibraryPageProps): React.JSX.Element {
  const [papers, setPapers] = useState<ReadingPaperSummary[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [levelFilter, setLevelFilter] = useState<LevelFilter>('all')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [yearFilter, setYearFilter] = useState<'all' | number>('all')
  const [searchQuery, setSearchQuery] = useState('')

  const [activeSession, setActiveSession] = useState<{
    paperId: number
    scope: ReadingScope
    mode: 'mock' | 'practice'
    attemptId?: number
  } | null>(null)
  const [submittedSessionKey, setSubmittedSessionKey] = useState<string | null>(null)

  const activeSessionKey = activeSession
    ? `${activeSession.paperId}-${activeSession.scope}-${activeSession.mode}-${activeSession.attemptId ?? 'new'}`
    : null

  const loadPapers = useCallback(async () => {
    setError(null)
    try {
      const list = await call(() => window.api.reading.listPapers())
      setPapers(list)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }, [])

  useEffect(() => {
    void loadPapers()
  }, [loadPapers])

  useEffect(() => {
    if (initialPaperId !== null && initialPaperId > 0) {
      setSubmittedSessionKey(null)
      setActiveSession({ paperId: initialPaperId, scope: 'full', mode: 'practice' })
      onConsumeInitialPaperId?.()
    }
  }, [initialPaperId, onConsumeInitialPaperId])

  useEffect(() => {
    onWorkspaceActiveChange?.(Boolean(activeSession))
    return () => onWorkspaceActiveChange?.(false)
  }, [activeSession, onWorkspaceActiveChange])

  const isMockLocked = Boolean(
    activeSession &&
    activeSession.mode === 'mock' &&
    activeSession.attemptId === undefined &&
    submittedSessionKey !== activeSessionKey
  )

  useEffect(() => {
    onMockLockedChange?.(isMockLocked)
    return () => onMockLockedChange?.(false)
  }, [isMockLocked, onMockLockedChange])

  const years = useMemo(() => {
    if (!papers) return []
    return Array.from(new Set(papers.map((p) => p.year))).sort((a, b) => b - a)
  }, [papers])

  const yearOptions = useMemo<SelectOption[]>(
    () => [
      { value: 'all', label: '全部年份' },
      ...years.map((y) => ({ value: String(y), label: `${y} 年` }))
    ],
    [years]
  )

  const filtered = useMemo(() => {
    if (!papers) return null
    const q = searchQuery.trim().toLowerCase()
    return papers.filter((p) => {
      if (levelFilter !== 'all' && p.level !== levelFilter) return false
      if (statusFilter === 'practiced' && p.attemptCount === 0) return false
      if (statusFilter === 'unpracticed' && p.attemptCount > 0) return false
      if (yearFilter !== 'all' && p.year !== yearFilter) return false
      if (q && !p.title.toLowerCase().includes(q)) return false
      return true
    })
  }, [papers, levelFilter, statusFilter, yearFilter, searchQuery])

  const handleSubmittedChange = useCallback(
    (submitted: boolean) => {
      setSubmittedSessionKey(submitted ? activeSessionKey : null)
    },
    [activeSessionKey]
  )

  const runWithFilterTransition = useCallback((applyUpdate: () => void) => {
    runViewTransition({
      kind: 'filter',
      update: applyUpdate
    })
  }, [])

  const resetAllFilters = useCallback(() => {
    runWithFilterTransition(() => {
      setLevelFilter('all')
      setStatusFilter('all')
      setYearFilter('all')
      setSearchQuery('')
    })
  }, [runWithFilterTransition])

  if (activeSession && activeSessionKey) {
    return (
      <ReadingWorkspace
        key={activeSessionKey}
        paperId={activeSession.paperId}
        scope={activeSession.scope}
        mode={activeSession.mode}
        initialAttemptId={activeSession.attemptId}
        onSubmittedChange={handleSubmittedChange}
        onOpenSettings={onOpenSettings}
        onGoWrongBook={onGoWrongBook}
        onBack={() => {
          runViewTransition({
            kind: 'pop',
            update: () => {
              setSubmittedSessionKey(null)
              setActiveSession(null)
            }
          })
          void loadPapers()
        }}
      />
    )
  }

  const startSession = (
    paperId: number,
    scope: ReadingScope,
    mode: 'mock' | 'practice',
    attemptId?: number
  ): void => {
    runViewTransition({
      kind: 'push',
      update: () => {
        setSubmittedSessionKey(null)
        setActiveSession({ paperId, scope, mode, attemptId })
      }
    })
  }

  const hasActiveFilter =
    levelFilter !== 'all' ||
    statusFilter !== 'all' ||
    yearFilter !== 'all' ||
    searchQuery.trim().length > 0

  if (error) {
    return (
      <div>
        <PageHeader eyebrow="03 · READING" title="阅读理解" />
        <PageErrorState
          title="加载阅读真题库失败"
          message={error}
          onRetry={() => void loadPapers()}
        />
      </div>
    )
  }

  if (!papers) {
    return (
      <div>
        <PageHeader eyebrow="03 · READING" title="阅读理解" />
        <PageLoadingState title="正在加载四六级阅读理解题库…" />
      </div>
    )
  }

  const cet4Total = papers.filter((p) => p.level === 'CET4').length
  const cet6Total = papers.filter((p) => p.level === 'CET6').length

  return (
    <div>
      <PageHeader
        eyebrow="03 · READING"
        title="阅读理解"
        description={`共 ${papers.length} 套完整真题（CET-4 ${cet4Total} 套 + CET-6 ${cet6Total} 套）· 支持 选词填空 / 长篇匹配 / 仔细阅读 桌面双栏精练与 248.5 分制模考`}
        aside={`${papers.length} 套`}
      />

      <div className="space-y-5">
        {/* 筛选条 */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <Segmented
              aria-label="级别筛选"
              options={LEVEL_FILTERS}
              value={levelFilter}
              onChange={(next) => runWithFilterTransition(() => setLevelFilter(next))}
            />
            <Segmented
              aria-label="作答状态筛选"
              options={STATUS_FILTERS}
              value={statusFilter}
              onChange={(next) => runWithFilterTransition(() => setStatusFilter(next))}
            />
            <Select
              aria-label="年份筛选"
              size="sm"
              value={yearFilter === 'all' ? 'all' : String(yearFilter)}
              onChange={(e) => {
                const val = e.target.value
                runWithFilterTransition(() =>
                  setYearFilter(val === 'all' ? 'all' : Number(val))
                )
              }}
              options={yearOptions}
              containerClassName="w-28"
            />
            {hasActiveFilter && (
              <Button variant="ghost" size="sm" onClick={resetAllFilters} className="min-h-8">
                重置筛选
              </Button>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            <Input
              type="search"
              size="sm"
              aria-label="搜索阅读试卷"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="搜索年份或试卷名…"
              leftIcon={<SearchIcon size="sm" />}
              containerClassName="w-56"
            />
            <span className="tnum font-mono text-fine text-ink-3">
              {filtered ? `${filtered.length} 套` : ''}
            </span>
          </div>
        </div>

        {filtered && filtered.length === 0 ? (
          <EmptyState
            title="没有符合条件的阅读套卷"
            hint="尝试重置级别、年份或关键词筛选条件。"
            action={
              <Button size="sm" variant="subtle" onClick={resetAllFilters}>
                重置筛选
              </Button>
            }
          />
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {filtered?.map((paper) => {
              const mm = String(paper.month).padStart(2, '0')
              return (
                <Surface
                  key={paper.id}
                  elevation="raised"
                  padding="md"
                  className={cn(
                    'flex flex-col justify-between gap-3 transition-colors hover:border-accent/60'
                  )}
                >
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-baseline gap-2">
                        <span className="tnum font-display text-heading leading-none text-ink">
                          {paper.year}.{mm}
                        </span>
                        <Badge tone={paper.level === 'CET4' ? 'sectionA' : 'sectionB'}>
                          {paper.level === 'CET4' ? 'CET-4' : 'CET-6'}
                        </Badge>
                        <Badge tone="brand">第 {paper.setNo} 套</Badge>
                      </div>
                      {paper.lastScore !== null ? (
                        <Badge tone="ok" className="tnum">
                          最近 {paper.lastScore.toFixed(1)} / 248.5
                        </Badge>
                      ) : (
                        <Badge tone="neutral">未作答</Badge>
                      )}
                    </div>

                    <p className="text-fine text-ink-2">
                      30 题完整阅读（选词 26–35 · 匹配 36–45 · 仔细阅读 46–55）
                    </p>

                    {paper.attemptCount > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 text-micro text-ink-3">
                        {paper.sectionAccuracy
                          .filter((s) => s.total > 0)
                          .map((s) => (
                            <span
                              key={s.code}
                              className="tnum rounded-xs border border-line bg-surface-sunken px-2 py-0.5 font-mono"
                            >
                              {s.code}: {Math.round((s.correct / s.total) * 100)}%
                            </span>
                          ))}
                      </div>
                    )}
                  </div>

                  <div className="space-y-2 border-t border-line pt-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        size="sm"
                        variant="primary"
                        onClick={() => startSession(paper.id, 'full', 'mock')}
                      >
                        整卷模考 (40m)
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => startSession(paper.id, 'full', 'practice')}
                      >
                        整卷精练
                      </Button>
                      {paper.lastAttemptId !== null && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            startSession(paper.id, 'full', 'practice', paper.lastAttemptId!)
                          }
                        >
                          查看复盘
                        </Button>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 text-caption">
                      <span className="text-ink-3">分篇精练：</span>
                      {(
                        [
                          ['A', '选词 A'],
                          ['B', '匹配 B'],
                          ['C1', '精读 C1'],
                          ['C2', '精读 C2']
                        ] as const
                      ).map(([code, label]) => (
                        <Button
                          key={code}
                          size="xs"
                          variant="subtle"
                          onClick={() => startSession(paper.id, code, 'practice')}
                          className="border border-line bg-surface-sunken text-ink-2 hover:border-accent hover:text-accent"
                        >
                          {label}
                        </Button>
                      ))}
                    </div>
                  </div>
                </Surface>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
