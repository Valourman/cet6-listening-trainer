import { join } from 'node:path'
import { existsSync, readFileSync } from 'node:fs'
import { app } from 'electron'
import type { VocabLevel, VocabLookupResult } from '../../../shared/types/domain'

export type DictEntryTuple = [phonetic: string, translation: string, level: VocabLevel]

export interface CoreDictData {
  v: number
  entries: Record<string, DictEntryTuple>
  lemmas: Record<string, string>
}

let dictCache: CoreDictData | null = null

function resolveResourceCandidates(filename: string): string[] {
  const candidates: string[] = []
  let isPackaged = false
  try {
    isPackaged = Boolean(app?.isPackaged)
  } catch {
    isPackaged = false
  }

  if (isPackaged) {
    if (typeof process.resourcesPath === 'string' && process.resourcesPath) {
      // 打包后 extraResources 落在 process.resourcesPath/resources 下，优先于 cwd 避免误读开发机资源
      candidates.push(join(process.resourcesPath, 'resources', filename))
    }
    return candidates
  }

  try {
    if (app?.getAppPath) {
      candidates.push(join(app.getAppPath(), 'resources', filename))
    }
  } catch {
    // 非 Electron 环境跳过
  }
  candidates.push(join(process.cwd(), 'resources', filename))
  if (typeof process.resourcesPath === 'string' && process.resourcesPath) {
    candidates.push(join(process.resourcesPath, 'resources', filename))
  }
  candidates.push(
    join(__dirname, '../../../../resources', filename),
    join(__dirname, '../../../resources', filename)
  )
  return candidates
}

export function getDictData(): CoreDictData {
  if (dictCache) return dictCache

  for (const p of resolveResourceCandidates('dict-core.json')) {
    if (!existsSync(p)) continue
    try {
      const raw = readFileSync(p, 'utf-8')
      const parsed = JSON.parse(raw) as Partial<CoreDictData>
      if (parsed && typeof parsed.entries === 'object' && parsed.entries !== null) {
        dictCache = {
          v: typeof parsed.v === 'number' ? parsed.v : 2,
          entries: parsed.entries,
          lemmas: parsed.lemmas ?? {}
        }
        return dictCache
      }
    } catch {
      // 读取失败继续尝试下一个候选路径
    }
  }

  // 降级回退：仅当 dict-core.json 不存在时读取旧版 dict-cet6.json
  for (const p of resolveResourceCandidates('dict-cet6.json')) {
    if (!existsSync(p)) continue
    try {
      const raw = readFileSync(p, 'utf-8')
      const legacy = JSON.parse(raw) as Record<string, string>
      const entries: Record<string, DictEntryTuple> = {}
      for (const [k, def] of Object.entries(legacy)) {
        if (typeof def === 'string' && def.trim()) {
          entries[k.toLowerCase()] = ['', def.trim(), 'cet6']
        }
      }
      dictCache = { v: 1, entries, lemmas: {} }
      return dictCache
    } catch {
      // ignore
    }
  }

  dictCache = { v: 0, entries: {}, lemmas: {} }
  return dictCache
}

/** 常见屈折变化还原候选词列表（仅用于精确词头与 lemmas 表均未命中时的规则兜底） */
function getStemCandidates(word: string): string[] {
  const candidates: string[] = []

  if (word.endsWith('ies') && word.length > 4) {
    candidates.push(word.slice(0, -3) + 'y')
  }
  if (word.endsWith('es') && word.length > 3) {
    candidates.push(word.slice(0, -2))
  }
  if (word.endsWith('s') && word.length > 2) {
    candidates.push(word.slice(0, -1))
  }
  if (word.endsWith('ied') && word.length > 4) {
    candidates.push(word.slice(0, -3) + 'y')
  }
  if (word.endsWith('ed') && word.length > 3) {
    const stem = word.slice(0, -2)
    candidates.push(stem)
    candidates.push(word.slice(0, -1)) // liked -> like
    if (stem.length > 2 && stem[stem.length - 1] === stem[stem.length - 2]) {
      candidates.push(stem.slice(0, -1)) // committed -> commit
    }
  }
  if (word.endsWith('ing') && word.length > 4) {
    const stem = word.slice(0, -3)
    candidates.push(stem)
    candidates.push(stem + 'e') // making -> make
    if (stem.length > 2 && stem[stem.length - 1] === stem[stem.length - 2]) {
      candidates.push(stem.slice(0, -1)) // running -> run
    }
  }
  if (word.endsWith('ier') && word.length > 4) {
    candidates.push(word.slice(0, -3) + 'y')
  }
  if (word.endsWith('er') && word.length > 3) {
    const stem = word.slice(0, -2)
    candidates.push(stem)
    candidates.push(word.slice(0, -1))
    if (stem.length > 2 && stem[stem.length - 1] === stem[stem.length - 2]) {
      candidates.push(stem.slice(0, -1))
    }
  }
  if (word.endsWith('iest') && word.length > 5) {
    candidates.push(word.slice(0, -4) + 'y')
  }
  if (word.endsWith('est') && word.length > 4) {
    const stem = word.slice(0, -3)
    candidates.push(stem)
    candidates.push(word.slice(0, -2))
    if (stem.length > 2 && stem[stem.length - 1] === stem[stem.length - 2]) {
      candidates.push(stem.slice(0, -1))
    }
  }
  if (word.endsWith('ily') && word.length > 4) {
    candidates.push(word.slice(0, -3) + 'y')
  }
  if (word.endsWith('ly') && word.length > 3) {
    candidates.push(word.slice(0, -2))
  }

  return Array.from(new Set(candidates))
}

function buildFoundResult(
  matchedWord: string,
  tuple: DictEntryTuple,
  cleanedInput: string
): VocabLookupResult {
  return {
    found: true,
    word: matchedWord,
    phonetic: tuple[0] || null,
    definition: tuple[1],
    level: tuple[2],
    matchedFrom: matchedWord !== cleanedInput ? cleanedInput : null
  }
}

/** 根据词典优先返回原型（仅在精确命中缺失或已知屈折体时转换） */
export function lemmatizeWord(word: string, dict: CoreDictData = getDictData()): string {
  const lower = word.toLowerCase().replace(/’/g, "'").trim()
  if (!lower) return lower
  if (Object.prototype.hasOwnProperty.call(dict.entries, lower)) {
    return lower
  }
  const lemma = dict.lemmas[lower]
  if (lemma && Object.prototype.hasOwnProperty.call(dict.entries, lemma)) {
    return lemma
  }
  for (const cand of getStemCandidates(lower)) {
    if (Object.prototype.hasOwnProperty.call(dict.entries, cand)) {
      return cand
    }
  }
  return lower
}

export function lookupWord(rawWord: string): VocabLookupResult {
  const cleaned = rawWord
    .toLowerCase()
    .replace(/’/g, "'")
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/^[^a-zA-Z]+|[^a-zA-Z]+$/g, '')

  if (!cleaned) {
    return { found: false, word: rawWord }
  }

  const dict = getDictData()

  // 1. 精确命中（确保独立常用词如 left/saw/found/can/box 不被屈折映射误覆盖）
  if (Object.prototype.hasOwnProperty.call(dict.entries, cleaned)) {
    return buildFoundResult(cleaned, dict.entries[cleaned], cleaned)
  }

  // 2. 不规则/映射表命中
  const mapped = dict.lemmas[cleaned]
  if (mapped && Object.prototype.hasOwnProperty.call(dict.entries, mapped)) {
    return buildFoundResult(mapped, dict.entries[mapped], cleaned)
  }

  // 3. 含空格短语：尝试将首词还原后重拼（如 cutting down on -> cut down on, took off -> take off）
  if (cleaned.includes(' ')) {
    const parts = cleaned.split(' ')
    const head = parts[0]
    const headCandidates = Array.from(
      new Set([
        ...(dict.lemmas[head] ? [dict.lemmas[head]] : []),
        ...getStemCandidates(head)
      ])
    )
    for (const h of headCandidates) {
      const phrase = [h, ...parts.slice(1)].join(' ')
      if (Object.prototype.hasOwnProperty.call(dict.entries, phrase)) {
        return buildFoundResult(phrase, dict.entries[phrase], cleaned)
      }
    }
    return { found: false, word: cleaned }
  }

  // 4. 单词规则屈折还原兜底
  for (const cand of getStemCandidates(cleaned)) {
    if (Object.prototype.hasOwnProperty.call(dict.entries, cand)) {
      return buildFoundResult(cand, dict.entries[cand], cleaned)
    }
  }

  return {
    found: false,
    word: cleaned
  }
}
