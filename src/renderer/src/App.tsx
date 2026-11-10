import { useCallback, useEffect, useState } from 'react'
import type { PaperSummary } from '@shared/types/domain'
import { call } from './lib/ipc'
import { cn } from './lib/cn'
import { Card, EmptyState, SectionLabel, Spinner } from './components/ui'
import PlayerPage from './pages/PlayerPage'
import WrongBookPage from './pages/WrongBookPage'
import StatsPage from './pages/StatsPage'
import SettingsPage from './pages/SettingsPage'

type Tab = 'library' | 'wrongbook' | 'stats' | 'settings'

const TABS: { id: Tab; label: string }[] = [
  { id: 'library', label: '真题库' },
  { id: 'wrongbook', label: '错题本' },
  { id: 'stats', label: '统计' },
  { id: 'settings', label: '设置' }
]

function minutes(durationMs: number | null): string | null {
  if (durationMs === null || durationMs <= 0) return null
  return `${Math.round(durationMs / 60000)} 分钟`
}

function PaperCard({
  paper,
  onOpen
}: {
  paper: PaperSummary
  onOpen: () => void
}): React.JSX.Element {
  const duration = minutes(paper.durationMs)
  return (
    <button
      type="button"
      onClick={onOpen}
      className="group relative flex flex-col overflow-hidden rounded-card border border-line bg-surface p-5 text-left shadow-card transition-all duration-200 hover:-translate-y-1 hover:border-brand-300 hover:shadow-float"
    >
      <div className="absolute top-0 inset-x-0 h-1 bg-gradient-to-r from-brand-500 via-indigo-500 to-sky-400 opacity-70 transition-opacity group-hover:opacity-100" />

      <div className="flex items-center justify-between gap-2">
        <div className="flex items-baseline gap-2">
          <span className="tnum text-[18px] font-semibold tracking-tight text-ink">
            {paper.year}.{String(paper.month).padStart(2, '0')}
          </span>
          <span className="rounded-full border border-brand-200/60 bg-brand-50 px-2 py-0.5 text-[11px] font-medium text-brand-700">
            第 {paper.setNo} 套
          </span>
        </div>
        <span className="text-ink-4 transition-colors group-hover:text-brand-500">
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path
              d="M6 3.5L10.5 8L6 12.5"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </span>
      </div>

      <div className="mt-6 flex items-end justify-between gap-3 border-t border-line/50 pt-3">
        <div className="min-w-0 text-[12px] text-ink-3">
          {paper.questionCount} 题{duration && ` · ${duration}`}
        </div>
        <div className="shrink-0 text-right">
          {paper.lastScore === null ? (
            <span className="rounded-md bg-surface-sunken px-2 py-0.5 text-[11px] text-ink-4">
              未作答
            </span>
          ) : (
            <div className="flex items-baseline gap-1">
              <span className="text-[11px] text-ink-4">得分</span>
              <span className="tnum text-[16px] font-semibold text-brand-600">
                {paper.lastScore.toFixed(1)}
              </span>
            </div>
          )}
        </div>
      </div>
    </button>
  )
}

export default function App(): React.JSX.Element {
  const [papers, setPapers] = useState<PaperSummary[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [activePaperId, setActivePaperId] = useState<number | null>(null)
  const [tab, setTab] = useState<Tab>('library')

  const loadPapers = useCallback(() => {
    setError(null)
    call(() => window.api.paper.list())
      .then(setPapers)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
  }, [])

  useEffect(() => {
    loadPapers()
  }, [loadPapers])

  // 交卷会改变该卷的「最近得分」，回到列表必须重拉，否则还是进卷前的旧值
  const backToList = useCallback(() => {
    setActivePaperId(null)
    loadPapers()
  }, [loadPapers])

  if (activePaperId !== null) {
    return <PlayerPage paperId={activePaperId} onBack={backToList} />
  }

  return (
    <div className="min-h-full bg-canvas">
      <div className="mx-auto max-w-[1360px] px-8 py-8 lg:px-12 lg:py-10">
        <header className="mb-9">
          <h1 className="text-[22px] font-medium tracking-tight text-ink">CET6 听力训练</h1>
          <p className="mt-1 text-[13px] text-ink-3">
            真题播放 · 逐句同步 · 自动评分 · 错题回顾
          </p>

          <nav className="mt-6 inline-flex items-center gap-1.5 rounded-xl border border-line/60 bg-surface-sunken/80 p-1.5 shadow-inner">
            {TABS.map((t) => {
              const active = tab === t.id
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={cn(
                    'rounded-lg px-4 py-2 text-[13px] transition-all duration-150',
                    active
                      ? 'bg-surface font-semibold text-brand-600 shadow-sm ring-1 ring-line/50'
                      : 'text-ink-3 hover:bg-surface/50 hover:text-ink-2'
                  )}
                >
                  {t.label}
                </button>
              )
            })}
          </nav>
        </header>

        <main className="rise">
          {tab === 'library' && (
            <>
              <SectionLabel aside={papers ? `${papers.length} 套` : undefined}>真题库</SectionLabel>

              {error && (
                <Card className="border-bad/30 bg-bad-soft">
                  <p className="text-[13px] text-bad">加载失败：{error}</p>
                </Card>
              )}

              {!error && papers === null && (
                <div className="flex items-center justify-center gap-2 py-20 text-[13px] text-ink-3">
                  <Spinner />
                  正在读取题库…
                </div>
              )}

              {!error && papers !== null && papers.length === 0 && (
                <EmptyState
                  title="题库还是空的"
                  hint="把真题素材放进 assets/raw/cet6/，然后运行 npm run ingest 导入。"
                />
              )}

              {!error && papers !== null && papers.length > 0 && (
                <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
                  {papers.map((paper) => (
                    <PaperCard
                      key={paper.id}
                      paper={paper}
                      onOpen={() => setActivePaperId(paper.id)}
                    />
                  ))}
                </div>
              )}
            </>
          )}

          {tab === 'wrongbook' && <WrongBookPage onGoLibrary={() => setTab('library')} />}
          {tab === 'stats' && <StatsPage onGoLibrary={() => setTab('library')} />}
          {tab === 'settings' && <SettingsPage />}
        </main>
      </div>
    </div>
  )
}
