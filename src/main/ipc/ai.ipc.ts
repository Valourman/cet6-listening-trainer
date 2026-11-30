import { randomUUID } from 'node:crypto'
import { ipcMain } from 'electron'
import { z } from 'zod'
import { IPC } from '../../shared/ipc-channels'
import { aiService } from '../services/llm/ai.service'
import { analyzeService } from '../services/agent/analyze.service'
import {
  abortAgentRequest,
  runIpcAiStream,
  toAiFailure
} from '../services/agent/agent-runtime'
import { testConnection, isLocalEndpoint } from '../services/llm/openai.provider'
import { settingsRepo } from '../db/repositories/settings.repository'
import { aiAnalysisRepo } from '../db/repositories/ai-analysis.repository'
import { cleanApiKey } from '../../shared/key-sanitizer'
import { guard, guardAsync, ipcFail } from '../utils/errors'
import { parseOrFail } from './helpers'
import type {
  AiCacheStats,
  AiExplainResult,
  AiTestConnectionInput,
  SectionCode
} from '../../shared/types/domain'

const sectionEnum = z.enum(['A', 'B', 'C'])

const testConnectionSchema = z
  .object({
    baseUrl: z.string().max(500).optional(),
    apiKey: z.string().max(500).optional(),
    model: z.string().max(200).optional(),
    mode: z.enum(['text', 'vision']).optional()
  })
  .optional()

const abortSchema = z.object({
  requestId: z.string().trim().min(1).max(128)
})

const explainQuestionSchema = z.object({
  questionId: z.number().int().positive(),
  requestId: z.string().trim().min(1).max(128).optional(),
  forceRefresh: z.boolean().optional(),
  selectedLabel: z.string().trim().max(8).nullable().optional()
})

const previewOptionsSchema = z.object({
  paperId: z.number().int().positive(),
  section: sectionEnum,
  requestId: z.string().trim().min(1).max(128).optional(),
  forceRefresh: z.boolean().optional()
})

const analyzeTranscriptSchema = z.object({
  paperId: z.number().int().positive(),
  section: sectionEnum,
  requestId: z.string().trim().min(1).max(128).optional(),
  forceRefresh: z.boolean().optional()
})

function extractHttpOrigin(rawUrl: string): string | null {
  const trimmed = rawUrl.trim()
  if (!trimmed) return null
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
    return parsed.origin.toLowerCase()
  } catch {
    return null
  }
}

export function registerAiIpc(): void {
  ipcMain.handle(
    IPC.AI_TEST_CONNECTION,
    async (_event, raw: unknown): Promise<{ ok: boolean; message: string }> =>
      guardAsync(async () => {
        const input: AiTestConnectionInput = parseOrFail(
          testConnectionSchema,
          raw,
          'AI 连通测试参数不合法'
        ) ?? {}
        const mode = input.mode === 'vision' ? 'vision' : 'text'
        const current =
          mode === 'vision'
            ? settingsRepo.getVisionAiCredentials()
            : settingsRepo.getAiCredentials()
        const customBaseUrl = input.baseUrl?.trim() ?? ''
        const hasCustomBaseUrl = customBaseUrl.length > 0
        const customOrigin = hasCustomBaseUrl ? extractHttpOrigin(customBaseUrl) : null
        if (hasCustomBaseUrl && !customOrigin) {
          ipcFail('VALIDATION', '自定义接口地址不是合法的 http/https URL')
        }
        const currentOrigin = extractHttpOrigin(current.baseUrl)
        const isCrossOriginOverride =
          hasCustomBaseUrl && (!currentOrigin || customOrigin !== currentOrigin)

        const baseUrl = customBaseUrl || current.baseUrl
        const explicitKey = input.apiKey !== undefined ? cleanApiKey(input.apiKey) : ''
        if (isCrossOriginOverride && !explicitKey && !isLocalEndpoint(baseUrl)) {
          ipcFail('VALIDATION', '更换自定义接口地址测试时，请显式填写该地址对应的 API Key')
        }
        const rawKey = isCrossOriginOverride
          ? (input.apiKey ?? '')
          : input.apiKey !== undefined
            ? input.apiKey
            : current.apiKey
        const apiKey = cleanApiKey(rawKey)
        const model = input.model?.trim() || current.model
        if (!apiKey && !isLocalEndpoint(baseUrl)) {
          ipcFail('VALIDATION', '未配置 API Key，请先在设置中填写')
        }

        try {
          return await testConnection({ baseUrl, apiKey, model, mode })
        } catch (error) {
          const failure = toAiFailure(error)
          if (!failure) return { ok: false, message: '连接测试已取消' }
          throw failure
        }
      }, 'UNKNOWN')
  )

  ipcMain.handle(IPC.AI_ABORT, (_event, raw: unknown) => {
    // 取消是尽力而为：目标已结束 / requestId 不存在时静默忽略，不把取消失败抛给渲染层
    try {
      const { requestId } = parseOrFail(abortSchema, raw, '取消请求参数不合法')
      abortAgentRequest(requestId)
    } catch (error) {
      console.warn('[ai] 取消请求失败：', error)
    }
  })

  ipcMain.handle(IPC.AI_CACHE_STATS, (): AiCacheStats =>
    guard(() => aiAnalysisRepo.getStats())
  )

  ipcMain.handle(IPC.AI_CACHE_CLEAR, (): number => guard(() => aiAnalysisRepo.clearAll()))

  ipcMain.handle(
    IPC.AI_EXPLAIN_QUESTION,
    async (event, raw: unknown): Promise<AiExplainResult> =>
      guardAsync(async () => {
        const { questionId, requestId, forceRefresh, selectedLabel } = parseOrFail(
          explainQuestionSchema,
          raw,
          '题目 AI 解析参数不合法'
        )
        const reqId = requestId || `q_${questionId}_${Date.now()}_${randomUUID().slice(0, 8)}`

        // 1. 先探测缓存
        if (!forceRefresh) {
          const cached = guard(
            () => aiService.getCachedQuestionExplanation(questionId, selectedLabel),
            'DB'
          )
          if (cached) {
            return {
              requestId: reqId,
              cached: true,
              cachedContent: cached.content,
              ...(cached.fallbackModel ? { fallbackModel: cached.fallbackModel } : {})
            }
          }
        }

        // 2. 异步流式启动（done 由 runIpcAiStream 独占推送）
        runIpcAiStream(event.sender, reqId, (push, signal) =>
          aiService.explainQuestion(
            questionId,
            reqId,
            (delta) => push({ type: 'chunk', requestId: reqId, delta, channel: 'content' }),
            Boolean(forceRefresh),
            (delta) => push({ type: 'chunk', requestId: reqId, delta, channel: 'reasoning' }),
            selectedLabel,
            signal
          )
        )

        return { requestId: reqId, cached: false }
      })
  )

  ipcMain.handle(
    IPC.AI_PREVIEW_OPTIONS,
    async (event, raw: unknown): Promise<AiExplainResult> =>
      guardAsync(async () => {
        const parsed = parseOrFail(previewOptionsSchema, raw, '听前选项速通参数不合法')
        const reqId =
          parsed.requestId ||
          `opt_${parsed.paperId}_${parsed.section}_${Date.now()}_${randomUUID().slice(0, 8)}`
        if (!parsed.forceRefresh) {
          const cached = guard(
            () => aiService.getCachedOptionsPreview(parsed.paperId, parsed.section),
            'DB'
          )
          if (cached) {
            return {
              requestId: reqId,
              cached: true,
              cachedContent: cached.content,
              ...(cached.fallbackModel ? { fallbackModel: cached.fallbackModel } : {})
            }
          }
        }

        runIpcAiStream(event.sender, reqId, (push, signal) =>
          aiService.previewSectionOptions(
            parsed.paperId,
            parsed.section,
            reqId,
            (delta) => push({ type: 'chunk', requestId: reqId, delta, channel: 'content' }),
            Boolean(parsed.forceRefresh),
            (delta) => push({ type: 'chunk', requestId: reqId, delta, channel: 'reasoning' }),
            signal
          )
        )

        return { requestId: reqId, cached: false }
      })
  )

  ipcMain.handle(
    IPC.AI_ANALYZE_TRANSCRIPT,
    async (event, raw: unknown): Promise<AiExplainResult> =>
      guardAsync(async () => {
        const parsed = parseOrFail(analyzeTranscriptSchema, raw, '听力原文精讲参数不合法')
        const section = parsed.section as SectionCode
        const reqId =
          parsed.requestId ||
          `t_${parsed.paperId}_${section}_${Date.now()}_${randomUUID().slice(0, 8)}`

        // 1. 先查缓存（仅非强制刷新时）
        if (!parsed.forceRefresh) {
          const cached = guard(
            () => analyzeService.getCachedTranscriptAnalysis(parsed.paperId, section),
            'DB'
          )
          if (cached) {
            return {
              requestId: reqId,
              cached: true,
              cachedContent: cached.content,
              ...(cached.fallbackModel ? { fallbackModel: cached.fallbackModel } : {})
            }
          }
        }

        // 2. 未命中或强制刷新则 fire-and-forget 跑 analyzeTranscript
        runIpcAiStream(event.sender, reqId, (push, signal) =>
          analyzeService.analyzeTranscript(
            parsed.paperId,
            section,
            reqId,
            push,
            Boolean(parsed.forceRefresh),
            signal
          )
        )

        return { requestId: reqId, cached: false }
      })
  )
}
