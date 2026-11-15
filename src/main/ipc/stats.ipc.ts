import { ipcMain } from 'electron'
import { z } from 'zod'
import { IPC } from '../../shared/ipc-channels'
import { statsRepo } from '../db/repositories/stats.repository'
import { guard, ipcFail } from '../utils/errors'

/**
 * 统计通道。三段式：① Zod 校验入参 → ② 调仓储 → ③ 结构化错误。
 */

const overviewInput = z
  .object({
    range: z.enum(['7d', '30d', '90d', 'all']),
    mode: z.enum(['mock', 'practice', 'review']).optional()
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

export function registerStatsIpc(): void {
  ipcMain.handle(IPC.STATS_OVERVIEW, (_event, raw: unknown) =>
    guard(() => {
      const { range, mode } = parseOrFail(overviewInput, raw, '入参不合法')
      return statsRepo.overview(range, mode)
    })
  )
}
