/** 毫秒 → `mm:ss`，超过一小时用 `h:mm:ss`。用于时间码和 A/B 打点显示。 */
export function formatClock(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '00:00'

  const totalSeconds = Math.floor(ms / 1000)
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60

  const pad = (n: number): string => String(n).padStart(2, '0')
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${pad(minutes)}:${pad(seconds)}`
}

/** 毫秒 → `1.24s`，A-B 区间长度用 */
export function formatSpan(ms: number): string {
  return `${(ms / 1000).toFixed(2)}s`
}
