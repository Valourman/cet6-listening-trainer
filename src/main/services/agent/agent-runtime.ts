import type { WebContents } from 'electron'
import { IPC_EVENTS } from '../../../shared/ipc-channels'
import type { AiStreamChunk, AiStreamDone } from '../../../shared/types/domain'
import { IpcFailure } from '../../utils/errors'

export type AiStreamChannel = 'content' | 'reasoning'

export type AiStreamEvent =
  | { type: 'chunk'; requestId: string; delta: string; channel?: AiStreamChannel }
  | { type: 'done'; requestId: string; ok: true }
  | { type: 'done'; requestId: string; ok: false; error: string }

const activeControllers = new Map<string, AbortController>()

export function registerAbortController(requestId: string): AbortController {
  const existing = activeControllers.get(requestId)
  if (existing) {
    existing.abort()
  }
  const controller = new AbortController()
  activeControllers.set(requestId, controller)
  return controller
}

export function abortAgentRequest(requestId: string): void {
  const controller = activeControllers.get(requestId)
  if (controller) {
    controller.abort()
    activeControllers.delete(requestId)
  }
}

export function releaseAbortController(requestId: string, controller?: AbortController): void {
  const current = activeControllers.get(requestId)
  if (!current) return
  if (!controller || current === controller) {
    activeControllers.delete(requestId)
  }
}

const VALIDATION_ERROR_TAGS = new Set([
  'NO_API_KEY',
  'CONFIG',
  'NOT_CONFIGURED',
  'VISION_NOT_SUPPORTED',
  'VALIDATION'
])
const UPSTREAM_ERROR_TAGS = new Set(['API_ERROR', 'STREAM_ERROR', 'TIMEOUT', 'UPSTREAM'])
const NETWORK_ERROR_MESSAGE =
  /fetch failed|socket hang up|ECONNREFUSED|ECONNRESET|ENOTFOUND|EAI_AGAIN|ETIMEDOUT/i

/** 用户主动取消：不算失败，调用方静默收尾 */
export function isAborted(error: unknown): boolean {
  if (error instanceof Error && error.name === 'AbortError') return true
  const message = error instanceof Error ? error.message : String(error)
  return message.startsWith('[ABORTED]')
}

/** 按 `[TAG] message` 归类；服务层推来的 done.error 也走这里，保证两条路径同一套码 */
export function classifyAiMessage(raw: string): IpcFailure {
  const matched = /^\[([A-Z0-9_]+)\]\s*([\s\S]*)$/.exec(raw)
  const tag = matched?.[1] ?? ''
  const detail = (matched?.[2] ?? raw).trim() || raw

  if (VALIDATION_ERROR_TAGS.has(tag)) return new IpcFailure('VALIDATION', detail)
  if (tag === 'NOT_FOUND') return new IpcFailure('NOT_FOUND', detail)
  if (tag === 'CONFLICT') return new IpcFailure('CONFLICT', detail)
  if (UPSTREAM_ERROR_TAGS.has(tag)) return new IpcFailure('UPSTREAM', detail)
  if (NETWORK_ERROR_MESSAGE.test(raw)) return new IpcFailure('UPSTREAM', detail)
  return new IpcFailure('UNKNOWN', detail)
}

/**
 * 归类服务层异常。
 * 返回 null 表示「用户取消」，调用方不应再推 `ai:done`——渲染层点了停止后已自行收尾，
 * 再推一条 ok:false 会把状态翻回「解析失败」。
 */
export function toAiFailure(error: unknown): IpcFailure | null {
  if (isAborted(error)) return null
  if (error instanceof IpcFailure) return error
  const raw = error instanceof Error ? error.message : String(error)
  if (error instanceof TypeError) return new IpcFailure('UPSTREAM', raw)
  return classifyAiMessage(raw)
}

export function runIpcAiStream(
  sender: WebContents,
  requestId: string,
  runner: (push: (ev: AiStreamEvent) => void) => Promise<unknown>
): void {
  ;(async () => {
    let doneSent = false
    const push = (ev: AiStreamEvent): void => {
      if (ev.type === 'chunk') {
        if (sender.isDestroyed()) return
        const chunkPayload: AiStreamChunk = ev.channel
          ? { requestId, delta: ev.delta, channel: ev.channel }
          : { requestId, delta: ev.delta }
        sender.send(IPC_EVENTS.AI_CHUNK, chunkPayload)
        return
      }

      if (doneSent) return
      doneSent = true
      if (sender.isDestroyed()) return

      if (ev.ok) {
        const donePayload: AiStreamDone = { requestId, ok: true }
        sender.send(IPC_EVENTS.AI_DONE, donePayload)
      } else {
        if (isAborted(ev.error)) return
        const donePayload: AiStreamDone = {
          requestId,
          ok: false,
          error: classifyAiMessage(ev.error).message
        }
        sender.send(IPC_EVENTS.AI_DONE, donePayload)
      }
    }

    try {
      await runner(push)
      if (!doneSent) {
        doneSent = true
        if (!sender.isDestroyed()) {
          const donePayload: AiStreamDone = { requestId, ok: true }
          sender.send(IPC_EVENTS.AI_DONE, donePayload)
        }
      }
    } catch (err) {
      const failure = toAiFailure(err)
      if (!failure) return
      if (!doneSent && !sender.isDestroyed()) {
        doneSent = true
        const donePayload: AiStreamDone = {
          requestId,
          ok: false,
          error: failure.message
        }
        sender.send(IPC_EVENTS.AI_DONE, donePayload)
      }
    }
  })()
}
