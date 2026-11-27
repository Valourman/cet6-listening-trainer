import { ipcMain } from 'electron'
import { z } from 'zod'
import { IPC } from '../../shared/ipc-channels'
import { vocabRepo } from '../db/repositories/vocab.repository'
import { lookupWord } from '../services/vocab/dict.service'
import { scanPaperOptions } from '../services/vocab/option-scan.service'
import { guard, ipcFail } from '../utils/errors'

const addInputSchema = z.object({
  word: z.string().trim().min(1).max(100),
  definition: z.string().max(2000),
  phonetic: z.string().max(100).nullable().optional(),
  sourceQuestionId: z.number().int().positive().nullable().optional(),
  sourceContext: z.string().max(500).nullable().optional()
})

const addBatchInputSchema = z.object({
  items: z.array(addInputSchema).min(1).max(200)
})

const scanOptionsInputSchema = z.object({
  paperId: z.number().int().positive()
})

const listInputSchema = z
  .object({
    filter: z.enum(['all', 'due', 'mastered', 'learning']).optional(),
    search: z.string().max(100).optional()
  })
  .optional()

const lookupInputSchema = z.object({
  word: z.string().max(100)
})

const reviewInputSchema = z.object({
  id: z.number().int().positive(),
  rating: z.number().finite().min(0).max(5)
})

const deleteInputSchema = z.object({
  id: z.number().int().positive()
})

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

export function registerVocabIpc(): void {
  ipcMain.handle(IPC.VOCAB_ADD, (_e, raw: unknown) =>
    guard(() => vocabRepo.add(parseOrFail(addInputSchema, raw, '添加生词参数不合法')))
  )

  ipcMain.handle(IPC.VOCAB_ADD_BATCH, (_e, raw: unknown) =>
    guard(() => vocabRepo.addBatch(parseOrFail(addBatchInputSchema, raw, '批量添加生词参数不合法').items))
  )

  ipcMain.handle(IPC.VOCAB_LIST, (_e, raw: unknown) =>
    guard(() => vocabRepo.list(parseOrFail(listInputSchema, raw, '生词查询参数不合法')))
  )

  ipcMain.handle(IPC.VOCAB_LOOKUP, (_e, raw: unknown) =>
    guard(() => lookupWord(parseOrFail(lookupInputSchema, raw, '查词参数不合法').word))
  )

  ipcMain.handle(IPC.VOCAB_SCAN_OPTIONS, (_e, raw: unknown) =>
    guard(() => scanPaperOptions(parseOrFail(scanOptionsInputSchema, raw, '扫描选项参数不合法').paperId))
  )

  ipcMain.handle(IPC.VOCAB_REVIEW, (_e, raw: unknown) =>
    guard(() => vocabRepo.review(parseOrFail(reviewInputSchema, raw, '生词复习参数不合法')))
  )

  ipcMain.handle(IPC.VOCAB_DELETE, (_e, raw: unknown) =>
    guard(() => vocabRepo.delete(parseOrFail(deleteInputSchema, raw, '删除生词参数不合法').id))
  )
}
