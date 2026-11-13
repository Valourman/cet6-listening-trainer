export interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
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

export function normalizeBaseUrl(url: string): string {
  const trimmed = url.trim().replace(/\/+$/, '')
  if (trimmed.endsWith('/chat/completions')) {
    return trimmed
  }
  return `${trimmed}/chat/completions`
}

export async function streamChat(params: StreamChatParams): Promise<string> {
  const { baseUrl, apiKey, model, messages, temperature = 0.3, signal, onChunk } = params

  if (!apiKey) {
    throw new Error('[CONFIG] 未配置 API Key，请先在设置中填写')
  }

  const endpoint = normalizeBaseUrl(baseUrl)
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey.trim()}`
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
    throw new Error(`[API_ERROR] ${res.status} ${res.statusText}: ${errText}`)
  }

  if (!res.body) {
    throw new Error('[STREAM_ERROR] 服务器响应体为空')
  }

  const reader = res.body.getReader()
  const decoder = new TextDecoder('utf-8')
  let buffer = ''
  let fullText = ''

  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break

      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split('\n')
      buffer = lines.pop() ?? ''

      for (const line of lines) {
        const trimmed = line.trim()
        if (!trimmed || trimmed.startsWith(':') || trimmed.startsWith('event:')) continue

        if (trimmed === 'data: [DONE]') {
          return fullText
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
      }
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

export async function testConnection(config: {
  baseUrl: string
  apiKey: string
  model: string
}): Promise<{ ok: boolean; message: string }> {
  try {
    const endpoint = normalizeBaseUrl(config.baseUrl)
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 12000)

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.apiKey.trim()}`
      },
      body: JSON.stringify({
        model: config.model,
        messages: [{ role: 'user', content: 'Hi' }],
        max_tokens: 5,
        stream: false
      }),
      signal: controller.signal
    })

    clearTimeout(timeout)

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
    return { ok: false, message: `HTTP ${res.status}: ${detail}` }
  } catch (err: any) {
    if (err.name === 'AbortError') {
      return { ok: false, message: '连接超时（12秒），请检查网络或代理地址' }
    }
    return { ok: false, message: err?.message || String(err) }
  }
}
