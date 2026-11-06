/**
 * 渲染进程统一 IPC 调用封装。
 *
 * 主进程把业务错误编码成 `[CODE] message`，但 Electron 会在前面再包一层
 * `Error invoking remote method 'paper:detail': Error: [NOT_FOUND] 试卷 9 不存在`，
 * 所以这里用正则搜出**第一个**带方括号的片段，而不是从字符串开头匹配。
 */

export class IpcError extends Error {
  readonly code: string

  constructor(code: string, message: string) {
    super(message)
    this.name = 'IpcError'
    this.code = code
  }
}

export function toIpcError(error: unknown): IpcError {
  if (error instanceof IpcError) return error

  const raw = error instanceof Error ? error.message : String(error)
  const matched = raw.match(/\[(\w+)\]\s*([\s\S]*)$/)
  if (matched) return new IpcError(matched[1]!, matched[2]!.trim())

  return new IpcError('UNKNOWN', raw)
}

export async function call<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn()
  } catch (error) {
    throw toIpcError(error)
  }
}
