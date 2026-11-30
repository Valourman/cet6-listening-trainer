/**
 * IPC 错误包装。
 *
 * Electron 把主进程抛出的异常序列化到渲染进程时只保留 message，
 * 因此业务错误必须自己带前缀，渲染进程侧按前缀还原成结构化错误。
 * 约定见 docs/03-接口契约.md §3：
 *   [NOT_FOUND] 试卷 12 不存在
 *   [VALIDATION] paperId 必须为正整数
 *   [CONFLICT] 该作答已提交
 *   [UPSTREAM] 大模型服务返回 502
 *   [DB] database is locked
 */

export type IpcErrorCode =
  | 'NOT_FOUND'
  | 'VALIDATION'
  | 'CONFLICT'
  | 'DB'
  | 'UPSTREAM'
  | 'UNKNOWN'
  | 'NO_API_KEY'
  | 'NOT_CONFIGURED'
  | 'ABORTED'
  | 'LAN_UPLOAD'

const KNOWN_IPC_ERROR_CODES = new Set<string>([
  'NOT_FOUND',
  'VALIDATION',
  'CONFLICT',
  'DB',
  'UPSTREAM',
  'UNKNOWN',
  'NO_API_KEY',
  'NOT_CONFIGURED',
  'ABORTED',
  'LAN_UPLOAD'
])

export class IpcFailure extends Error {
  readonly code: IpcErrorCode

  constructor(code: IpcErrorCode, message: string) {
    super(`[${code}] ${message}`)
    this.name = 'IpcFailure'
    this.code = code
  }
}

/** 抛出带前缀的业务错误（返回 never，便于在主流程里直接中断） */
export function ipcFail(code: IpcErrorCode, message: string): never {
  throw new IpcFailure(code, message)
}

function toFailure(error: unknown, fallback: IpcErrorCode): IpcFailure {
  if (error instanceof IpcFailure) return error
  if (error instanceof Error && error.name === 'AbortError') {
    return new IpcFailure('ABORTED', error.message || '请求已由用户取消')
  }
  const message = error instanceof Error ? error.message : String(error)
  // 若底层服务已显式抛出合法的 `[CODE] message` 业务错误（含 [LAN_UPLOAD]/[ABORTED]），保留原错误码，不再二次包裹为 fallback（如 [DB]）
  const prefixed = /^\[([A-Z][A-Z0-9_]*)\]\s+([\s\S]*)$/.exec(message)
  if (prefixed && KNOWN_IPC_ERROR_CODES.has(prefixed[1]!)) {
    return new IpcFailure(prefixed[1] as IpcErrorCode, prefixed[2]!)
  }
  return new IpcFailure(fallback, message)
}

/** 包装 handler 主体：未分类异常统一按 fallback 归类（默认 DB） */
export function guard<T>(fn: () => T, fallback: IpcErrorCode = 'DB'): T {
  try {
    return fn()
  } catch (error) {
    throw toFailure(error, fallback)
  }
}

/**
 * `guard` 的异步版本。
 *
 * 注意：`guard` 只包住同步调用，`async () => {...}` 里的 Promise 拒绝会从它手里
 * 溜走，渲染层最终只看到 UNKNOWN。异步 handler 必须用这个。
 */
export async function guardAsync<T>(
  fn: () => Promise<T>,
  fallback: IpcErrorCode = 'DB'
): Promise<T> {
  try {
    return await fn()
  } catch (error) {
    throw toFailure(error, fallback)
  }
}
