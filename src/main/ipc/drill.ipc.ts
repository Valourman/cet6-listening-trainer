import { ipcMain } from 'electron'
import { z } from 'zod'
import { IPC } from '../../shared/ipc-channels'
import { TOPIC_CODES } from '../../shared/topics'
import { drillRepo } from '../db/repositories/drill.repository'
import { guard, ipcFail } from '../utils/errors'

const composeInputSchema = z.object({
  tags: z.array(z.string()).optional(),
  sections: z.array(z.enum(['A', 'B', 'C'])).optional(),
  types: z.array(z.enum(['news', 'long_conversation', 'passage', 'lecture'])).optional(),
  mastered: z.array(z.union([z.literal(0), z.literal(1), z.literal(2)])).optional(),
  topic: z.enum(TOPIC_CODES).optional(),
  source: z.enum(['wrongbook', 'bank']).optional(),
  count: z.number().int().positive().max(100)
})

const submitInputSchema = z.object({
  sessionId: z.string().min(1),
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
    limit: z.number().int().positive().optional()
  })
  .optional()

function parseOrFail<T>(schema: z.ZodType<T>, raw: unknown, hint: string): T {
  const parsed = schema.safeParse(raw)
  if (!parsed.success) {
    const reason = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'input'}: ${issue.message}`)
      .join('; ')
    ipcFail('VALIDATION', `${hint}（${reason}）`)
  }
  return parsed.data
}

export function registerDrillIpc(): void {
  ipcMain.handle(IPC.DRILL_COMPOSE, (_event, raw: unknown) =>
    guard(() => {
      const filter = parseOrFail(composeInputSchema, raw, '组卷参数不合法')
      return drillRepo.compose(filter)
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

  ipcMain.handle(IPC.DRILL_HISTORY, (_event, raw: unknown) =>
    guard(() => {
      const parsed = historyInputSchema.safeParse(raw)
      const limit = parsed.success ? (parsed.data?.limit ?? 20) : 20
      return drillRepo.listHistory(limit)
    })
  )

  ipcMain.handle(IPC.DRILL_TOPICS, () => guard(() => drillRepo.topicStats()))
}
