/**
 * 本地自然日工具（主进程 / 渲染进程共享，禁止引入 Node/Electron API）。
 *
 * 约定：
 * - 数据库底层时间戳仍严格存 ISO 8601 UTC 字符串；
 * - 凡涉及「按天统计 / 连续打卡 / 词书今日配额 / 备份文件名日期 / 考期倒计时」，
 *   统一转换到本机本地自然日（YYYY-MM-DD），避免 UTC+8 凌晨 00:00–07:59 跨天错位。
 */

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

/** 格式化为本机本地自然日 YYYY-MM-DD */
export function formatLocalDate(date: Date = new Date()): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
}

/** 将 ISO 8601 时间戳转换为本机本地自然日 YYYY-MM-DD；非法字符串返回 null */
export function isoToLocalDate(iso: string | null | undefined): string | null {
  if (!iso) return null
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  return formatLocalDate(d)
}

/** 对本地自然日字符串 YYYY-MM-DD 增减指定天数（使用 UTC 整日算术避开 DST 偏移） */
export function addLocalDays(localDateStr: string, deltaDays: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(localDateStr)
  if (!m) return localDateStr
  const utc = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + deltaDays))
  return `${utc.getUTCFullYear()}-${pad2(utc.getUTCMonth() + 1)}-${pad2(utc.getUTCDate())}`
}

/** 计算两个 YYYY-MM-DD 之间的自然日差（target - base），彻底免疫夏令时 23h/25h 偏移 */
export function diffCalendarDays(targetDateStr: string, baseDateStr: string): number | null {
  const t = /^(\d{4})-(\d{2})-(\d{2})$/.exec(targetDateStr)
  const b = /^(\d{4})-(\d{2})-(\d{2})$/.exec(baseDateStr)
  if (!t || !b) return null
  const targetMs = Date.UTC(Number(t[1]), Number(t[2]) - 1, Number(t[3]))
  const baseMs = Date.UTC(Number(b[1]), Number(b[2]) - 1, Number(b[3]))
  return Math.round((targetMs - baseMs) / 86_400_000)
}
