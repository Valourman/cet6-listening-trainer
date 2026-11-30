import { ipcMain } from 'electron'
import { z } from 'zod'
import { IPC } from '../../shared/ipc-channels'
import { TOPIC_CODES } from '../../shared/topics'
import { drillRepo } from '../db/repositories/drill.repository'
import { paperRepo } from '../db/repositories/paper.repository'
import { hydrateDrillComposeAudio } from '../services/media/audio-resolver.service'
import { guard } from '../utils/errors'
import { parseOrFail } from './helpers'

const composeInputSchema = z.object({
  tags: z.array(z.string().trim().max(32)).max(20).optional(),
  sections: z.array(z.enum(['A', 'B', 'C'])).max(3).optional(),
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

  ipcMain.handle(IPC.DRILL_TOPICS, () => guard(() => drillRepo.topicStats()))
}
