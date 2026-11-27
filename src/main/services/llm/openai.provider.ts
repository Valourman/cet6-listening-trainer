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
}

export interface CompleteChatParams {
  baseUrl: string
  apiKey: string
  model: string
  messages: ChatMessage[]
  temperature?: number
  maxTokens?: number
  signal?: AbortSignal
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

export async function streamChat(params: StreamChatParams): Promise<string> {
  const { baseUrl, apiKey, model, messages, temperature = 0.3, signal, onChunk } = params

  const sanitizedKey = cleanApiKey(apiKey)
  if (!sanitizedKey) {
    throw new Error('[CONFIG] 未配置 API Key，请先在设置中填写')
  }

  const endpoint = normalizeBaseUrl(baseUrl)
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${sanitizedKey}`
    },
    body: JSON.stringify({
      model,
      messages,
      temperature,
      stream: true
    }),
    signal
  })

  if (!res.ok) {
    let errText = ''
    try {
      const errJson = (await res.json()) as any
      errText = errJson?.error?.message || JSON.stringify(errJson)
    } catch {
      errText = await res.text()
    }
    const formatted = formatApiErrorMessage(res.status, errText, baseUrl)
    throw new Error(`[API_ERROR] ${formatted}`)
  }

  if (!res.body) {
    throw new Error('[STREAM_ERROR] 服务器响应体为空')
  }

  const reader = res.body.getReader()
  const decoder = new TextDecoder('utf-8')
  let buffer = ''
  let fullText = ''

  const processLine = (line: string): boolean => {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith(':') || trimmed.startsWith('event:')) return false

    if (trimmed === 'data: [DONE]') {
      return true
    }

    if (trimmed.startsWith('data:')) {
      const jsonStr = trimmed.slice(5).trim()
      try {
        const data = JSON.parse(jsonStr) as {
          choices?: Array<{ delta?: { content?: string } }>
        }
        const delta = data.choices?.[0]?.delta?.content
        if (delta) {
          fullText += delta
          onChunk(delta)
        }
      } catch {
        // 忽略非 JSON 行
      }
    }
    return false
  }

  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break

      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split('\n')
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
  } catch (err: unknown) {
    if (signal?.aborted) {
      throw new Error('[ABORTED] 请求已由用户取消')
    }
    throw err
  } finally {
    reader.releaseLock()
  }

  return fullText
}

export async function completeChat(params: CompleteChatParams): Promise<string> {
  const { baseUrl, apiKey, model, messages, temperature = 0.1, maxTokens = 4096, signal } = params

  const sanitizedKey = cleanApiKey(apiKey)
  if (!sanitizedKey) {
    throw new Error('[CONFIG] 未配置 API Key，请先在设置中填写')
  }

  const endpoint = normalizeBaseUrl(baseUrl)
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${sanitizedKey}`
    },
    body: JSON.stringify({
      model,
      messages,
      temperature,
      max_tokens: maxTokens,
      stream: false
    }),
    signal
  })

  if (!res.ok) {
    let errText = ''
    try {
      const errJson = (await res.json()) as any
      errText = errJson?.error?.message || JSON.stringify(errJson)
    } catch {
      errText = await res.text()
    }
    const formatted = formatApiErrorMessage(res.status, errText, baseUrl)
    throw new Error(`[API_ERROR] ${formatted}`)
  }

  const data = (await res.json()) as {
    choices?: Array<{
      message?: { content?: string | Array<{ type?: string; text?: string }> }
    }>
  }
  const rawContent = data.choices?.[0]?.message?.content
  if (typeof rawContent === 'string') return rawContent
  if (Array.isArray(rawContent)) {
    return rawContent
      .map((part) => (part?.type === 'text' && typeof part.text === 'string' ? part.text : ''))
      .join('')
  }
  return ''
}

export async function testConnection(config: {
  baseUrl: string
  apiKey: string
  model: string
}): Promise<{ ok: boolean; message: string }> {
  try {
    const sanitizedKey = cleanApiKey(config.apiKey)
    if (!sanitizedKey) {
      return { ok: false, message: '未输入有效的 API Key' }
    }

    const endpoint = normalizeBaseUrl(config.baseUrl)
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 12000)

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
          messages: [{ role: 'user', content: 'Hi' }],
          max_tokens: 5,
          stream: false
        }),
        signal: controller.signal
      })
    } finally {
      clearTimeout(timeout)
    }

    if (res.ok) {
      return { ok: true, message: '连接成功！API 配置有效' }
    }

    let detail = ''
    try {
      const err = (await res.json()) as any
      detail = err?.error?.message || JSON.stringify(err)
    } catch {
      detail = await res.text()
    }

    const formatted = formatApiErrorMessage(res.status, detail, config.baseUrl)
    return { ok: false, message: formatted }
  } catch (err: any) {
    if (err.name === 'AbortError') {
      return { ok: false, message: '连接超时（12秒），请检查网络或代理地址' }
    }
    return { ok: false, message: err?.message || String(err) }
  }
}
