import type { TranscriptLine } from '@shared/types/domain'

/**
 * 逐句跳转的时间轴。transcripts 已按 seq 排序，但 seq 顺序不保证等于时间顺序，
 * 所以这里统一抽出来、去重、升序，二分查找才成立。
 */
export function toSentenceStarts(transcripts: TranscriptLine[]): number[] {
  const seen = new Set<number>()
  for (const line of transcripts) seen.add(line.startMs)
  return [...seen].sort((a, b) => a - b)
}

/** 严格早于 curMs 的最后一句起点；没有则返回 null */
export function findPrevStart(starts: number[], curMs: number): number | null {
  let low = 0
  let high = starts.length - 1
  let answer: number | null = null

  while (low <= high) {
    const mid = (low + high) >> 1
    const value = starts[mid]!
    if (value < curMs) {
      answer = value
      low = mid + 1
    } else {
      high = mid - 1
    }
  }

  return answer
}

/** 严格晚于 curMs 的第一句起点；没有则返回 null */
export function findNextStart(starts: number[], curMs: number): number | null {
  let low = 0
  let high = starts.length - 1
  let answer: number | null = null

  while (low <= high) {
    const mid = (low + high) >> 1
    const value = starts[mid]!
    if (value > curMs) {
      answer = value
      high = mid - 1
    } else {
      low = mid + 1
    }
  }

  return answer
}
