import type { TranscriptLine } from '@shared/types/domain'

/**
 * 高亮前移补偿（毫秒）。
 *
 * ASR 的词边界比实际发音略早，VAD 又把句首静音裁掉一段，两处叠加会让字幕
 * 先于声音出现。实测补偿 150ms 后，人眼才察觉不到「字幕抢跑」。
 */
export const HIGHLIGHT_LEAD_MS = 150

/**
 * 求 currentTimeMs 对应的句子 id。
 *
 * 每秒会被调用 10 次，所以必须是 O(log n) 的二分查找，不能线性扫描。
 * 返回 `null` 的三种情况：
 * 1. 这套卷没有逐句数据；
 * 2. 还没播到第一句（听力开头是试音与题目说明）；
 * 3. 命中的是 `aligned === 0` 的插值句——它的时间误差是秒级的，高亮它只会让
 *    字幕乱跳，宁可这一句不亮。注意这里**不回退**到上一句：回退会让高亮
 *    停在前一句上，视觉上同样是错的。
 *
 * @param sorted 按 `startMs` 升序排列的句子（跨 Section 压平），长度可为 0
 */
export function pickActiveSentenceId(
  currentTimeMs: number,
  sorted: TranscriptLine[]
): number | null {
  if (sorted.length === 0) return null

  const target = currentTimeMs + HIGHLIGHT_LEAD_MS
  let low = 0
  let high = sorted.length - 1
  let hit = -1

  while (low <= high) {
    const mid = (low + high) >> 1
    const line = sorted[mid]
    if (!line) break
    if (line.startMs <= target) {
      hit = mid
      low = mid + 1
    } else {
      high = mid - 1
    }
  }

  if (hit < 0) return null
  const active = sorted[hit]
  if (!active) return null
  return active.aligned === 1 ? active.id : null
}
