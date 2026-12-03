import { z } from 'zod'
import { IPC } from '../../shared/ipc-channels'
import { pronounceService } from '../services/media/pronounce.service'
import { typedValidatedHandle, typedValidatedHandleAsync } from './helpers'

const accentSchema = z.enum(['us', 'uk'])

const resolveSchema = z.object({
  text: z.string().max(500),
  accent: accentSchema
})

const prefetchSchema = z.object({
  texts: z.array(z.string().max(500)).max(50),
  accent: accentSchema
})

export function registerPronounceIpc(): void {
  typedValidatedHandleAsync(
    IPC.VOCAB_PRONOUNCE_RESOLVE,
    resolveSchema,
    '解析单词发音参数不合法',
    (input) => pronounceService.resolvePronunciation(input.text, input.accent),
    'UNKNOWN'
  )

  typedValidatedHandle(
    IPC.VOCAB_PRONOUNCE_PREFETCH,
    prefetchSchema,
    '预取单词发音参数不合法',
    (input) => {
      void pronounceService.prefetchPronunciations(input.texts, input.accent)
    },
    'UNKNOWN'
  )

  typedValidatedHandle(
    IPC.VOCAB_PRONOUNCE_CACHE_STATS,
    z.void(),
    '获取发音缓存统计参数不合法',
    () => pronounceService.getPronounceCacheStats(),
    'UNKNOWN'
  )

  typedValidatedHandle(
    IPC.VOCAB_PRONOUNCE_CLEAR_CACHE,
    z.void(),
    '清理发音缓存参数不合法',
    () => pronounceService.clearPronounceCache(),
    'UNKNOWN'
  )
}
