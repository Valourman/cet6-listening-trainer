import { ipcMain } from 'electron'
import { z } from 'zod'
import { IPC, IPC_EVENTS } from '../../shared/ipc-channels'
import { readingRepo } from '../db/repositories/reading.repository'
import { readingAiService } from '../services/agent/reading-ai.service'
import { IpcFailure, guard, ipcFail } from '../utils/errors'
import type {
  AiStreamChunk,
  AiStreamDone,
  ReadingAiExplainInput,
  ReadingAiExplainResult,
  ReadingAttemptResult,
  ReadingPaperDetail,
  ReadingPaperFilter,
  ReadingPaperSummary,
  ReadingScope,
  ReadingSubmitInput
} from '../../shared/types/domain'

const listPapersSchema = z
  .object({
    level: z.enum(['CET4', 'CET6', 'all']).optional(),
    year: z.number().int().min(2000).max(2099).optional(),
    status: z.enum(['all', 'practiced', 'unpracticed']).optional()
  })
  .optional()

const getPaperSchema = z.object({
  paperId: z.number().int().positive(),
  scope: z.enum(['full', 'A', 'B', 'C1', 'C2']).optional()
})

const submitSchema = z.object({
  paperId: z.number().int().positive(),
  scope: z.enum(['full', 'A', 'B', 'C1', 'C2']),
  mode: z.enum(['mock', 'practice']),
  durationMs: z.number().finite().min(0).max(86_400_000),
  startedAt: z.string().optional(),
  answers: z
    .array(
      z.object({
        questionId: z.number().int().positive(),
        selectedLabel: z.string().max(4).nullable()
      })
    )
    .max(60)
})

const resultSchema = z.object({
  attemptId: z.number().int().positive()
})

const aiExplainSchema = z.object({
  paperId: z.number().int().positive(),
  passageId: z.number().int().positive().optional(),
  questionId: z.number().int().positive().optional(),
  mode: z.enum(['question', 'long_sentence', 'cloze_grammar']),
  selectedText: z.string().max(4000).optional(),
  requestId: z.string().max(128).optional(),
  forceRefresh: z.boolean().optional()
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

const CONFIG_ERROR_TAGS = new Set(['NO_API_KEY', 'CONFIG', 'NOT_CONFIGURED'])
const UPSTREAM_ERROR_TAGS = new Set(['API_ERROR', 'STREAM_ERROR'])
const NETWORK_ERROR_MESSAGE =
  /fetch failed|socket hang up|ECONNREFUSED|ECONNRESET|ENOTFOUND|EAI_AGAIN|ETIMEDOUT/i

function classifyAiMessage(raw: string): IpcFailure {
  const matched = /^\[([A-Z_]+)\]\s*([\s\S]*)$/.exec(raw)
  const tag = matched?.[1] ?? ''
  const detail = (matched?.[2] ?? raw).trim() || raw
  if (CONFIG_ERROR_TAGS.has(tag)) return new IpcFailure('VALIDATION', detail)
  if (tag === 'VALIDATION') return new IpcFailure('VALIDATION', detail)
  if (tag === 'NOT_FOUND') return new IpcFailure('NOT_FOUND', detail)
  if (UPSTREAM_ERROR_TAGS.has(tag)) return new IpcFailure('UPSTREAM', detail)
  if (NETWORK_ERROR_MESSAGE.test(raw)) return new IpcFailure('UPSTREAM', detail)
  return new IpcFailure('UNKNOWN', detail)
}

export function registerReadingIpc(): void {
  ipcMain.handle(IPC.READING_LIST_PAPERS, (_e, raw?: unknown): ReadingPaperSummary[] =>
    guard(() => {
      const filter = parseOrFail(listPapersSchema, raw, '获取阅读套卷列表参数不合法')
      return readingRepo.listPapers(filter as ReadingPaperFilter | undefined)
    })
  )

  ipcMain.handle(IPC.READING_GET_PAPER, (_e, raw: unknown): ReadingPaperDetail =>
    guard(() => {
      const { paperId, scope } = parseOrFail(getPaperSchema, raw, '获取阅读试卷详情参数不合法')
      return readingRepo.getPaper(paperId, (scope ?? 'full') as ReadingScope)
    })
  )

  ipcMain.handle(IPC.READING_SUBMIT, (_e, raw: unknown): ReadingAttemptResult =>
    guard(() => {
      const input = parseOrFail(submitSchema, raw, '提交阅读答卷参数不合法')
      return readingRepo.submit(input as ReadingSubmitInput)
    })
  )

  ipcMain.handle(IPC.READING_RESULT, (_e, raw: unknown): ReadingAttemptResult =>
    guard(() => {
      const { attemptId } = parseOrFail(resultSchema, raw, '获取阅读作答结果参数不合法')
      return readingRepo.getResult(attemptId)
    })
  )

  ipcMain.handle(IPC.READING_AI_EXPLAIN, async (event, raw: unknown): Promise<ReadingAiExplainResult> => {
    const input = parseOrFail(aiExplainSchema, raw, '阅读 AI 解析参数不合法') as ReadingAiExplainInput
    const reqId = input.requestId || `read_${input.paperId}_${input.mode}_${Date.now()}`

    if (!input.forceRefresh) {
      const cached = guard(() => readingAiService.getCached(input), 'DB')
      if (cached) {
        return { requestId: reqId, cached: true, cachedContent: cached }
      }
    }

    ;(async () => {
      let doneSent = false
      try {
        await readingAiService.runExplain(input, reqId, (ev) => {
          if (event.sender.isDestroyed()) return
          if (ev.type === 'chunk') {
            const chunkPayload: AiStreamChunk = { requestId: reqId, delta: ev.delta }
            event.sender.send(IPC_EVENTS.AI_CHUNK, chunkPayload)
          } else if (ev.type === 'done') {
            doneSent = true
            const donePayload: AiStreamDone = ev.ok
              ? { requestId: reqId, ok: true }
              : {
                  requestId: reqId,
                  ok: false,
                  error: classifyAiMessage(ev.error).message
                }
            event.sender.send(IPC_EVENTS.AI_DONE, donePayload)
          }
        })
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err)
        if (err instanceof Error && (err.name === 'AbortError' || msg.startsWith('[ABORTED]'))) {
          return
        }
        if (!event.sender.isDestroyed() && !doneSent) {
          const failure =
            err instanceof TypeError ? new IpcFailure('UPSTREAM', msg) : classifyAiMessage(msg)
          const donePayload: AiStreamDone = {
            requestId: reqId,
            ok: false,
            error: failure.message
          }
          event.sender.send(IPC_EVENTS.AI_DONE, donePayload)
        }
      }
    })()

    return { requestId: reqId, cached: false }
  })
}
