import { resolveCssTokenHex } from './css-color'

const HEADER_SELECTOR = '[data-app-header="true"]'
const MIN_OVERLAY_HEIGHT = 32
const MAX_OVERLAY_HEIGHT = 64

let lastSyncedKey = ''
let scheduledRafId = 0

function findActiveHeader(): HTMLElement | null {
  if (typeof document === 'undefined') return null
  const nodes = document.querySelectorAll<HTMLElement>(HEADER_SELECTOR)
  for (const el of nodes) {
    if (el.isConnected && el.getBoundingClientRect().height > 0) {
      return el
    }
  }
  return nodes[0] ?? null
}

function clampOverlayHeight(rawHeight: number): number {
  return Math.max(MIN_OVERLAY_HEIGHT, Math.min(MAX_OVERLAY_HEIGHT, Math.round(rawHeight)))
}

/**
 * 读取当前活跃顶栏作用域下的不透明主题色与实际像素高度，同步至 Electron 主进程 `titleBarOverlay`。
 * 仅在参数相对上次发送发生变化时触发 IPC，且在无 `window.api.window` 的环境（如测试）下安全跳过。
 */
export function syncTitleBarOverlayNow(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return
  const setOverlay = window.api?.window?.setTitleBarOverlay
  if (typeof setOverlay !== 'function') return

  const headerEl = findActiveHeader()
  const scopeEl = headerEl ?? document.documentElement

  const color = resolveCssTokenHex('--color-surface', scopeEl)
  const symbolColor =
    resolveCssTokenHex('--color-ink-2', scopeEl) ?? resolveCssTokenHex('--color-ink', scopeEl)
  if (!color || !symbolColor) return

  const backgroundColor = resolveCssTokenHex('--color-canvas', scopeEl) ?? undefined

  let height: number | undefined
  if (headerEl) {
    const rectHeight = headerEl.getBoundingClientRect().height
    if (rectHeight > 0) {
      // 扣除顶栏 1px 底部分隔线，避免 Windows 原生控制区向下压过 border-b
      height = clampOverlayHeight(rectHeight - 1)
    }
  }

  const key = `${color}|${symbolColor}|${backgroundColor ?? ''}|${height ?? ''}`
  if (key === lastSyncedKey) return
  lastSyncedKey = key

  void Promise.resolve(
    setOverlay({
      color,
      symbolColor,
      ...(backgroundColor ? { backgroundColor } : {}),
      ...(height !== undefined ? { height } : {})
    })
  ).catch(() => {
    // 忽略主进程短暂不可用或窗口销毁期间的竞争异常
  })
}

/** 合并同帧多次主题/布局变化后同步一次顶栏覆盖层参数 */
export function scheduleTitleBarOverlaySync(): void {
  if (typeof window === 'undefined') return
  if (scheduledRafId) return
  scheduledRafId = window.requestAnimationFrame(() => {
    scheduledRafId = 0
    syncTitleBarOverlayNow()
  })
}

/**
 * 启动全应用顶栏覆盖层实时同步：
 * - 监听根节点主题属性（`data-theme` / `data-theme-id` / `data-theme-rev`）与 `style`（`--ui-font-scale`）；
 * - 监听页面切换时 `[data-app-header="true"]` 挂卸及 `[data-surface]`（如精听 Studio 暗场）变化；
 * - 通过 `ResizeObserver` 追踪当前活跃顶栏高度变化（如字体缩放、多行模考状态栏）。
 */
export function initTitleBarOverlaySync(): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => {}
  }

  lastSyncedKey = ''
  let observedHeader: HTMLElement | null = null

  const resizeObserver =
    typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => {
          scheduleTitleBarOverlaySync()
        })
      : null

  const bindActiveHeader = (): boolean => {
    const nextHeader = findActiveHeader()
    if (nextHeader === observedHeader) return false
    if (observedHeader && resizeObserver) {
      resizeObserver.unobserve(observedHeader)
    }
    observedHeader = nextHeader
    if (observedHeader && resizeObserver) {
      resizeObserver.observe(observedHeader)
    }
    return true
  }

  const rootObserver =
    typeof MutationObserver !== 'undefined'
      ? new MutationObserver(() => {
          scheduleTitleBarOverlaySync()
        })
      : null

  rootObserver?.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme', 'data-theme-id', 'data-theme-rev', 'data-surface', 'style']
  })

  const bodyObserver =
    typeof MutationObserver !== 'undefined'
      ? new MutationObserver((mutations) => {
          let needsSync = bindActiveHeader()
          if (!needsSync) {
            for (const m of mutations) {
              if (m.type === 'attributes') {
                needsSync = true
                break
              }
            }
          }
          if (needsSync) {
            scheduleTitleBarOverlaySync()
          }
        })
      : null

  const mountContainer = document.getElementById('root') ?? document.body
  if (mountContainer && bodyObserver) {
    bodyObserver.observe(mountContainer, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['data-surface', 'data-app-header']
    })
  }

  bindActiveHeader()
  // 同步执行首帧（同步当前主题色），并在下一帧 React 挂载出顶栏后补齐精确高度
  syncTitleBarOverlayNow()
  scheduleTitleBarOverlaySync()

  return () => {
    if (scheduledRafId) {
      window.cancelAnimationFrame(scheduledRafId)
      scheduledRafId = 0
    }
    resizeObserver?.disconnect()
    rootObserver?.disconnect()
    bodyObserver?.disconnect()
  }
}
