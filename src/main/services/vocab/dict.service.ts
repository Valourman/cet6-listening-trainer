import { join } from 'node:path'
import { existsSync, readFileSync } from 'node:fs'
import { app } from 'electron'
import type { VocabLookupResult } from '../../../shared/types/domain'

let dictCache: Record<string, string> | null = null

function loadDict(): Record<string, string> {
  if (dictCache) return dictCache

  // 1. 尝试从打包目录或 resources 目录加载
  const possiblePaths: string[] = []
  try {
    if (app?.getAppPath) {
      possiblePaths.push(join(app.getAppPath(), 'resources', 'dict-cet6.json'))
    }
  } catch {
    // 非 Electron 环境跳过
  }
  possiblePaths.push(join(process.cwd(), 'resources', 'dict-cet6.json'))
  if (typeof process.resourcesPath === 'string' && process.resourcesPath) {
    // 打包后 extraResources 落在 process.resourcesPath/resources 下
    possiblePaths.push(join(process.resourcesPath, 'resources', 'dict-cet6.json'))
  }
  possiblePaths.push(
    join(__dirname, '../../../../resources/dict-cet6.json'),
    join(__dirname, '../../../resources/dict-cet6.json')
  )

  for (const p of possiblePaths) {
    if (existsSync(p)) {
      try {
        const raw = readFileSync(p, 'utf-8')
        dictCache = JSON.parse(raw)
        return dictCache!
      } catch {
        // 读取失败继续尝试下一个
      }
    }
  }

  dictCache = {}
  return dictCache
}

/** 常见屈折变化还原候选词列表 */
function getStemCandidates(word: string): string[] {
  const candidates: string[] = [word]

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
    candidates.push(word.slice(0, -2))
    candidates.push(word.slice(0, -1)) // e.g. liked -> like
  }
  if (word.endsWith('ing') && word.length > 4) {
    candidates.push(word.slice(0, -3))
    candidates.push(word.slice(0, -3) + 'e') // e.g. making -> make
    // 双写辅音 e.g. running -> run
    const stem = word.slice(0, -3)
    if (stem.length > 2 && stem[stem.length - 1] === stem[stem.length - 2]) {
      candidates.push(stem.slice(0, -1))
    }
  }
  if (word.endsWith('ly') && word.length > 3) {
    candidates.push(word.slice(0, -2))
  }

  return Array.from(new Set(candidates))
}

export function lookupWord(rawWord: string): VocabLookupResult {
  const cleaned = rawWord
    .toLowerCase()
    .trim()
    .replace(/^[^a-zA-Z]+|[^a-zA-Z]+$/g, '')

  if (!cleaned) {
    return { found: false, word: rawWord }
  }

  const dict = loadDict()
  const candidates = getStemCandidates(cleaned)

  for (const cand of candidates) {
    if (Object.prototype.hasOwnProperty.call(dict, cand) && typeof dict[cand] === 'string') {
      return {
        found: true,
        word: cand,
        definition: dict[cand]
      }
    }
  }

  return {
    found: false,
    word: cleaned
  }
}
