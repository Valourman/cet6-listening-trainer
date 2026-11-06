import { useState } from 'react'
import { MIN_LOOP_MS, usePlayerStore } from '../../stores/player.store'
import { formatClock, formatSpan } from '../../lib/format'

/**
 * A-B 复读控制。
 *
 * 刻意不订阅 currentTimeMs：打点只需要点击瞬间的时间，用 getState() 现取即可，
 * 否则这个组件会跟着播放每秒重渲染 10 次。
 */
export default function LoopControls(): React.JSX.Element {
  const loopRegion = usePlayerStore((s) => s.loopRegion)
  const pendingAMs = usePlayerStore((s) => s.pendingAMs)
  const [hint, setHint] = useState<string | null>(null)

  const anchorMs = pendingAMs ?? loopRegion?.startMs ?? null

  const markA = (): void => {
    setHint(null)
    const store = usePlayerStore.getState()
    store.markA(Math.round(store.currentTimeMs))
  }

  const markB = (): void => {
    const store = usePlayerStore.getState()
    const ok = store.markB(Math.round(store.currentTimeMs))
    setHint(ok ? null : `B 点需在 A 点之后至少 ${MIN_LOOP_MS / 1000} 秒`)
  }

  const clear = (): void => {
    setHint(null)
    usePlayerStore.getState().clearLoop()
  }

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <span className="text-xs font-medium text-slate-500">A-B 复读</span>

      <button
        type="button"
        onClick={markA}
        title="设 A 点（快捷键 [）"
        className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:border-brand-500 hover:text-brand-600"
      >
        设 A <span className="ml-0.5 font-mono text-[10px] text-slate-400">[</span>
      </button>

      <button
        type="button"
        onClick={markB}
        disabled={anchorMs === null}
        title={anchorMs === null ? '请先设 A 点' : '设 B 点（快捷键 ]）'}
        className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:border-brand-500 hover:text-brand-600 disabled:cursor-not-allowed disabled:border-slate-100 disabled:text-slate-300"
      >
        设 B <span className="ml-0.5 font-mono text-[10px] text-slate-400">]</span>
      </button>

      <button
        type="button"
        onClick={clear}
        disabled={anchorMs === null && loopRegion === null}
        title="清除 A-B（快捷键 Esc）"
        className="rounded-md px-2 py-1 text-xs text-slate-400 transition-colors hover:text-red-500 disabled:cursor-not-allowed disabled:text-slate-200"
      >
        清除
      </button>

      <div className="flex items-center gap-2 font-mono text-xs tabular-nums text-slate-500">
        <span>
          A <span className={anchorMs === null ? 'text-slate-300' : 'text-slate-800'}>
            {anchorMs === null ? '--:--' : formatClock(anchorMs)}
          </span>
        </span>
        <span>
          B{' '}
          <span className={loopRegion ? 'text-slate-800' : 'text-slate-300'}>
            {loopRegion ? formatClock(loopRegion.endMs) : '--:--'}
          </span>
        </span>
        {loopRegion && (
          <span className="rounded bg-brand-50 px-1.5 py-0.5 text-brand-600">
            {formatSpan(loopRegion.endMs - loopRegion.startMs)}
          </span>
        )}
      </div>

      {hint && <span className="text-xs text-amber-600">{hint}</span>}
      {!loopRegion && anchorMs !== null && !hint && (
        <span className="text-xs text-slate-400">A 点已打，播放到终点再设 B</span>
      )}
    </div>
  )
}
