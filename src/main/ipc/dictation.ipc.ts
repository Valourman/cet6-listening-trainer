import { ipcMain } from 'electron'
import { z } from 'zod'
import { IPC } from '../../shared/ipc-channels'
import { dictationRepo } from '../db/repositories/dictation.repository'
import { guard, ipcFail } from '../utils/errors'

const submitInputSchema = z
  .object({
    transcriptId: z.number().int().positive(),
    paperId: z.number().int().positive(),
    section: z.string().min(1),
    inputText: z.string(),
    score: z.number().min(0).max(1),
    passed: z.boolean()
  })
  .strict()

const statsInputSchema = z
  .object({
    paperId: z.number().int().positive()
  })
  .strict()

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

export function registerDictationIpc(): void {
  ipcMain.handle(IPC.DICTATION_SUBMIT, (_event, raw: unknown) =>
    guard(() => {
      const input = parseOrFail(submitInputSchema, raw, '听写提交参数不合法')
      return dictationRepo.submit(input)
    })
  )

  ipcMain.handle(IPC.DICTATION_STATS, (_event, raw: unknown) =>
    guard(() => {
      const { paperId } = parseOrFail(statsInputSchema, raw, '听写统计参数不合法')
      return dictationRepo.getStats(paperId)
    })
  )
}
