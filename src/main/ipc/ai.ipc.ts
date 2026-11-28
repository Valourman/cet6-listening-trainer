import { ipcMain } from 'electron'
import { IPC } from '../../shared/ipc-channels'
import { aiService } from '../services/llm/ai.service'
import { analyzeService } from '../services/agent/analyze.service'
import {
  abortAgentRequest,
  runIpcAiStream,
  toAiFailure
} from '../services/agent/agent-runtime'
import { testConnection } from '../services/llm/openai.provider'
import { settingsRepo } from '../db/repositories/settings.repository'
import { cleanApiKey } from '../../shared/key-sanitizer'
import { guard, guardAsync, ipcFail } from '../utils/errors'
import type {
  AiAnalyzeTranscriptInput,
  AiExplainResult,
  AiTestConnectionInput,
  SectionCode
} from '../../shared/types/domain'

export function registerAiIpc(): void {
  ipcMain.handle(
    IPC.AI_TEST_CONNECTION,
    async (
      _event,
      input?: AiTestConnectionInput
    ): Promise<{ ok: boolean; message: string }> =>
      guardAsync(async () => {
        const mode = input?.mode === 'vision' ? 'vision' : 'text'
        const current =
          mode === 'vision'
            ? settingsRepo.getVisionAiCredentials()
            : settingsRepo.getAiCredentials()
        const baseUrl = input?.baseUrl?.trim() || current.baseUrl
        const rawKey = input?.apiKey !== undefined ? input.apiKey : current.apiKey
        const apiKey = cleanApiKey(rawKey)
        const model = input?.model?.trim() || current.model
        if (!apiKey) ipcFail('VALIDATION', '未配置 API Key，请先在设置中填写')

        try {
          return await testConnection({ baseUrl, apiKey, model, mode })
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
      abortAgentRequest(requestId)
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
      runIpcAiStream(event.sender, requestId, (push) =>
        aiService.explainQuestion(
          questionId,
          requestId,
          (delta) => push({ type: 'chunk', requestId, delta, channel: 'content' }),
          Boolean(forceRefresh),
          (delta) => push({ type: 'chunk', requestId, delta, channel: 'reasoning' })
        )
      )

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

      runIpcAiStream(event.sender, reqId, (push) =>
        aiService.previewSectionOptions(
          paperId,
          section,
          reqId,
          (delta) => push({ type: 'chunk', requestId: reqId, delta, channel: 'content' }),
          Boolean(forceRefresh),
          (delta) => push({ type: 'chunk', requestId: reqId, delta, channel: 'reasoning' })
        )
      )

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
      { paperId, section, requestId, forceRefresh }: AiAnalyzeTranscriptInput
    ): Promise<AiExplainResult> => {
      const reqId = requestId || `t_${paperId}_${section}_${Date.now()}`
      // 1. 先查缓存（仅非强制刷新时）
      if (!forceRefresh) {
        const cached = guard(() => analyzeService.getCachedTranscriptAnalysis(paperId, section), 'DB')
        if (cached) {
          return {
            requestId: reqId,
            cached: true,
            cachedContent: cached
          }
        }
      }

      // 2. 未命中或强制刷新则 fire-and-forget 跑 analyzeService.analyzeTranscript
      runIpcAiStream(event.sender, reqId, (push) =>
        analyzeService.analyzeTranscript(paperId, section, reqId, push, Boolean(forceRefresh))
      )

      return {
        requestId: reqId,
        cached: false
      }
    }
  )
}
