import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { WordbookChoiceOption, WordbookId } from '../../../shared/types/domain'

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

function resolveWordbooksCandidates(): string[] {
  const candidates: string[] = []
  try {
    const mod = require('electron') as { app?: { getAppPath?: () => string } } | undefined
    if (mod?.app?.getAppPath) {
      candidates.push(join(mod.app.getAppPath(), 'resources', 'wordbooks.json'))
    }
  } catch {
    // 非 Electron 环境跳过
  }
  candidates.push(join(process.cwd(), 'resources', 'wordbooks.json'))
  if (typeof process.resourcesPath === 'string' && process.resourcesPath) {
    candidates.push(join(process.resourcesPath, 'resources', 'wordbooks.json'))
  }
  candidates.push(
    join(__dirname, '../../../../resources/wordbooks.json'),
    join(__dirname, '../../../resources/wordbooks.json')
  )
  return candidates
}

export function getWordbooksDataset(): WordbooksDataset {
  if (cachedDataset) return cachedDataset
  for (const p of resolveWordbooksCandidates()) {
    if (!existsSync(p)) continue
    const raw = readFileSync(p, 'utf8')
    const parsed = JSON.parse(raw) as WordbooksDataset
    if (parsed && Array.isArray(parsed.books) && parsed.entries) {
      cachedDataset = parsed
      return cachedDataset
    }
  }
  throw new Error('[NOT_FOUND] 未找到考纲词书资源文件 resources/wordbooks.json')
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

  // 使用伪随机步进保证分布均匀且无重
  const seed = target.word.split('').reduce((acc, ch) => acc * 31 + ch.charCodeAt(0), 7)
  const len = pool.length
  if (len > 0) {
    const startIdx = Math.abs(seed) % len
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
