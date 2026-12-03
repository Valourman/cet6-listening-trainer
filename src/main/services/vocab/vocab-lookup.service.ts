import type { VocabLookupAiInput, VocabLookupResult } from '../../../shared/types/domain'
import { vocabRepo } from '../../db/repositories/vocab.repository'
import { wordbookRepo } from '../../db/repositories/wordbook.repository'
import { getWordbooksDataset } from './wordbook.service'
import { lookupWord } from './dict.service'
import {
  findCachedAiLookup,
  isAiLookupAvailable,
  queryWordWithAi
} from './vocab-ai-lookup.service'

function enrichLookupResult(base: VocabLookupResult): VocabLookupResult {
  const aiAvailable = base.aiAvailable ?? isAiLookupAvailable()
  const key = (base.word || '').trim().toLowerCase()
  if (!key) {
    return { ...base, aiAvailable }
  }

  const personal = vocabRepo.findByWord(key)
  const hits = wordbookRepo.findProgressByWord(key)

  const titleByBookId = new Map<string, string>()
  try {
    for (const b of getWordbooksDataset().books) {
      titleByBookId.set(b.id, b.title)
    }
  } catch {
    // 词书资源缺失时忽略内置标题
  }
  try {
    for (const b of wordbookRepo.listBooks()) {
      titleByBookId.set(b.id, b.title)
    }
  } catch {
    // 忽略异常，回退只展示 bookId
  }

  return {
    ...base,
    aiAvailable,
    personal: personal
      ? {
          mastered: personal.srsReps >= 4 || personal.srsIntervalDays >= 21,
          srsReps: personal.srsReps,
          srsIntervalDays: personal.srsIntervalDays
        }
      : null,
    wordbooks: hits.map((h) => ({
      bookId: h.bookId,
      title: titleByBookId.get(h.bookId) ?? h.bookId,
      status: h.status,
      srsReps: h.srsReps,
      srsIntervalDays: h.srsIntervalDays
    }))
  }
}

/**
 * 查词结果富化：把词典命中、历史 AI 词条缓存与「个人生词本熟练度」「考纲词书进度」双向打通。
 */
export function lookupWordEnriched(rawWord: string): VocabLookupResult {
  const dictHit = lookupWord(rawWord)
  if (dictHit.found) {
    return enrichLookupResult({ ...dictHit, source: 'dict' })
  }
  const cachedAiHit = findCachedAiLookup(dictHit.word || rawWord)
  if (cachedAiHit) {
    return enrichLookupResult(cachedAiHit)
  }
  return enrichLookupResult(dictHit)
}

/** AI 查词（含语境精解与缓存）并装配生词本/词书进度 */
export async function lookupWordAiEnriched(input: VocabLookupAiInput): Promise<VocabLookupResult> {
  const aiResult = await queryWordWithAi(input)
  return enrichLookupResult(aiResult)
}
