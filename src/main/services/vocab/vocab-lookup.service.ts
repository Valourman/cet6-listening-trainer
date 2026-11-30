import type { VocabLookupResult } from '../../../shared/types/domain'
import { vocabRepo } from '../../db/repositories/vocab.repository'
import { wordbookRepo } from '../../db/repositories/wordbook.repository'
import { getWordbooksDataset } from './wordbook.service'
import { lookupWord } from './dict.service'

/**
 * 查词结果富化：把词典命中与「个人生词本熟练度」「考纲词书进度」双向打通。
 *
 * 之前三者互不相通——生词本里背熟的词在考纲词书仍被当生词推送，查词也看不到
 * 该词属于哪本词书、学到什么程度。这里在 IPC 边界统一装配，词典服务保持纯函数。
 */
export function lookupWordEnriched(rawWord: string): VocabLookupResult {
  const base = lookupWord(rawWord)
  const key = (base.word || rawWord).trim().toLowerCase()
  if (!key) return base

  const personal = vocabRepo.findByWord(key)
  const hits = wordbookRepo.findProgressByWord(key)

  let titleByBookId: Map<string, string> | null = null
  try {
    titleByBookId = new Map(getWordbooksDataset().books.map((b) => [b.id, b.title]))
  } catch {
    // 词书资源缺失时只展示 bookId，不影响查词
    titleByBookId = null
  }

  return {
    ...base,
    personal: personal
      ? {
          mastered: personal.srsReps >= 4 || personal.srsIntervalDays >= 21,
          srsReps: personal.srsReps,
          srsIntervalDays: personal.srsIntervalDays
        }
      : null,
    wordbooks: hits.map((h) => ({
      bookId: h.bookId,
      title: titleByBookId?.get(h.bookId) ?? h.bookId,
      status: h.status,
      srsReps: h.srsReps,
      srsIntervalDays: h.srsIntervalDays
    }))
  }
}
