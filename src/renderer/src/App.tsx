import { useCallback, useEffect, useRef, useState } from 'react'
import type { AttemptMode, PaperSummary } from '@shared/types/domain'
import { call } from './lib/ipc'
import { cn } from './lib/cn'
import { Button, Card, EmptyState, SectionLabel, Spinner } from './components/ui'
import PlayerPage from './pages/PlayerPage'
import WrongBookPage from './pages/WrongBookPage'
import VocabPage from './pages/VocabPage'
import StatsPage from './pages/StatsPage'
import SettingsModal from './components/settings/SettingsModal'

type Tab = 'library' | 'wrongbook' | 'vocab' | 'stats'
type LevelFilter = 'all' | 'CET6' | 'CET4'

interface ActivePaperSession {
  paperId: number
  mode: AttemptMode
}

const LEVEL_FILTERS: { id: LevelFilter; label: string }[] = [
  { id: 'all', label: '全部' },
  { id: 'CET6', label: 'CET-6' },
  { id: 'CET4', label: 'CET-4' }
]

function normalizePaperLevel(paper: PaperSummary): 'CET4' | 'CET6' {
  const lv = (paper.level ?? '').toUpperCase()
  if (lv === 'CET4' || paper.title.toUpperCase().includes('CET-4')) return 'CET4'
  return 'CET6'
}

const TABS: { id: Tab; label: string }[] = [
  { id: 'library', label: '真题库' },
  { id: 'wrongbook', label: '错题本' },
  { id: 'vocab', label: '生词本' },
  { id: 'stats', label: '统计' }
]

function minutes(durationMs: number | null): string | null {
  if (durationMs === null || durationMs <= 0) return null
  return `${Math.round(durationMs / 60000)} 分钟`
}

function PaperCard({
  paper,
  onPractice,
  onMock
}: {
  paper: PaperSummary
  onPractice: () => void
  onMock: () => void
}): React.JSX.Element {
  const duration = minutes(paper.durationMs)
  const level = normalizePaperLevel(paper)
  const isCet4 = level === 'CET4'
  return (
    <div className="group relative flex flex-col justify-between overflow-hidden rounded-card border border-line bg-surface p-5 text-left shadow-card transition-all duration-200 hover:-translate-y-1 hover:border-brand-300 hover:shadow-float">
      <div
        className={cn(
          'absolute top-0 inset-x-0 h-1 bg-gradient-to-r opacity-70 transition-opacity group-hover:opacity-100',
          isCet4 ? 'from-emerald-500 via-teal-500 to-cyan-400' : 'from-brand-500 via-indigo-500 to-sky-400'
        )}
      />

      <div>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-baseline gap-2">
            <span className="tnum text-[18px] font-semibold tracking-tight text-ink">
              {paper.year}.{String(paper.month).padStart(2, '0')}
            </span>
            <span className="rounded-full border border-brand-200/60 bg-brand-50 px-2 py-0.5 text-[11px] font-medium text-brand-700">
              第 {paper.setNo} 套
            </span>
          </div>
          <span
            className={cn(
              'shrink-0 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold tracking-wide',
              isCet4
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700'
                : 'border-brand-500/30 bg-brand-50 text-brand-700'
            )}
          >
            {isCet4 ? 'CET-4' : 'CET-6'}
          </span>
        </div>

        <div className="mt-5 flex items-end justify-between gap-3 border-t border-line/50 pt-3">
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
      </div>

      <div className="mt-4 flex items-center gap-2 border-t border-line/40 pt-3">
        <button
          type="button"
          onClick={onPractice}
          className="flex-1 rounded-ctl border border-line bg-surface-sunken/60 py-1.5 text-center text-[12px] font-medium text-ink-2 transition-colors hover:border-brand-300 hover:bg-surface hover:text-ink"
        >
          练习
        </button>
        <button
          type="button"
          onClick={onMock}
          className="flex-1 rounded-ctl border border-brand-500/40 bg-brand-50 py-1.5 text-center text-[12px] font-medium text-brand-700 transition-colors hover:border-brand-500 hover:bg-brand-100 hover:text-brand-800"
        >
          模考
        </button>
      </div>
    </div>
  )
}

export default function App(): React.JSX.Element {
  const [papers, setPapers] = useState<PaperSummary[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [activeSession, setActiveSession] = useState<ActivePaperSession | null>(null)
  const [tab, setTab] = useState<Tab>('library')
  const [levelFilter, setLevelFilter] = useState<LevelFilter>('all')
  const [isSettingsOpen, setIsSettingsOpen] = useState(false)

  const loadSeqRef = useRef(0)

  const loadPapers = useCallback(() => {
    const seq = ++loadSeqRef.current
    setError(null)
    call(() => window.api.paper.list())
      .then((list) => {
        if (seq === loadSeqRef.current) setPapers(list)
      })
      .catch((e: unknown) => {
        if (seq === loadSeqRef.current) {
          setError(e instanceof Error ? e.message : String(e))
        }
      })
  }, [])

  useEffect(() => {
    loadPapers()
  }, [loadPapers])

  // 交卷会改变该卷的「最近得分」，回到列表必须重拉，否则还是进卷前的旧值
  const backToList = useCallback(() => {
    setActiveSession(null)
    loadPapers()
  }, [loadPapers])

  if (activeSession !== null) {
    return (
      <>
        <PlayerPage
          paperId={activeSession.paperId}
          mode={activeSession.mode}
          onBack={backToList}
          onGoWrongBook={() => {
            setActiveSession(null)
            setTab('wrongbook')
            loadPapers()
          }}
          onOpenSettings={() => setIsSettingsOpen(true)}
        />
        <SettingsModal
          isOpen={isSettingsOpen}
          onClose={() => setIsSettingsOpen(false)}
          lockPreferences={activeSession.mode === 'mock'}
        />
      </>
    )
  }

  return (
    <div className="min-h-full bg-canvas">
      <div className="mx-auto max-w-[1360px] px-8 py-8 lg:px-12 lg:py-10">
        <header className="mb-9">
          <div className="flex items-center justify-between">
            <div>
              <h1 className="text-[22px] font-medium tracking-tight text-ink">CET6 听力训练</h1>
              <p className="mt-1 text-[13px] text-ink-3">
                真题播放 · 逐句同步 · 自动评分 · 错题回顾 · AI 名师解析
              </p>
            </div>
            <button
              type="button"
              onClick={() => setIsSettingsOpen(true)}
              className="flex items-center gap-1.5 rounded-ctl border border-line bg-surface px-3 py-1.5 text-[12px] text-ink-2 hover:bg-surface-sunken hover:text-ink transition-colors shadow-xs"
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              >
                <circle cx="12" cy="12" r="3" />
                <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
              </svg>
              模型与设置
            </button>
          </div>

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
          {tab === 'library' && (() => {
            const filteredPapers =
              papers === null
                ? null
                : levelFilter === 'all'
                  ? papers
                  : papers.filter((p) => normalizePaperLevel(p) === levelFilter)

            return (
              <>
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                  <SectionLabel
                    aside={filteredPapers ? `${filteredPapers.length} 套` : undefined}
                  >
                    真题库
                  </SectionLabel>

                  {papers && papers.length > 0 && (
                    <div className="inline-flex items-center gap-1 rounded-lg border border-line/70 bg-surface-sunken/70 p-1">
                      {LEVEL_FILTERS.map((f) => {
                        const active = levelFilter === f.id
                        return (
                          <button
                            key={f.id}
                            type="button"
                            onClick={() => setLevelFilter(f.id)}
                            className={cn(
                              'rounded-md px-2.5 py-1 text-[12px] transition-colors',
                              active
                                ? 'bg-surface font-medium text-ink shadow-xs'
                                : 'text-ink-3 hover:text-ink'
                            )}
                          >
                            {f.label}
                          </button>
                        )
                      })}
                    </div>
                  )}
                </div>

                {error && (
                  <Card className="border-bad/30 bg-bad-soft">
                    <p className="text-[13px] text-bad">加载失败：{error}</p>
                  </Card>
                )}

                {!error && filteredPapers === null && (
                  <div className="flex items-center justify-center gap-2 py-20 text-[13px] text-ink-3">
                    <Spinner />
                    正在读取题库…
                  </div>
                )}

                {!error && filteredPapers !== null && papers!.length === 0 && (
                  <EmptyState
                    title="题库还是空的"
                    hint="应用未检测到真题音频素材。您可以点击下方按钮一键打开本地素材目录放入真题，或参考使用手册导入。"
                    action={
                      <div className="flex items-center gap-3">
                        <Button
                          variant="primary"
                          onClick={() => {
                            window.api.app?.openAssetsFolder?.().catch(() => {})
                          }}
                        >
                          打开本地素材目录
                        </Button>
                        <Button variant="subtle" onClick={loadPapers}>
                          重新检测题库
                        </Button>
                      </div>
                    }
                  />
                )}

                {!error && filteredPapers !== null && papers!.length > 0 && filteredPapers.length === 0 && (
                  <EmptyState
                    title={`暂无 ${levelFilter === 'CET4' ? 'CET-4' : 'CET-6'} 真题`}
                    hint="当前筛选级别下没有试卷，可以切换为「全部」查看已有真题。"
                    action={
                      <Button variant="subtle" onClick={() => setLevelFilter('all')}>
                        查看全部真题
                      </Button>
                    }
                  />
                )}

                {!error && filteredPapers !== null && filteredPapers.length > 0 && (
                  <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
                    {filteredPapers.map((paper) => (
                      <PaperCard
                        key={paper.id}
                        paper={paper}
                        onPractice={() => setActiveSession({ paperId: paper.id, mode: 'practice' })}
                        onMock={() => setActiveSession({ paperId: paper.id, mode: 'mock' })}
                      />
                    ))}
                  </div>
                )}
              </>
            )
          })()}

          {tab === 'wrongbook' && <WrongBookPage onGoLibrary={() => setTab('library')} />}
          {tab === 'vocab' && <VocabPage onGoLibrary={() => setTab('library')} />}
          {tab === 'stats' && <StatsPage onGoLibrary={() => setTab('library')} />}
        </main>
      </div>
      <SettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        lockPreferences={false}
      />
    </div>
  )
}
