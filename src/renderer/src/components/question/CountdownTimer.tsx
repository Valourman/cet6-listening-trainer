import { useEffect, useState } from 'react'
import { formatClock } from '../../lib/format'
import { usePlayerStore } from '../../stores/player.store'

interface CountdownTimerProps {
  /** 音频总时长（毫秒） */
  totalDurationMs: number
}

/**
 * 模考倒计时器：按 audio_assets.duration_ms - currentTimeMs 倒计剩余时间。
 * 叶子组件内自持刷新，避免高频驱动 PlayerPage 重渲染。
 */
export default function CountdownTimer({
  totalDurationMs
}: CountdownTimerProps): React.JSX.Element {
  const [remainingMs, setRemainingMs] = useState(() => {
    const { currentTimeMs, durationMs } = usePlayerStore.getState()
    const total = totalDurationMs > 0 ? totalDurationMs : durationMs
    return Math.max(0, total - currentTimeMs)
  })

  useEffect(() => {
    const update = (): void => {
      const { currentTimeMs, durationMs } = usePlayerStore.getState()
      const total = totalDurationMs > 0 ? totalDurationMs : durationMs
      const left = Math.max(0, total - currentTimeMs)
      setRemainingMs(left)
    }

    update()
    const timer = window.setInterval(update, 500)
    return () => window.clearInterval(timer)
  }, [totalDurationMs])

  return (
    <span className="flex items-baseline gap-1.5">
      <span className="text-[11px] text-ink-3">剩余</span>
      <span className="text-[13px] tnum font-semibold text-brand-600">
        {formatClock(remainingMs)}
      </span>
    </span>
  )
}
