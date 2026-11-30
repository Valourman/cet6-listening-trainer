import { readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import type { WordbookChoiceOption, WordbookId } from '../../../shared/types/domain'
import { ipcFail } from '../../utils/errors'
import { resolveBundledResource } from '../../utils/paths'

export interface WordbookRawEntry {
  word: string
  phonetic: string
  pos: string
  definition: string
  examFreq: number
  isHighFreq: boolean
  exampleEn?: string
  exampleZh?: string
  sourcePaper?: string
}

export interface WordbookMeta {
  id: WordbookId
  title: string
  subtitle: string
  level: 'CET4' | 'CET6' | 'ALL'
  totalWords: number
}

export interface WordbooksDataset {
  version: number
  generatedAt: string
  books: WordbookMeta[]
  entries: Record<WordbookId, WordbookRawEntry[]>
}

let cachedDataset: WordbooksDataset | null = null
let warmupInFlight: Promise<void> | null = null

export function getWordbooksDataset(): WordbooksDataset {
  if (cachedDataset) return cachedDataset
  const p = resolveBundledResource('wordbooks.json')
  if (p) {
    const raw = readFileSync(p, 'utf8')
    const parsed = JSON.parse(raw) as WordbooksDataset
    if (parsed && Array.isArray(parsed.books) && parsed.entries) {
      cachedDataset = parsed
      return cachedDataset
    }
  }
  ipcFail('NOT_FOUND', '未找到考纲词书资源文件 resources/wordbooks.json')
}

/** 异步后台预热考纲词书缓存 */
export async function warmupWordbooksCache(): Promise<void> {
  if (cachedDataset) return
  if (warmupInFlight) return warmupInFlight
  const p = resolveBundledResource('wordbooks.json')
  if (!p) return
  warmupInFlight = (async () => {
    try {
      const raw = await readFile(p, 'utf8')
      if (cachedDataset) return
      const parsed = JSON.parse(raw) as WordbooksDataset
      if (cachedDataset) return
      if (parsed && Array.isArray(parsed.books) && parsed.entries) {
        cachedDataset = parsed
      }
    } catch {
      // 忽略异常，回退由同步路径处理
    } finally {
      warmupInFlight = null
    }
  })()
  return warmupInFlight
}

export function buildChoiceOptions(
  target: WordbookRawEntry,
  bookEntries: WordbookRawEntry[]
): WordbookChoiceOption[] {
  const samePosPool = bookEntries.filter(
    (e) =>
      e.word !== target.word &&
      e.pos === target.pos &&
      e.definition &&
      e.definition !== target.definition
  )
  const fallbackPool = bookEntries.filter(
    (e) => e.word !== target.word && e.definition && e.definition !== target.definition
  )

  const pool = samePosPool.length >= 12 ? samePosPool : fallbackPool
  const picked: WordbookChoiceOption[] = []
  const usedDefs = new Set<string>([target.definition])

  // 使用 32 位整型乘加哈希保证长词绝不溢出为 Infinity/NaN，且分布均匀无重
  const seed = target.word
    .split('')
    .reduce((acc, ch) => (Math.imul(acc, 31) + ch.charCodeAt(0)) | 0, 7)
  const len = pool.length
  if (len > 0) {
    const startIdx = (seed >>> 0) % len
    const step = Math.max(1, Math.floor(len / 17))
    for (let attempt = 0; attempt < len && picked.length < 3; attempt++) {
      const idx = (startIdx + attempt * step) % len
      const cand = pool[idx]!
      if (!usedDefs.has(cand.definition)) {
        usedDefs.add(cand.definition)
        picked.push({ word: cand.word, definition: cand.definition })
      }
    }
  }

  const all: WordbookChoiceOption[] = [
    { word: target.word, definition: target.definition },
    ...picked
  ]

  // Fisher-Yates 洗牌
  for (let i = all.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    const tmp = all[i]!
    all[i] = all[j]!
    all[j] = tmp
  }
  return all
}
