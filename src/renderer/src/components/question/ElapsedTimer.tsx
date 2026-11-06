import { useEffect, useState } from 'react'
import { formatClock } from '../../lib/format'

interface ElapsedTimerProps {
  /** 开考时刻（毫秒时间戳） */
  startedAt: number
}

/**
 * 正计时器。刻意做成叶子组件并自己持有 interval：
 * 若把「每秒 setState」放在 PlayerPage 里，整页（含波形、原文 200 行）会每秒重渲染一次。
 */
export default function ElapsedTimer({ startedAt }: ElapsedTimerProps): React.JSX.Element {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    setNow(Date.now())
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [startedAt])

  const elapsed = startedAt > 0 ? Math.max(0, now - startedAt) : 0

  return (
    <span className="flex items-center gap-1.5 font-mono text-sm font-semibold text-slate-700 tabular-nums">
      <svg
        viewBox="0 0 24 24"
        className="h-3.5 w-3.5 text-slate-400"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v5l3 2" />
      </svg>
      {formatClock(elapsed)}
    </span>
  )
}
