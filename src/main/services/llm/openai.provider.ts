import { cleanApiKey, formatApiErrorMessage } from '../../../shared/key-sanitizer'

export type ChatContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string; detail?: 'auto' | 'low' | 'high' } }

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string | ChatContentPart[]
}

export interface StreamChatParams {
  baseUrl: string
  apiKey: string
  model: string
  messages: ChatMessage[]
  temperature?: number
  signal?: AbortSignal
  onChunk: (delta: string) => void
  onReasoningChunk?: (delta: string) => void
  requestTimeoutMs?: number
  idleTimeoutMs?: number
  maxRetries?: number
}

export interface CompleteChatParams {
  baseUrl: string
  apiKey: string
  model: string
  messages: ChatMessage[]
  temperature?: number
  maxTokens?: number
  signal?: AbortSignal
  timeoutMs?: number
  maxRetries?: number
}

const DEFAULT_STREAM_REQUEST_TIMEOUT_MS = 45_000
const DEFAULT_STREAM_IDLE_TIMEOUT_MS = 45_000
const DEFAULT_COMPLETE_TIMEOUT_MS = 60_000
const DEFAULT_MAX_RETRIES = 2
const BASE_RETRY_DELAY_MS = 800
const MAX_RETRY_DELAY_MS = 4_000

const RETRYABLE_HTTP_STATUSES = new Set([429, 500, 502, 503, 504])
const NON_RETRYABLE_HTTP_STATUSES = new Set([400, 401, 403, 404])
const NETWORK_TRANSIENT_RE = /ECONNRESET|ETIMEDOUT|fetch failed/i

const VISION_TEST_IMAGE_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

const VISION_UNSUPPORTED_DETAIL_RE = /image_url|vision|multimodal|not support|unknown variant/i

class HttpUpstreamError extends Error {
  readonly status: number
  readonly retryAfterMs: number | null

  constructor(status: number, formattedMessage: string, retryAfterMs: number | null) {
    super(`[API_ERROR] ${formattedMessage}`)
    this.name = 'HttpUpstreamError'
    this.status = status
    this.retryAfterMs = retryAfterMs
  }
}

export function isReasoningModel(model: string): boolean {
  const normalized = model.trim().toLowerCase()
  const baseName = normalized.split('/').pop() ?? normalized
  return (
    normalized.includes('deepseek-reasoner') ||
    normalized.includes('deepseek-r1') ||
    /^o[134](-|$)/.test(baseName) ||
    normalized.includes('qwq') ||
    normalized.includes('qvq')
  )
}

export function normalizeBaseUrl(url: string): string {
  const trimmed = url.trim().replace(/\/+$/, '')
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    throw new Error('[CONFIG] Base URL 格式不正确，请输入完整的 http/https 地址')
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('[CONFIG] Base URL 仅支持 http/https 协议')
  }
  if (trimmed.endsWith('/chat/completions')) {
    return trimmed
  }
  return `${trimmed}/chat/completions`
}

function isAbortedError(err: unknown): boolean {
  if (err instanceof Error && err.name === 'AbortError') return true
  const msg = err instanceof Error ? err.message : String(err)
  return msg.startsWith('[ABORTED]')
}

function isNetworkTransientError(err: unknown): boolean {
  if (err instanceof TypeError) return true
  if (!(err instanceof Error)) return false
  if (
    err.message.startsWith('[API_ERROR]') ||
    err.message.startsWith('[CONFIG]') ||
    err.message.startsWith('[STREAM_ERROR]') ||
    err.message.startsWith('[TIMEOUT]') ||
    err.message.startsWith('[ABORTED]')
  ) {
    return false
  }
  const causeCode =
    typeof (err as Error & { cause?: { code?: unknown } }).cause?.code === 'string'
      ? String((err as Error & { cause?: { code?: unknown } }).cause?.code)
      : ''
  return NETWORK_TRANSIENT_RE.test(err.message) || NETWORK_TRANSIENT_RE.test(causeCode)
}

function parseRetryAfterMs(rawHeader: string | null): number | null {
  if (!rawHeader) return null
  const trimmed = rawHeader.trim()
  if (!trimmed) return null
  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    const seconds = Number(trimmed)
    return Number.isFinite(seconds) && seconds >= 0 ? Math.round(seconds * 1000) : null
  }
  const dateMs = Date.parse(trimmed)
  if (Number.isFinite(dateMs)) {
    return Math.max(0, dateMs - Date.now())
  }
  return null
}

function computeRetryDelayMs(retryIndex: number, err: unknown): number {
  const exponential = Math.min(MAX_RETRY_DELAY_MS, BASE_RETRY_DELAY_MS * 2 ** retryIndex)
  if (err instanceof HttpUpstreamError && err.retryAfterMs !== null && err.retryAfterMs > 0) {
    return Math.min(MAX_RETRY_DELAY_MS, err.retryAfterMs)
  }
  return exponential
}

function canRetryError(err: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted || isAbortedError(err)) return false
  if (err instanceof HttpUpstreamError) {
    if (NON_RETRYABLE_HTTP_STATUSES.has(err.status)) return false
    return RETRYABLE_HTTP_STATUSES.has(err.status)
  }
  return isNetworkTransientError(err)
}

function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(new Error('[ABORTED] 请求已由用户取消'))
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)

    const onAbort = (): void => {
      clearTimeout(timer)
      reject(new Error('[ABORTED] 请求已由用户取消'))
    }

    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

async function readErrorText(res: Response): Promise<string> {
  try {
    const errJson = (await res.json()) as { error?: { message?: string } } | unknown
    const msg = (errJson as { error?: { message?: string } })?.error?.message
    return msg || JSON.stringify(errJson)
  } catch {
    try {
      return await res.text()
    } catch {
      return ''
    }
  }
}

function extractErrorMessage(errField: unknown): string {
  if (typeof errField === 'string') return errField
  if (errField && typeof errField === 'object' && 'message' in errField) {
    const msg = (errField as { message?: unknown }).message
    if (typeof msg === 'string' && msg) return msg
  }
  return JSON.stringify(errField)
}

export async function streamChat(params: StreamChatParams): Promise<string> {
  const {
    baseUrl,
    apiKey,
    model,
    messages,
    temperature = 0.3,
    signal,
    onChunk,
    onReasoningChunk,
    requestTimeoutMs = DEFAULT_STREAM_REQUEST_TIMEOUT_MS,
    idleTimeoutMs = DEFAULT_STREAM_IDLE_TIMEOUT_MS,
    maxRetries = DEFAULT_MAX_RETRIES
  } = params

  const sanitizedKey = cleanApiKey(apiKey)
  if (!sanitizedKey) {
    throw new Error('[CONFIG] 未配置 API Key，请先在设置中填写')
  }

  const endpoint = normalizeBaseUrl(baseUrl)
  const payload: Record<string, unknown> = {
    model,
    messages,
    stream: true
  }
  if (!isReasoningModel(model) && temperature !== undefined) {
    payload.temperature = temperature
  }

  const totalAttempts = Math.max(0, maxRetries) + 1

  for (let attempt = 0; attempt < totalAttempts; attempt++) {
    if (signal?.aborted) {
      throw new Error('[ABORTED] 请求已由用户取消')
    }

    let hasEmittedChunk = false
    let abortReason: 'aborted' | 'timeout' | null = null
    const attemptController = new AbortController()
    let requestTimer: ReturnType<typeof setTimeout> | null = null
    let idleTimer: ReturnType<typeof setTimeout> | null = null

    const clearRequestTimer = (): void => {
      if (requestTimer !== null) {
        clearTimeout(requestTimer)
        requestTimer = null
      }
    }

    const clearIdleTimer = (): void => {
      if (idleTimer !== null) {
        clearTimeout(idleTimer)
        idleTimer = null
      }
    }

    const triggerTimeout = (): void => {
      if (abortReason === null) {
        abortReason = 'timeout'
        attemptController.abort()
      }
    }

    const resetIdleTimer = (): void => {
      clearIdleTimer()
      if (Number.isFinite(idleTimeoutMs) && idleTimeoutMs > 0) {
        idleTimer = setTimeout(triggerTimeout, idleTimeoutMs)
      }
    }

    const onExternalAbort = (): void => {
      abortReason = 'aborted'
      attemptController.abort()
    }
    signal?.addEventListener('abort', onExternalAbort, { once: true })

    if (Number.isFinite(requestTimeoutMs) && requestTimeoutMs > 0) {
      requestTimer = setTimeout(triggerTimeout, requestTimeoutMs)
    }

    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sanitizedKey}`
        },
        body: JSON.stringify(payload),
        signal: attemptController.signal
      })

      if (!res.ok) {
        const errText = await readErrorText(res)
        clearRequestTimer()
        const formatted = formatApiErrorMessage(res.status, errText, baseUrl)
        const retryAfterMs = parseRetryAfterMs(res.headers?.get?.('retry-after') ?? null)
        throw new HttpUpstreamError(res.status, formatted, retryAfterMs)
      }

      clearRequestTimer()

      if (!res.body) {
        throw new Error('[STREAM_ERROR] 服务器响应体为空')
      }

      const reader = res.body.getReader()
      const decoder = new TextDecoder('utf-8')
      let buffer = ''
      let fullText = ''

      let rejectAbort: ((err: Error) => void) | null = null
      const abortPromise = new Promise<never>((_resolve, reject) => {
        rejectAbort = reject
      })
      abortPromise.catch(() => {})

      const onAttemptAbort = (): void => {
        reader.cancel().catch(() => {})
        rejectAbort?.(
          abortReason === 'timeout'
            ? new Error('[TIMEOUT] 请求超时，上游模型长时间未响应，请检查网络或切换模型')
            : new Error('[ABORTED] 请求已由用户取消')
        )
      }
      attemptController.signal.addEventListener('abort', onAttemptAbort, { once: true })

      const processLine = (line: string): boolean => {
        const trimmed = line.trim()
        if (!trimmed || trimmed.startsWith(':') || trimmed.startsWith('event:')) return false

        if (trimmed === 'data: [DONE]' || trimmed === 'data:[DONE]') {
          return true
        }

        if (trimmed.startsWith('data:')) {
          const jsonStr = trimmed.slice(5).trim()
          if (jsonStr === '[DONE]') {
            return true
          }

          let data: {
            error?: unknown
            choices?: Array<{
              delta?: {
                content?: string
                reasoning_content?: string
                reasoning?: string
              }
            }>
          }
          try {
            data = JSON.parse(jsonStr) as {
              error?: unknown
              choices?: Array<{
                delta?: {
                  content?: string
                  reasoning_content?: string
                  reasoning?: string
                }
              }>
            }
          } catch {
            // 忽略非 JSON 行
            return false
          }

          if (data && data.error) {
            throw new Error(`[API_ERROR] ${extractErrorMessage(data.error)}`)
          }

          const deltaObj = data?.choices?.[0]?.delta
          const reasoningDelta = deltaObj?.reasoning_content ?? deltaObj?.reasoning
          if (reasoningDelta) {
            hasEmittedChunk = true
            resetIdleTimer()
            onReasoningChunk?.(reasoningDelta)
          }

          const contentDelta = deltaObj?.content
          if (contentDelta) {
            hasEmittedChunk = true
            resetIdleTimer()
            fullText += contentDelta
            onChunk(contentDelta)
          }
        }
        return false
      }

      try {
        resetIdleTimer()
        if (attemptController.signal.aborted) {
          throw abortReason === 'timeout'
            ? new Error('[TIMEOUT] 请求超时，上游模型长时间未响应，请检查网络或切换模型')
            : new Error('[ABORTED] 请求已由用户取消')
        }

        while (true) {
          const { done, value } = await Promise.race([reader.read(), abortPromise])
          if (done) break

          buffer += decoder.decode(value, { stream: true })
          const lines = buffer.split(/\r?\n/)
          buffer = lines.pop() ?? ''

          for (const line of lines) {
            if (processLine(line)) return fullText
          }
        }

        // 冲洗多字节 UTF-8 尾块与不带换行符的最后一行 SSE 事件
        buffer += decoder.decode()
        if (buffer.trim()) {
          processLine(buffer)
        }
      } finally {
        attemptController.signal.removeEventListener('abort', onAttemptAbort)
        reader.releaseLock()
      }

      return fullText
    } catch (err: unknown) {
      let normalizedErr: unknown = err
      if (abortReason === 'aborted' || signal?.aborted) {
        normalizedErr = new Error('[ABORTED] 请求已由用户取消')
      } else if (abortReason === 'timeout') {
        normalizedErr = new Error('[TIMEOUT] 请求超时，上游模型长时间未响应，请检查网络或切换模型')
      }

      if (!hasEmittedChunk && attempt < totalAttempts - 1 && canRetryError(normalizedErr, signal)) {
        const delayMs = computeRetryDelayMs(attempt, normalizedErr)
        await sleepWithAbort(delayMs, signal)
        continue
      }

      throw normalizedErr
    } finally {
      clearRequestTimer()
      clearIdleTimer()
      signal?.removeEventListener('abort', onExternalAbort)
    }
  }

  throw new Error('[STREAM_ERROR] 流式请求失败')
}

export async function completeChat(params: CompleteChatParams): Promise<string> {
  const {
    baseUrl,
    apiKey,
    model,
    messages,
    temperature = 0.1,
    maxTokens = 4096,
    signal,
    timeoutMs = DEFAULT_COMPLETE_TIMEOUT_MS,
    maxRetries = DEFAULT_MAX_RETRIES
  } = params

  const sanitizedKey = cleanApiKey(apiKey)
  if (!sanitizedKey) {
    throw new Error('[CONFIG] 未配置 API Key，请先在设置中填写')
  }

  const endpoint = normalizeBaseUrl(baseUrl)
  const payload: Record<string, unknown> = {
    model,
    messages,
    max_tokens: maxTokens,
    stream: false
  }
  if (!isReasoningModel(model) && temperature !== undefined) {
    payload.temperature = temperature
  }

  const totalAttempts = Math.max(0, maxRetries) + 1

  for (let attempt = 0; attempt < totalAttempts; attempt++) {
    if (signal?.aborted) {
      throw new Error('[ABORTED] 请求已由用户取消')
    }

    let abortReason: 'aborted' | 'timeout' | null = null
    const attemptController = new AbortController()
    let timeoutTimer: ReturnType<typeof setTimeout> | null = null

    const onExternalAbort = (): void => {
      abortReason = 'aborted'
      attemptController.abort()
    }
    signal?.addEventListener('abort', onExternalAbort, { once: true })

    if (Number.isFinite(timeoutMs) && timeoutMs > 0) {
      timeoutTimer = setTimeout(() => {
        if (abortReason === null) {
          abortReason = 'timeout'
          attemptController.abort()
        }
      }, timeoutMs)
    }

    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sanitizedKey}`
        },
        body: JSON.stringify(payload),
        signal: attemptController.signal
      })

      if (!res.ok) {
        const errText = await readErrorText(res)
        const formatted = formatApiErrorMessage(res.status, errText, baseUrl)
        const retryAfterMs = parseRetryAfterMs(res.headers?.get?.('retry-after') ?? null)
        throw new HttpUpstreamError(res.status, formatted, retryAfterMs)
      }

      const data = (await res.json()) as {
        error?: unknown
        choices?: Array<{
          message?: { content?: string | Array<{ type?: string; text?: string }> }
        }>
      }
      if (data && data.error) {
        throw new Error(`[API_ERROR] ${extractErrorMessage(data.error)}`)
      }

      const rawContent = data.choices?.[0]?.message?.content
      if (typeof rawContent === 'string') return rawContent
      if (Array.isArray(rawContent)) {
        return rawContent
          .map((part) => (part?.type === 'text' && typeof part.text === 'string' ? part.text : ''))
          .join('')
      }
      return ''
    } catch (err: unknown) {
      let normalizedErr: unknown = err
      if (abortReason === 'aborted' || signal?.aborted) {
        normalizedErr = new Error('[ABORTED] 请求已由用户取消')
      } else if (abortReason === 'timeout') {
        normalizedErr = new Error('[TIMEOUT] 请求超时，上游模型长时间未响应，请检查网络或切换模型')
      }

      if (attempt < totalAttempts - 1 && canRetryError(normalizedErr, signal)) {
        const delayMs = computeRetryDelayMs(attempt, normalizedErr)
        await sleepWithAbort(delayMs, signal)
        continue
      }

      throw normalizedErr
    } finally {
      if (timeoutTimer !== null) {
        clearTimeout(timeoutTimer)
      }
      signal?.removeEventListener('abort', onExternalAbort)
    }
  }

  throw new Error('[API_ERROR] 请求失败')
}

export async function testConnection(config: {
  baseUrl: string
  apiKey: string
  model: string
  mode?: 'text' | 'vision'
}): Promise<{ ok: boolean; message: string }> {
  const mode = config.mode === 'vision' ? 'vision' : 'text'
  const timeoutMs = mode === 'vision' ? 15_000 : 12_000

  try {
    const sanitizedKey = cleanApiKey(config.apiKey)
    if (!sanitizedKey) {
      return { ok: false, message: '未输入有效的 API Key' }
    }

    const endpoint = normalizeBaseUrl(config.baseUrl)
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), timeoutMs)

    const messages: ChatMessage[] =
      mode === 'vision'
        ? [
            {
              role: 'user',
              content: [
                { type: 'text', text: 'Reply with OK.' },
                { type: 'image_url', image_url: { url: VISION_TEST_IMAGE_DATA_URL } }
              ]
            }
          ]
        : [{ role: 'user', content: 'Hi' }]

    let res: Response
    try {
      res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sanitizedKey}`
        },
        body: JSON.stringify({
          model: config.model,
          messages,
          max_tokens: 5,
          stream: false
        }),
        signal: controller.signal
      })
    } finally {
      clearTimeout(timeout)
    }

    if (res.ok) {
      return {
        ok: true,
        message: mode === 'vision' ? '视觉模型连接成功！支持图像识别' : '连接成功！API 配置有效'
      }
    }

    const detail = await readErrorText(res)

    if (mode === 'vision' && VISION_UNSUPPORTED_DETAIL_RE.test(detail)) {
      return {
        ok: false,
        message: `当前模型不支持图像识别，请更换支持多模态的视觉模型（${detail}）`
      }
    }

    const formatted = formatApiErrorMessage(res.status, detail, config.baseUrl)
    return { ok: false, message: formatted }
  } catch (err: unknown) {
    if (err instanceof Error && err.name === 'AbortError') {
      const sec = Math.round(timeoutMs / 1000)
      return { ok: false, message: `连接超时（${sec}秒），请检查网络或代理地址` }
    }
    return { ok: false, message: err instanceof Error ? err.message : String(err) }
  }
}
