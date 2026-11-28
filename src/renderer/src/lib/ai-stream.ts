import type { AiStreamChunk, AiStreamDone } from '@shared/types/domain'

export interface AiStreamHandlers {
  onChunk: (delta: string) => void
  onReasoningChunk?: (delta: string) => void
  onDone: (payload: AiStreamDone) => void
}

const subscribers = new Map<string, AiStreamHandlers>()
let offGlobalChunk: (() => void) | null = null
let offGlobalDone: (() => void) | null = null

function ensureGlobalListeners(): void {
  if (offGlobalChunk || offGlobalDone) return
  if (typeof window === 'undefined' || !window.api?.ai) return

  offGlobalChunk = window.api.ai.onChunk((payload: AiStreamChunk) => {
    const handler = subscribers.get(payload.requestId)
    if (payload.channel === 'reasoning') {
      handler?.onReasoningChunk?.(payload.delta)
    } else {
      handler?.onChunk(payload.delta)
    }
  })

  offGlobalDone = window.api.ai.onDone((payload: AiStreamDone) => {
    const handler = subscribers.get(payload.requestId)
    handler?.onDone(payload)
  })
}

function teardownIfIdle(): void {
  if (subscribers.size > 0) return
  offGlobalChunk?.()
  offGlobalDone?.()
  offGlobalChunk = null
  offGlobalDone = null
}

/**
 * AI 流式推送单例分发器。
 * 无论页面同时挂载多少张错题卡/精讲卡，仅在存在活跃请求时向 ipcRenderer
 * 注册至多 1 个 ai:chunk 与 1 个 ai:done 监听器；空闲时监听器数量恒为 0。
 */
export function subscribeAiRequest(requestId: string, handlers: AiStreamHandlers): () => void {
  subscribers.set(requestId, handlers)
  ensureGlobalListeners()

  let active = true
  return () => {
    if (!active) return
    active = false
    if (subscribers.get(requestId) === handlers) {
      subscribers.delete(requestId)
    }
    teardownIfIdle()
  }
}
