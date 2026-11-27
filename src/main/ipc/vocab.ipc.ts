import { ipcMain } from 'electron'
import { z } from 'zod'
import { IPC } from '../../shared/ipc-channels'
import { vocabRepo } from '../db/repositories/vocab.repository'
import { wordbookRepo } from '../db/repositories/wordbook.repository'
import { lookupWord } from '../services/vocab/dict.service'
import { scanPaperOptions } from '../services/vocab/option-scan.service'
import { guard, ipcFail } from '../utils/errors'
import type { WordbookId } from '../../shared/types/domain'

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

const bookIdEnum = z.enum(['cet4_core', 'cet6_core', 'cet_phrases'])

const startBookSessionSchema = z.object({
  bookId: bookIdEnum,
  mode: z.enum(['flashcard', 'choice', 'spelling']),
  limit: z.number().int().min(1).max(100).optional(),
  extraNew: z.boolean().optional()
})

const submitBookReviewSchema = z.object({
  bookId: bookIdEnum,
  word: z.string().trim().min(1).max(100),
  rating: z.number().finite().min(0).max(5),
  durationMs: z.number().finite().min(0).max(600000).optional()
})

const markFamiliarSchema = z.object({
  bookId: bookIdEnum,
  word: z.string().trim().min(1).max(100)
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

  ipcMain.handle(IPC.VOCAB_LIST_BOOKS, () => guard(() => wordbookRepo.listBooks()))

  ipcMain.handle(IPC.VOCAB_START_SESSION, (_e, raw: unknown) =>
    guard(() =>
      wordbookRepo.startSession(parseOrFail(startBookSessionSchema, raw, '开始词书训练参数不合法'))
    )
  )

  ipcMain.handle(IPC.VOCAB_SUBMIT_BOOK_REVIEW, (_e, raw: unknown) =>
    guard(() =>
      wordbookRepo.submitBookReview(
        parseOrFail(submitBookReviewSchema, raw, '提交词书复习参数不合法')
      )
    )
  )

  ipcMain.handle(IPC.VOCAB_MARK_FAMILIAR, (_e, raw: unknown) =>
    guard(() => {
      const { bookId, word } = parseOrFail(markFamiliarSchema, raw, '标熟单词参数不合法')
      return wordbookRepo.markFamiliar(bookId as WordbookId, word)
    })
  )
}
