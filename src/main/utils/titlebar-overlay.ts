import type { BrowserWindow } from 'electron'
import type { TitleBarOverlaySyncInput } from '../../shared/types/domain'
import { clampInt } from './numbers'

export const DEFAULT_TITLE_BAR_OVERLAY_HEIGHT = 47
export const MIN_TITLE_BAR_OVERLAY_HEIGHT = 32
export const MAX_TITLE_BAR_OVERLAY_HEIGHT = 64

/** 严格 6 位不透明十六进制色（拒绝 #rrggbbaa 透明色，防止 Windows WCO 悬停/按压反馈失效） */
export const OPAQUE_HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/

interface AppliedOverlayState {
  color: string
  symbolColor: string
  height: number
  backgroundColor?: string
}

const rendererControlledWindows = new WeakSet<BrowserWindow>()
const lastAppliedOverlay = new WeakMap<BrowserWindow, AppliedOverlayState>()

export function getDefaultWindowBackgroundColor(isDark: boolean): string {
  return isDark ? '#110e0a' : '#f9f6f1'
}

export function getDefaultTitleBarOverlay(isDark: boolean): Electron.TitleBarOverlay {
  return {
    color: isDark ? '#191612' : '#fefcf9',
    symbolColor: isDark ? '#c3bdb5' : '#413d37',
    height: DEFAULT_TITLE_BAR_OVERLAY_HEIGHT
  }
}

export function hasRendererTitleBarSync(win: BrowserWindow): boolean {
  return rendererControlledWindows.has(win)
}

export function clearRendererTitleBarSync(win: BrowserWindow): void {
  rendererControlledWindows.delete(win)
  lastAppliedOverlay.delete(win)
}

/**
 * 将渲染层同步的不透明主题色与顶栏高度应用到原生窗口控制覆盖层（Windows WCO）及窗口底色。
 * 首次同步后即标记窗口由渲染层接管，避免 OS nativeTheme 事件覆盖应用内自定义主题。
 */
export function applyTitleBarOverlay(win: BrowserWindow, input: TitleBarOverlaySyncInput): void {
  if (win.isDestroyed()) return

  rendererControlledWindows.add(win)

  const prev = lastAppliedOverlay.get(win)
  const color = input.color.trim().toLowerCase()
  const symbolColor = input.symbolColor.trim().toLowerCase()
  const backgroundColor = input.backgroundColor?.trim().toLowerCase()
  const fallbackHeight = prev?.height ?? DEFAULT_TITLE_BAR_OVERLAY_HEIGHT
  const height =
    input.height !== undefined
      ? clampInt(
          input.height,
          MIN_TITLE_BAR_OVERLAY_HEIGHT,
          MAX_TITLE_BAR_OVERLAY_HEIGHT,
          fallbackHeight
        )
      : fallbackHeight

  if (
    process.platform === 'win32' &&
    (!prev || prev.color !== color || prev.symbolColor !== symbolColor || prev.height !== height)
  ) {
    win.setTitleBarOverlay({ color, symbolColor, height })
  }

  if (backgroundColor && prev?.backgroundColor !== backgroundColor) {
    win.setBackgroundColor(backgroundColor)
  }

  lastAppliedOverlay.set(win, {
    color,
    symbolColor,
    height,
    backgroundColor: backgroundColor ?? prev?.backgroundColor
  })
}
