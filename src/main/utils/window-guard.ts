/**
 * 主窗口关闭防丢守卫（用于 710 分全真模考等长链路作答场景）。
 * 渲染进程进入考场时启用守卫，退出/交卷时关闭；主进程 close 事件据此拦截并等待断点落盘。
 */

let mockGuardActive = false
let pendingFlushResolver: (() => void) | null = null

export function setMockExamGuard(active: boolean): void {
  mockGuardActive = active
  if (!active && pendingFlushResolver) {
    const resolve = pendingFlushResolver
    pendingFlushResolver = null
    resolve()
  }
}

export function isMockExamGuardActive(): boolean {
  return mockGuardActive
}

export function notifyMockFlushDone(): void {
  if (pendingFlushResolver) {
    const resolve = pendingFlushResolver
    pendingFlushResolver = null
    resolve()
  }
}

export function waitForMockFlushAck(timeoutMs = 1500): Promise<void> {
  if (pendingFlushResolver) {
    const prev = pendingFlushResolver
    pendingFlushResolver = null
    prev()
  }
  return new Promise((resolve) => {
    let settled = false
    const finish = (): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (pendingFlushResolver === finish) {
        pendingFlushResolver = null
      }
      resolve()
    }
    const timer = setTimeout(finish, timeoutMs)
    pendingFlushResolver = finish
  })
}
