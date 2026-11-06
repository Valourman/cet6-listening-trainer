import { useState } from 'react'
import { MIN_LOOP_MS, usePlayerStore } from '../../stores/player.store'
import { formatClock } from '../../lib/format'
import { Button } from '../ui'
import { cn } from '../../lib/cn'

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
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
      <span className="mr-1 text-[11px] text-ink-3">A-B 复读</span>

      <Button
        size="sm"
        variant="subtle"
        onClick={markA}
        title="设 A 点（快捷键 [）"
      >
        设 A
        <span className="font-mono text-[11px] text-ink-4">[</span>
      </Button>

      <Button
        size="sm"
        variant="subtle"
        onClick={markB}
        disabled={anchorMs === null}
        title={anchorMs === null ? '请先设 A 点' : '设 B 点（快捷键 ]）'}
      >
        设 B
        <span className="font-mono text-[11px] text-ink-4">]</span>
      </Button>

      <Button
        size="sm"
        variant="ghost"
        onClick={clear}
        disabled={anchorMs === null && loopRegion === null}
        title="清除 A-B（快捷键 Esc）"
      >
        清除
      </Button>

      {hint && <span className="text-[11px] text-warn">{hint}</span>}
      {!loopRegion && anchorMs !== null && !hint && (
        <span className="text-[11px] text-ink-4">A 点已打，播放到终点再设 B</span>
      )}

      <span
        className={cn(
          'ml-auto shrink-0 text-[11px] tnum',
          anchorMs === null ? 'text-ink-4' : 'text-ink-3'
        )}
      >
        A {anchorMs === null ? '—' : formatClock(anchorMs)}
        <span className="mx-1.5 text-ink-4">→</span>
        B {loopRegion ? formatClock(loopRegion.endMs) : '—'}
      </span>
    </div>
  )
}
