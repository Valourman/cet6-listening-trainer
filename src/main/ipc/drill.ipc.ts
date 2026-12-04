import { ipcMain } from 'electron'
import { z } from 'zod'
import { IPC } from '../../shared/ipc-channels'
import { TOPIC_CODES } from '../../shared/topics'
import {
  QUESTION_SUB_TYPES,
  type SectionDrillStartPayload
} from '../../shared/types/section-drill'
import type { PaperOptionScanResult } from '../../shared/types/domain'
import { drillRepo } from '../db/repositories/drill.repository'
import { paperRepo } from '../db/repositories/paper.repository'
import { sectionDrillRepo } from '../db/repositories/section-drill.repository'
import {
  hydrateDrillComposeAudio,
  resolveAudioUrl
} from '../services/media/audio-resolver.service'
import { scanPaperOptions } from '../services/vocab/option-scan.service'
import { guard } from '../utils/errors'
import { parseOrFail } from './helpers'

const levelSchema = z.enum(['CET4', 'CET6'])
const sectionSchema = z.enum(['A', 'B', 'C'])
const subTypeSchema = z.enum(QUESTION_SUB_TYPES)

const composeInputSchema = z.object({
  level: levelSchema.optional(),
  tags: z.array(z.string().trim().max(32)).max(20).optional(),
  sections: z.array(sectionSchema).max(3).optional(),
  types: z.array(z.enum(['news', 'long_conversation', 'passage', 'lecture'])).max(4).optional(),
  mastered: z.array(z.union([z.literal(0), z.literal(1), z.literal(2)])).max(3).optional(),
  topic: z.enum(TOPIC_CODES).optional(),
  source: z.enum(['wrongbook', 'bank']).optional(),
  count: z.number().int().positive().max(100)
})

const submitInputSchema = z.object({
  sessionId: z.string().trim().min(1).max(100),
  answers: z
    .array(
      z.object({
        questionId: z.number().int().positive(),
        selectedLabel: z.enum(['A', 'B', 'C', 'D']).nullable().optional()
      })
    )
    .max(100)
})

const historyInputSchema = z
  .object({
    limit: z.number().int().min(1).max(200).optional()
  })
  .optional()

const optionalLevelInputSchema = z
  .object({
    level: levelSchema.optional()
  })
  .strict()
  .optional()

const listUnitsInputSchema = z
  .object({
    level: levelSchema,
    section: sectionSchema,
    topic: z.enum(TOPIC_CODES).optional(),
    subType: subTypeSchema.optional(),
    status: z.enum(['all', 'unpracticed', 'weak']).optional(),
    year: z.number().int().min(2000).max(2099).optional(),
    search: z.string().trim().max(80).optional()
  })
  .strict()

const startUnitsInputSchema = z
  .object({
    level: levelSchema,
    section: sectionSchema,
    mode: z.enum(['intensive', 'timed', 'wrong_retry']),
    source: z.enum(['recommended', 'manual', 'random']),
    unitKeys: z.array(z.string().trim().min(1).max(64)).max(3).optional(),
    unitCount: z.number().int().min(1).max(3).optional(),
    topic: z.enum(TOPIC_CODES).optional(),
    subType: subTypeSchema.optional()
  })
  .strict()

const submitUnitsInputSchema = z
  .object({
    sessionId: z.string().trim().min(1).max(100),
    durationMs: z.number().finite().min(0).max(7_200_000),
    answers: z
      .array(
        z.object({
          questionId: z.number().int().positive(),
          selectedLabel: z.enum(['A', 'B', 'C', 'D']).nullable(),
          timeSpentMs: z.number().finite().min(0).max(3_600_000).optional(),
          flagged: z.boolean().optional(),
          errorTags: z.array(z.string().trim().min(1).max(20)).max(10).optional()
        })
      )
      .max(50)
  })
  .strict()

/** 装配音频协议 URL、每题选项差异焦点词与单元听前生词扫盲 */
function hydrateSectionStartPayload(payload: SectionDrillStartPayload): SectionDrillStartPayload {
  if (payload.units.length === 0) return payload

  const paperIds = Array.from(new Set(payload.units.map((u) => u.paperId)))
  const sourceMap = paperRepo.getAudioSourceMap(paperIds)

  const scanCache = new Map<number, PaperOptionScanResult | null>()
  for (const paperId of paperIds) {
    try {
      scanCache.set(paperId, scanPaperOptions(paperId))
    } catch {
      scanCache.set(paperId, null)
    }
  }

  return {
    ...payload,
    units: payload.units.map((unit) => {
      const src = sourceMap.get(unit.paperId)
      const audioUrl = src ? resolveAudioUrl(src.filePath, src.level) : null
      const scan = scanCache.get(unit.paperId) ?? null
      const unitQNoSet = new Set(unit.questionNos)

      const questions = unit.questions.map((q) => ({
        ...q,
        optionFocus: scan?.focusByQuestion[q.id] ?? q.optionFocus
      }))

      const vocabScan = scan
        ? scan.words
            .filter((w) => w.qNos.some((n) => unitQNoSet.has(n)))
            .map((w) => ({
              ...w,
              qNos: w.qNos.filter((n) => unitQNoSet.has(n))
            }))
        : []

      return {
        ...unit,
        audioUrl,
        questions,
        vocabScan
      }
    })
  }
}

export function registerDrillIpc(): void {
  ipcMain.handle(IPC.DRILL_COMPOSE, (_event, raw: unknown) =>
    guard(() => {
      const filter = parseOrFail(composeInputSchema, raw, '组卷参数不合法')
      const composed = drillRepo.compose(filter)
      const sourceMap = paperRepo.getAudioSourceMap(composed.items.map((it) => it.paperId))
      return hydrateDrillComposeAudio(composed, sourceMap)
    })
  )

  ipcMain.handle(IPC.DRILL_SUBMIT, (_event, raw: unknown) =>
    guard(() => {
      const payload = parseOrFail(submitInputSchema, raw, '提交组卷作答参数不合法')
      const sanitizedAnswers = payload.answers.map((a) => ({
        questionId: a.questionId,
        selectedLabel: a.selectedLabel ?? null
      }))
      return drillRepo.submit(payload.sessionId, sanitizedAnswers)
    })
  )

  ipcMain.handle(IPC.DRILL_HISTORY, (_event, raw?: unknown) =>
    guard(() => {
      const parsed = parseOrFail(historyInputSchema, raw, '组卷历史查询参数不合法')
      const limit = parsed?.limit ?? 20
      return drillRepo.listHistory(limit)
    })
  )

  ipcMain.handle(IPC.DRILL_TOPICS, (_event, raw?: unknown) =>
    guard(() => {
      const parsed = parseOrFail(optionalLevelInputSchema, raw, '主题统计查询参数不合法')
      return drillRepo.topicStats(parsed?.level)
    })
  )

  ipcMain.handle(IPC.DRILL_SECTION_OVERVIEW, (_event, raw?: unknown) =>
    guard(() => {
      const parsed = parseOrFail(optionalLevelInputSchema, raw, '专项总览查询参数不合法')
      return sectionDrillRepo.getSectionOverview(parsed?.level ?? 'CET6')
    })
  )

  ipcMain.handle(IPC.DRILL_LIST_UNITS, (_event, raw: unknown) =>
    guard(() => {
      const filter = parseOrFail(listUnitsInputSchema, raw, '专项篇章列表查询参数不合法')
      return sectionDrillRepo.listUnits(filter)
    })
  )

  ipcMain.handle(IPC.DRILL_START_UNITS, (_event, raw: unknown) =>
    guard(() => {
      const input = parseOrFail(startUnitsInputSchema, raw, '启动专项训练参数不合法')
      const payload = sectionDrillRepo.startUnits(input)
      return hydrateSectionStartPayload(payload)
    })
  )

  ipcMain.handle(IPC.DRILL_SUBMIT_UNITS, (_event, raw: unknown) =>
    guard(() => {
      const input = parseOrFail(submitUnitsInputSchema, raw, '提交专项训练作答参数不合法')
      return sectionDrillRepo.submitUnits(input)
    })
  )
}
