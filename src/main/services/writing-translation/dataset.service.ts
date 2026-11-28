import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'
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

interface RawDatasetFile {
  version: string
  generatedAt: string
  totalSets: number
  sets: WtSetDetail[]
  strategyGuide: WtStrategyGuide
  vocabGuide: WtVocabGuide
}

let datasetCache: RawDatasetFile | null = null

function loadDataset(): RawDatasetFile {
  if (datasetCache) return datasetCache

  const possiblePaths: string[] = []
  let isPackaged = false
  try {
    isPackaged = Boolean(app?.isPackaged)
  } catch {
    isPackaged = false
  }

  if (isPackaged) {
    if (typeof process.resourcesPath === 'string' && process.resourcesPath) {
      possiblePaths.push(join(process.resourcesPath, 'resources', 'cet6-writing-translation.json'))
    }
  } else {
    try {
      if (app?.getAppPath) {
        possiblePaths.push(join(app.getAppPath(), 'resources', 'cet6-writing-translation.json'))
      }
    } catch {
      // 非 Electron 环境跳过
    }
    possiblePaths.push(join(process.cwd(), 'resources', 'cet6-writing-translation.json'))
    if (typeof process.resourcesPath === 'string' && process.resourcesPath) {
      possiblePaths.push(join(process.resourcesPath, 'resources', 'cet6-writing-translation.json'))
    }
    possiblePaths.push(
      join(__dirname, '../../../../resources/cet6-writing-translation.json'),
      join(__dirname, '../../../resources/cet6-writing-translation.json')
    )
  }

  for (const p of possiblePaths) {
    if (existsSync(p)) {
      const raw = readFileSync(p, 'utf-8')
      datasetCache = JSON.parse(raw) as RawDatasetFile
      return datasetCache
    }
  }

  throw new Error('[NOT_FOUND] 未找到写作与翻译数据集 resources/cet6-writing-translation.json')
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

export type { WtWritingData, WtTranslationData }
