/**
 * 生成进程内单调唯一的 AI 流式请求 ID，彻底消除 Date.now() 同毫秒碰撞
 *（尤其 React StrictMode 双挂载或快速重触发场景导致的 inFlightRequestIds 冲突）。
 */

let seq = 0

export function nextAiRequestId(prefix: string): string {
  seq += 1
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().slice(0, 8)}_${seq}`
  }
  return `${prefix}_${Date.now()}_${seq}`
}
