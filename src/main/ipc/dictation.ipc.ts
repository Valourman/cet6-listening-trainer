import { ipcMain } from 'electron'
import { z } from 'zod'
import { IPC } from '../../shared/ipc-channels'
import { dictationRepo } from '../db/repositories/dictation.repository'
import { guard } from '../utils/errors'
import { parseOrFail } from './helpers'

const submitInputSchema = z
  .object({
    transcriptId: z.number().int().positive(),
    paperId: z.number().int().positive(),
    section: z.enum(['A', 'B', 'C']),
    inputText: z.string().max(2000),
    score: z.number().min(0).max(1),
    passed: z.boolean()
  })
  .strict()

const statsInputSchema = z
  .object({
    paperId: z.number().int().positive()
  })
  .strict()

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
