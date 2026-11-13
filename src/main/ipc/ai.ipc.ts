import { ipcMain } from 'electron'
import { IPC, IPC_EVENTS } from '../../shared/ipc-channels'
import { aiService } from '../services/llm/ai.service'
import { analyzeService } from '../services/agent/analyze.service'
import { testConnection } from '../services/llm/openai.provider'
import { settingsRepo } from '../db/repositories/settings.repository'
import { cleanApiKey } from '../../shared/key-sanitizer'
import type {
  AiExplainResult,
  AiStreamChunk,
  AiStreamDone,
  SectionCode
} from '../../shared/types/domain'

export function registerAiIpc(): void {
  ipcMain.handle(
    IPC.AI_TEST_CONNECTION,
    async (
      _event,
      input?: { baseUrl?: string; apiKey?: string; model?: string }
    ): Promise<{ ok: boolean; message: string }> => {
      const current = settingsRepo.getAiCredentials()
      const baseUrl = input?.baseUrl || current.baseUrl
      const rawKey = input?.apiKey !== undefined ? input.apiKey : current.apiKey
      const apiKey = cleanApiKey(rawKey)
      const model = input?.model || current.model
      if (!apiKey) return { ok: false, message: '未配置 API Key' }
      return testConnection({ baseUrl, apiKey, model })
    }
  )

  ipcMain.handle(IPC.AI_ABORT, (_event, { requestId }: { requestId: string }) => {
    aiService.abort(requestId)
    analyzeService.abort(requestId)
  })

  ipcMain.handle(
    IPC.AI_EXPLAIN_QUESTION,
    async (
      event,
      { questionId, requestId }: { questionId: number; requestId: string }
    ): Promise<AiExplainResult> => {
      // 1. 先探测缓存
      const cached = aiService.getCachedQuestionExplanation(questionId)
      if (cached) {
        return {
          requestId,
          cached: true,
          cachedContent: cached
        }
      }

      // 2. 异步流式启动
      ;(async () => {
        try {
          await aiService.explainQuestion(questionId, requestId, (delta) => {
            if (!event.sender.isDestroyed()) {
              const chunkPayload: AiStreamChunk = { requestId, delta }
              event.sender.send(IPC_EVENTS.AI_CHUNK, chunkPayload)
            }
          })
          if (!event.sender.isDestroyed()) {
            const donePayload: AiStreamDone = { requestId, ok: true }
            event.sender.send(IPC_EVENTS.AI_DONE, donePayload)
          }
        } catch (err) {
          if (!event.sender.isDestroyed()) {
            const errorMsg = err instanceof Error ? err.message : String(err)
            const donePayload: AiStreamDone = { requestId, ok: false, error: errorMsg }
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
    IPC.AI_ANALYZE_TRANSCRIPT,
    async (
      event,
      { paperId, section, requestId }: { paperId: number; section: SectionCode; requestId?: string }
    ): Promise<AiExplainResult> => {
      const reqId = requestId || `t_${paperId}_${section}_${Date.now()}`
      // 1. 先查缓存
      const cached = analyzeService.getCachedTranscriptAnalysis(paperId, section)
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
                : { requestId: reqId, ok: false, error: streamEvent.error }
              event.sender.send(IPC_EVENTS.AI_DONE, donePayload)
            }
          })
        } catch (err) {
          if (!event.sender.isDestroyed() && !doneSent) {
            const errorMsg = err instanceof Error ? err.message : String(err)
            const donePayload: AiStreamDone = { requestId: reqId, ok: false, error: errorMsg }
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
