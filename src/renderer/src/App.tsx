import { useCallback, useEffect, useState } from 'react'
import type { AppHealth, PaperSummary } from '@shared/types/domain'
import { call } from './lib/ipc'
import PlayerPage from './pages/PlayerPage'

const MILESTONES = [
  { id: 'M0', name: '工程底座', desc: '三层进程接线、类型契约、构建链路', done: true },
  { id: 'M1', name: '数据层', desc: 'SQLite 建表、Repository、批量导入', done: false },
  { id: 'M2', name: '播放器', desc: '波形、倍速、A-B 复读、逐句同步', done: false },
  { id: 'M3', name: '作答与评分', desc: '答题卡、计时、自动判分与转换分', done: false },
  { id: 'M4', name: '错题与统计', desc: '错题本、标签、ECharts 可视化', done: false },
  { id: 'M5', name: 'AI 助手', desc: '错题解析、长难句、复习计划', done: false }
]

function Row({ label, value }: { label: string; value: string }): React.JSX.Element {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-slate-100 py-2.5 last:border-0">
      <span className="shrink-0 text-sm text-slate-500">{label}</span>
      <span className="selectable truncate text-right font-mono text-sm text-slate-800" title={value}>
        {value}
      </span>
    </div>
  )
}

function formatDuration(durationMs: number | null): string {
  if (durationMs === null || durationMs <= 0) return '—'
  return `${Math.round(durationMs / 60000)} 分钟`
}

function paperLabel(paper: PaperSummary): string {
  return `${paper.year}年${paper.month}月 第${paper.setNo}套`
}

export default function App(): React.JSX.Element {
  const [health, setHealth] = useState<AppHealth | null>(null)
  const [error, setError] = useState<string | null>(null)

  const [papers, setPapers] = useState<PaperSummary[] | null>(null)
  const [papersError, setPapersError] = useState<string | null>(null)

  // 视图切换用最朴素的 state：本阶段只有「列表 / 播放器」两屏，不值得引路由
  const [activePaperId, setActivePaperId] = useState<number | null>(null)

  useEffect(() => {
    window.api
      .health()
      .then(setHealth)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
  }, [])

  const loadPapers = useCallback(() => {
    call(() => window.api.paper.list())
      .then(setPapers)
      .catch((e: unknown) => setPapersError(e instanceof Error ? e.message : String(e)))
  }, [])

  useEffect(() => {
    loadPapers()
  }, [loadPapers])

  // 交卷会改变该卷的「最近得分」，回到列表时必须重拉，否则显示的还是进卷前的旧值
  const backToList = useCallback(() => {
    setActivePaperId(null)
    loadPapers()
  }, [loadPapers])

  if (activePaperId !== null) {
    return <PlayerPage paperId={activePaperId} onBack={backToList} />
  }

  return (
    <div className="min-h-full bg-slate-50 px-8 py-10 text-slate-900">
      <div className="mx-auto max-w-5xl">
        <header className="mb-8">
          <div className="mb-2 flex items-center gap-3">
            <span className="rounded-md bg-brand-500 px-2 py-0.5 text-xs font-semibold tracking-wide text-white">
              M0
            </span>
            <span className="text-xs font-medium uppercase tracking-widest text-slate-400">
              工程底座已就绪
            </span>
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">CET6 听力训练</h1>
          <p className="mt-1.5 text-sm text-slate-500">
            真题播放 · 逐句同步高亮 · 自动评分 · 错题本 · AI 解析
          </p>
        </header>

        <div className="grid gap-6 md:grid-cols-5">
          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm md:col-span-3">
            <h2 className="mb-1 text-sm font-semibold text-slate-800">运行时自检</h2>
            <p className="mb-3 text-xs text-slate-400">
              数据经主进程 IPC 返回，链路打通即代表 preload 桥接正常
            </p>

            {error && (
              <div className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">
                自检失败：{error}
              </div>
            )}

            {!health && !error && <div className="py-6 text-sm text-slate-400">检测中…</div>}

            {health && (
              <div>
                <Row label="应用版本" value={health.appVersion} />
                <Row label="Electron" value={health.electronVersion} />
                <Row label="Node" value={health.nodeVersion} />
                <Row label="平台" value={health.platform} />
                <Row label="数据库" value={health.dbReady ? '已初始化' : '未初始化'} />
                <Row label="试卷数量" value={String(health.paperCount)} />
                <Row label="素材目录" value={health.assetsRoot} />
                <Row label="素材目录存在" value={health.assetsRootExists ? '是' : '否'} />
              </div>
            )}
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm md:col-span-2">
            <h2 className="mb-3 text-sm font-semibold text-slate-800">里程碑</h2>
            <ol className="space-y-2.5">
              {MILESTONES.map((m) => (
                <li key={m.id} className="flex gap-2.5">
                  <span
                    className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${
                      m.done ? 'bg-emerald-500 text-white' : 'bg-slate-100 text-slate-400'
                    }`}
                  >
                    {m.done ? '✓' : m.id.slice(1)}
                  </span>
                  <div className="min-w-0">
                    <div
                      className={`text-sm ${m.done ? 'font-medium text-slate-800' : 'text-slate-600'}`}
                    >
                      {m.name}
                    </div>
                    <div className="text-xs leading-relaxed text-slate-400">{m.desc}</div>
                  </div>
                </li>
              ))}
            </ol>
          </section>
        </div>

        <section className="mt-6 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-3 flex items-baseline justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-800">试卷列表</h2>
              <p className="mt-0.5 text-xs text-slate-400">数据来自 SQLite，经 paper:list 通道返回</p>
            </div>
            {papers && papers.length > 0 && (
              <span className="shrink-0 text-xs text-slate-400">共 {papers.length} 套</span>
            )}
          </div>

          {papersError && (
            <div className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">
              加载失败：{papersError}
            </div>
          )}

          {!papersError && papers === null && (
            <div className="py-8 text-center text-sm text-slate-400">加载中…</div>
          )}

          {!papersError && papers !== null && papers.length === 0 && (
            <div className="rounded-lg border border-dashed border-slate-200 px-4 py-10 text-center">
              <p className="text-sm text-slate-500">尚未导入试卷</p>
              <p className="mt-1.5 text-xs text-slate-400">
                执行{' '}
                <code className="rounded bg-slate-100 px-1 py-0.5 font-mono">npm run ingest</code>{' '}
                导入真题素材
              </p>
            </div>
          )}

          {!papersError && papers !== null && papers.length > 0 && (
            <ul className="divide-y divide-slate-100">
              {papers.map((paper) => (
                <li key={paper.id}>
                  <button
                    type="button"
                    onClick={() => setActivePaperId(paper.id)}
                    className="group flex w-full flex-wrap items-center justify-between gap-3 py-3 text-left transition-colors hover:bg-slate-50"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-800 group-hover:text-brand-600">
                        {paperLabel(paper)}
                      </div>
                      <div className="mt-0.5 truncate text-xs text-slate-400" title={paper.title}>
                        {paper.title}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2 text-xs text-slate-500">
                      <span className="rounded-md bg-slate-100 px-2 py-1">
                        {paper.questionCount} 题
                      </span>
                      <span className="rounded-md bg-slate-100 px-2 py-1">
                        {formatDuration(paper.durationMs)}
                      </span>
                      <span
                        className={`rounded-md px-2 py-1 ${
                          paper.lastScore === null
                            ? 'bg-slate-100 text-slate-400'
                            : 'bg-emerald-50 text-emerald-700'
                        }`}
                      >
                        最近得分 {paper.lastScore === null ? '—' : paper.lastScore.toFixed(1)}
                      </span>
                      <span className="text-slate-300 transition-colors group-hover:text-brand-500">
                        ›
                      </span>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <p className="mt-6 text-xs text-slate-400">
          下一步：执行 <code className="rounded bg-slate-200/70 px-1 py-0.5">npm install</code> 后运行{' '}
          <code className="rounded bg-slate-200/70 px-1 py-0.5">npm run dev</code>。
          架构与数据模型见 <code className="rounded bg-slate-200/70 px-1 py-0.5">docs/</code>。
        </p>
      </div>
    </div>
  )
}
