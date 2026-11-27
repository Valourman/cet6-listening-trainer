import { ipcMain } from 'electron'
import { IPC, IPC_EVENTS } from '../../shared/ipc-channels'
import { aiService } from '../services/llm/ai.service'
import { analyzeService } from '../services/agent/analyze.service'
import { wtAiService } from '../services/agent/writing-translation-ai.service'
import { readingAiService } from '../services/agent/reading-ai.service'
import { testConnection } from '../services/llm/openai.provider'
import { settingsRepo } from '../db/repositories/settings.repository'
import { cleanApiKey } from '../../shared/key-sanitizer'
import { IpcFailure, guard, guardAsync, ipcFail } from '../utils/errors'
import type {
  AiExplainResult,
  AiStreamChunk,
  AiStreamDone,
  SectionCode
} from '../../shared/types/domain'

/**
 * 服务层用 `[TAG] message` 标记错误来源，这里把 TAG 映射成渲染层能分辨的 IPC 错误码。
 * 不映射的话，Electron 序列化后只剩 message，渲染层一律当 UNKNOWN 处理。
 */
const CONFIG_ERROR_TAGS = new Set(['NO_API_KEY', 'CONFIG', 'NOT_CONFIGURED'])
const UPSTREAM_ERROR_TAGS = new Set(['API_ERROR', 'STREAM_ERROR'])

/** 用户主动取消：不算失败，调用方静默收尾 */
function isAborted(error: unknown): boolean {
  if (error instanceof Error && error.name === 'AbortError') return true
  const message = error instanceof Error ? error.message : String(error)
  return message.startsWith('[ABORTED]')
}

/** 网络层失败：fetch 抛 TypeError，Node 侧还会带这些 errno 文案 */
const NETWORK_ERROR_MESSAGE =
  /fetch failed|socket hang up|ECONNREFUSED|ECONNRESET|ENOTFOUND|EAI_AGAIN|ETIMEDOUT/i

/** 按 `[TAG] message` 归类；服务层推来的 done.error 也走这里，保证两条路径同一套码 */
function classifyAiMessage(raw: string): IpcFailure {
  const matched = /^\[([A-Z_]+)\]\s*([\s\S]*)$/.exec(raw)
  const tag = matched?.[1] ?? ''
  const detail = (matched?.[2] ?? raw).trim() || raw

  if (CONFIG_ERROR_TAGS.has(tag)) return new IpcFailure('VALIDATION', detail)
  if (tag === 'NOT_FOUND') return new IpcFailure('NOT_FOUND', detail)
  if (UPSTREAM_ERROR_TAGS.has(tag)) return new IpcFailure('UPSTREAM', detail)
  if (NETWORK_ERROR_MESSAGE.test(raw)) return new IpcFailure('UPSTREAM', detail)
  return new IpcFailure('UNKNOWN', detail)
}

/**
 * 归类服务层异常。
 * 返回 null 表示「用户取消」，调用方不应再推 `ai:done`——渲染层点了停止后已自行收尾，
 * 再推一条 ok:false 会把状态翻回「解析失败」。
 */
function toAiFailure(error: unknown): IpcFailure | null {
  if (isAborted(error)) return null
  const raw = error instanceof Error ? error.message : String(error)
  if (error instanceof TypeError) return new IpcFailure('UPSTREAM', raw)
  return classifyAiMessage(raw)
}

export function registerAiIpc(): void {
  ipcMain.handle(
    IPC.AI_TEST_CONNECTION,
    async (
      _event,
      input?: { baseUrl?: string; apiKey?: string; model?: string }
    ): Promise<{ ok: boolean; message: string }> =>
      guardAsync(async () => {
        const current = settingsRepo.getAiCredentials()
        const baseUrl = input?.baseUrl || current.baseUrl
        const rawKey = input?.apiKey !== undefined ? input.apiKey : current.apiKey
        const apiKey = cleanApiKey(rawKey)
        const model = input?.model || current.model
        if (!apiKey) ipcFail('VALIDATION', '未配置 API Key，请先在设置中填写')

        try {
          return await testConnection({ baseUrl, apiKey, model })
        } catch (error) {
          const failure = toAiFailure(error)
          if (!failure) return { ok: false, message: '连接测试已取消' }
          throw failure
        }
      })
  )

  ipcMain.handle(IPC.AI_ABORT, (_event, { requestId }: { requestId: string }) => {
    // 取消是尽力而为：目标已结束 / requestId 不存在时静默忽略，不把取消失败抛给渲染层
    try {
      aiService.abort(requestId)
      analyzeService.abort(requestId)
      wtAiService.abort(requestId)
      readingAiService.abort(requestId)
    } catch (error) {
      console.warn('[ai] 取消请求失败：', error)
    }
  })

  ipcMain.handle(
    IPC.AI_EXPLAIN_QUESTION,
    async (
      event,
      {
        questionId,
        requestId,
        forceRefresh
      }: { questionId: number; requestId: string; forceRefresh?: boolean }
    ): Promise<AiExplainResult> => {
      // 1. 先探测缓存
      if (!forceRefresh) {
        const cached = guard(() => aiService.getCachedQuestionExplanation(questionId), 'DB')
        if (cached) {
          return {
            requestId,
            cached: true,
            cachedContent: cached
          }
        }
      }

      // 2. 异步流式启动
      ;(async () => {
        try {
          await aiService.explainQuestion(
            questionId,
            requestId,
            (delta) => {
              if (!event.sender.isDestroyed()) {
                const chunkPayload: AiStreamChunk = { requestId, delta }
                event.sender.send(IPC_EVENTS.AI_CHUNK, chunkPayload)
              }
            },
            Boolean(forceRefresh)
          )
          if (!event.sender.isDestroyed()) {
            const donePayload: AiStreamDone = { requestId, ok: true }
            event.sender.send(IPC_EVENTS.AI_DONE, donePayload)
          }
        } catch (err) {
          const failure = toAiFailure(err)
          if (!failure) return
          if (!event.sender.isDestroyed()) {
            const donePayload: AiStreamDone = { requestId, ok: false, error: failure.message }
            event.sender.send(IPC_EVENTS.AI_DONE, donePayload)
          }
        }
      })()

      return {
        requestId,
        cached: false
      }
    }
  )

  ipcMain.handle(
    IPC.AI_PREVIEW_OPTIONS,
    async (
      event,
      {
        paperId,
        section,
        requestId,
        forceRefresh
      }: { paperId: number; section: SectionCode; requestId?: string; forceRefresh?: boolean }
    ): Promise<AiExplainResult> => {
      const reqId = requestId || `opt_${paperId}_${section}_${Date.now()}`
      if (!forceRefresh) {
        const cached = guard(() => aiService.getCachedOptionsPreview(paperId, section), 'DB')
        if (cached) {
          return {
            requestId: reqId,
            cached: true,
            cachedContent: cached
          }
        }
      }

      ;(async () => {
        try {
          await aiService.previewSectionOptions(
            paperId,
            section,
            reqId,
            (delta) => {
              if (!event.sender.isDestroyed()) {
                const chunkPayload: AiStreamChunk = { requestId: reqId, delta }
                event.sender.send(IPC_EVENTS.AI_CHUNK, chunkPayload)
              }
            },
            Boolean(forceRefresh)
          )
          if (!event.sender.isDestroyed()) {
            const donePayload: AiStreamDone = { requestId: reqId, ok: true }
            event.sender.send(IPC_EVENTS.AI_DONE, donePayload)
          }
        } catch (err) {
          const failure = toAiFailure(err)
          if (!failure) return
          if (!event.sender.isDestroyed()) {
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
    }
  )

  ipcMain.handle(
    IPC.AI_ANALYZE_TRANSCRIPT,
    async (
      event,
      { paperId, section, requestId }: { paperId: number; section: SectionCode; requestId?: string }
    ): Promise<AiExplainResult> => {
      const reqId = requestId || `t_${paperId}_${section}_${Date.now()}`
      // 1. 先查缓存
      const cached = guard(() => analyzeService.getCachedTranscriptAnalysis(paperId, section), 'DB')
      if (cached) {
        return {
          requestId: reqId,
          cached: true,
          cachedContent: cached
        }
      }

      // 2. 未命中则 fire-and-forget 跑 analyzeService.analyzeTranscript
      ;(async () => {
        let doneSent = false
        try {
          await analyzeService.analyzeTranscript(paperId, section, reqId, (streamEvent) => {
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
    }
  )
}
