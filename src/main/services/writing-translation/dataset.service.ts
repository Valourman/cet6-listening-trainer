import { readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import type {
  WtDatasetMeta,
  WtSetDetail,
  WtSetSummary,
  WtStrategyGuide,
  WtTranslationData,
  WtVocabGuide,
  WtWritingData
} from '../../../shared/types/domain'
import { wtSubmissionRepo } from '../../db/repositories/writing-translation.repository'
import { ipcFail } from '../../utils/errors'
import { resolveBundledResource } from '../../utils/paths'

interface RawDatasetFile {
  version: string
  generatedAt: string
  totalSets: number
  sets: WtSetDetail[]
  strategyGuide: WtStrategyGuide
  vocabGuide: WtVocabGuide
}

let datasetCache: RawDatasetFile | null = null
let warmupInFlight: Promise<void> | null = null

function loadDataset(): RawDatasetFile {
  if (datasetCache) return datasetCache

  const p = resolveBundledResource('cet6-writing-translation.json')
  if (p) {
    const raw = readFileSync(p, 'utf-8')
    const parsed = JSON.parse(raw) as RawDatasetFile
    if (parsed && Array.isArray(parsed.sets)) {
      datasetCache = parsed
      return datasetCache
    }
  }

  ipcFail('NOT_FOUND', '未找到写作与翻译数据集 resources/cet6-writing-translation.json')
}

function normalizeSetLevel(item: Pick<WtSetDetail, 'id' | 'level'>): 'CET4' | 'CET6' {
  if (item.level === 'CET4' || item.id.startsWith('cet4-')) return 'CET4'
  return 'CET6'
}

export function listWtSets(): WtSetSummary[] {
  const dataset = loadDataset()
  const statsMap = wtSubmissionRepo.listSetStats()

  return dataset.sets.map((item) => {
    const stat = statsMap[item.id]
    return {
      id: item.id,
      level: normalizeSetLevel(item),
      year: item.year,
      month: item.month,
      setNo: item.setNo,
      sessionLabel: item.sessionLabel,
      title: item.title,
      writingTopicSummary: item.writing.topicSummary,
      openingSentence: item.writing.openingSentence,
      translationCategory: item.translation.category,
      translationTopicSummary: item.translation.topicSummary,
      writingCount: stat?.writingCount ?? 0,
      writingLastScore: stat?.writingLastScore ?? null,
      translationCount: stat?.translationCount ?? 0,
      translationLastScore: stat?.translationLastScore ?? null
    }
  })
}

export function getWtSetById(setKey: string): WtSetDetail | null {
  const dataset = loadDataset()
  const found = dataset.sets.find((s) => s.id === setKey)
  if (!found) return null
  return {
    ...found,
    level: normalizeSetLevel(found)
  }
}

export function getWtVocabAndStrategy(): WtDatasetMeta {
  const dataset = loadDataset()
  return {
    strategyGuide: dataset.strategyGuide,
    vocabGuide: dataset.vocabGuide
  }
}

/** 异步后台预热写作与翻译真题数据集缓存 */
export async function warmupWtDatasetCache(): Promise<void> {
  if (datasetCache) return
  if (warmupInFlight) return warmupInFlight
  const p = resolveBundledResource('cet6-writing-translation.json')
  if (!p) return
  warmupInFlight = (async () => {
    try {
      const raw = await readFile(p, 'utf-8')
      if (datasetCache) return
      const parsed = JSON.parse(raw) as RawDatasetFile
      if (datasetCache) return
      if (parsed && Array.isArray(parsed.sets)) {
        datasetCache = parsed
      }
    } catch {
      // 忽略异常
    } finally {
      warmupInFlight = null
    }
  })()
  return warmupInFlight
}

export type { WtWritingData, WtTranslationData }
