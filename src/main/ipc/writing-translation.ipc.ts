import { ipcMain } from 'electron'
import { z } from 'zod'
import { IPC, IPC_EVENTS } from '../../shared/ipc-channels'
import { wtSubmissionRepo } from '../db/repositories/writing-translation.repository'
import {
  getWtSetById,
  getWtVocabAndStrategy,
  listWtSets
} from '../services/writing-translation/dataset.service'
import { wtAiService } from '../services/agent/writing-translation-ai.service'
import { recognizeHandwritingImage } from '../services/agent/handwriting-ocr.service'
import {
  startLanUploadSession,
  stopLanUploadSession
} from '../services/handwriting/lan-upload.service'
import { IpcFailure, guard, guardAsync, ipcFail } from '../utils/errors'
import type {
  AiStreamChunk,
  AiStreamDone,
  WtAiCoachInput,
  WtAiCoachResult,
  WtDatasetMeta,
  WtLanImagePayload,
  WtLanUploadSession,
  WtOcrImageInput,
  WtOcrImageResult,
  WtSetDetail,
  WtSetSummary,
  WtSubmissionRecord
} from '../../shared/types/domain'

const setKeySchema = z.object({
  setKey: z.string().trim().min(1).max(32)
})

const listSubmissionsSchema = z.object({
  setKey: z.string().trim().min(1).max(32),
  taskType: z.enum(['writing', 'translation'])
})

const saveSubmissionSchema = z.object({
  id: z.number().int().positive().optional(),
  setKey: z.string().trim().min(1).max(32),
  taskType: z.enum(['writing', 'translation']),
  content: z.string().max(20000),
  wordCount: z.number().int().min(0).max(50000),
  durationMs: z.number().int().min(0).max(86400000)
})

const deleteSubmissionSchema = z.object({
  id: z.number().int().positive()
})

const aiCoachSchema = z.object({
  setKey: z.string().trim().min(1).max(32),
  taskType: z.enum(['writing', 'translation']),
  mode: z.enum(['outline', 'grade', 'polish', 'chat']),
  userText: z.string().max(20000).optional(),
  submissionId: z.number().int().positive().optional(),
  question: z.string().max(4000).optional(),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().max(8000)
      })
    )
    .max(20)
    .optional(),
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

const ocrImageSchema = z.object({
  imageDataUrl: z.string().min(32).max(15 * 1024 * 1024),
  taskType: z.enum(['writing', 'translation']).optional(),
  setKey: z.string().trim().max(32).optional(),
  requestId: z.string().max(128).optional()
})

const stopLanUploadSchema = z
  .object({
    sessionId: z.string().max(64).optional()
  })
  .optional()

const CONFIG_ERROR_TAGS = new Set(['NO_API_KEY', 'CONFIG', 'NOT_CONFIGURED', 'VISION_NOT_SUPPORTED'])
const UPSTREAM_ERROR_TAGS = new Set(['API_ERROR', 'STREAM_ERROR'])
const NETWORK_ERROR_MESSAGE =
  /fetch failed|socket hang up|ECONNREFUSED|ECONNRESET|ENOTFOUND|EAI_AGAIN|ETIMEDOUT/i

function isAborted(error: unknown): boolean {
  if (error instanceof Error && error.name === 'AbortError') return true
  const message = error instanceof Error ? error.message : String(error)
  return message.startsWith('[ABORTED]')
}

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

function toAiFailure(error: unknown): IpcFailure | null {
  if (isAborted(error)) return null
  const raw = error instanceof Error ? error.message : String(error)
  if (error instanceof TypeError) return new IpcFailure('UPSTREAM', raw)
  return classifyAiMessage(raw)
}

export function registerWritingTranslationIpc(): void {
  ipcMain.handle(IPC.WT_LIST_SETS, (): WtSetSummary[] => guard(() => listWtSets()))

  ipcMain.handle(IPC.WT_GET_SET, (_e, raw: unknown): WtSetDetail =>
    guard(() => {
      const { setKey } = parseOrFail(setKeySchema, raw, '获取写作翻译套卷参数不合法')
      const detail = getWtSetById(setKey)
      if (!detail) {
        ipcFail('NOT_FOUND', `未找到写作翻译套卷：${setKey}`)
      }
      return detail
    })
  )

  ipcMain.handle(IPC.WT_GET_VOCAB_GUIDE, (): WtDatasetMeta =>
    guard(() => getWtVocabAndStrategy())
  )

  ipcMain.handle(IPC.WT_SAVE_SUBMISSION, (_e, raw: unknown): WtSubmissionRecord =>
    guard(() => {
      const input = parseOrFail(saveSubmissionSchema, raw, '保存写作翻译作答参数不合法')
      return wtSubmissionRepo.save(input)
    })
  )

  ipcMain.handle(IPC.WT_LIST_SUBMISSIONS, (_e, raw: unknown): WtSubmissionRecord[] =>
    guard(() => {
      const { setKey, taskType } = parseOrFail(
        listSubmissionsSchema,
        raw,
        '查询写作翻译历史参数不合法'
      )
      return wtSubmissionRepo.listBySet(setKey, taskType)
    })
  )

  ipcMain.handle(IPC.WT_DELETE_SUBMISSION, (_e, raw: unknown): void =>
    guard(() => {
      const { id } = parseOrFail(deleteSubmissionSchema, raw, '删除作答记录参数不合法')
      wtSubmissionRepo.remove(id)
    })
  )

  ipcMain.handle(IPC.WT_AI_COACH, async (event, raw: unknown): Promise<WtAiCoachResult> => {
    const input = parseOrFail(aiCoachSchema, raw, 'AI 写作翻译指导参数不合法') as WtAiCoachInput
    const reqId =
      input.requestId || `wt_${input.setKey}_${input.taskType}_${input.mode}_${Date.now()}`

    if (input.mode === 'outline' && !input.forceRefresh) {
      const cached = guard(() => wtAiService.getCachedOutline(input.setKey, input.taskType), 'DB')
      if (cached) {
        return {
          requestId: reqId,
          cached: true,
          cachedContent: cached
        }
      }
    }

    ;(async () => {
      let doneSent = false
      try {
        await wtAiService.runCoach(input, reqId, (streamEvent) => {
          if (event.sender.isDestroyed()) return
          if (streamEvent.type === 'chunk') {
            const chunkPayload: AiStreamChunk = { requestId: reqId, delta: streamEvent.delta }
            event.sender.send(IPC_EVENTS.AI_CHUNK, chunkPayload)
          } else if (streamEvent.type === 'done') {
            doneSent = true
            const donePayload: AiStreamDone = streamEvent.ok
              ? { requestId: reqId, ok: true }
              : {
                  requestId: reqId,
                  ok: false,
                  error: classifyAiMessage(streamEvent.error).message
                }
            event.sender.send(IPC_EVENTS.AI_DONE, donePayload)
          }
        })
      } catch (err) {
        const failure = toAiFailure(err)
        if (!failure) return
        if (!event.sender.isDestroyed() && !doneSent) {
          const donePayload: AiStreamDone = {
            requestId: reqId,
            ok: false,
            error: failure.message
          }
          event.sender.send(IPC_EVENTS.AI_DONE, donePayload)
        }
      }
    })()

    return {
      requestId: reqId,
      cached: false
    }
  })

  ipcMain.handle(IPC.WT_OCR_IMAGE, async (_e, raw: unknown): Promise<WtOcrImageResult> => {
    const input = parseOrFail(ocrImageSchema, raw, '手写识图参数不合法') as WtOcrImageInput
    try {
      return await recognizeHandwritingImage(input)
    } catch (err) {
      const failure = toAiFailure(err)
      if (failure) throw failure
      throw err
    }
  })

  ipcMain.handle(IPC.WT_START_LAN_UPLOAD, (event): Promise<WtLanUploadSession> =>
    guardAsync(() =>
      startLanUploadSession((payload: WtLanImagePayload) => {
        if (!event.sender.isDestroyed()) {
          event.sender.send(IPC_EVENTS.WT_LAN_IMAGE_RECEIVED, payload)
        }
      })
    )
  )

  ipcMain.handle(IPC.WT_STOP_LAN_UPLOAD, (_e, raw?: unknown): void =>
    guard(() => {
      const parsed = parseOrFail(stopLanUploadSchema, raw, '停止局域网传图参数不合法')
      stopLanUploadSession(parsed?.sessionId)
    })
  )
}
