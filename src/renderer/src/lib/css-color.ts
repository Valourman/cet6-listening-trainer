import { useEffect, useState, type RefObject } from 'react'

let canvasCtx: CanvasRenderingContext2D | null | undefined

function get1x1Context(): CanvasRenderingContext2D | null {
  if (canvasCtx !== undefined) return canvasCtx
  if (typeof document === 'undefined') {
    canvasCtx = null
    return null
  }
  const canvas = document.createElement('canvas')
  canvas.width = 1
  canvas.height = 1
  canvasCtx = canvas.getContext('2d', { willReadFrequently: true })
  return canvasCtx
}

/**
 * 在指定作用域元素下求值 CSS 颜色表达式（如 `var(--color-accent)`、`oklch(...)`、`light-dark(...)`），
 * 并通过 1×1 离屏 Canvas 读回标准 `rgb(...)` / `rgba(...)` 字符串，供 ECharts / WaveSurfer 等不支持 OKLCH 或 var() 的 Canvas 库消费。
 */
export function resolveCssColor(
  cssExpr: string,
  scopeEl?: Element | null,
  alphaOverride?: number
): string {
  if (typeof document === 'undefined') return cssExpr

  const host = scopeEl ?? document.documentElement
  const probe = document.createElement('span')
  probe.style.display = 'none'
  probe.style.color = cssExpr
  host.appendChild(probe)
  const computed = getComputedStyle(probe).color
  probe.remove()

  if (!computed) return cssExpr

  const ctx = get1x1Context()
  if (!ctx) return computed

  ctx.clearRect(0, 0, 1, 1)
  ctx.fillStyle = computed
  ctx.fillRect(0, 0, 1, 1)
  const data = ctx.getImageData(0, 0, 1, 1).data
  const r = data[0]
  const g = data[1]
  const b = data[2]
  const a = alphaOverride !== undefined ? alphaOverride : Number((data[3] / 255).toFixed(3))

  if (a >= 0.999) {
    return `rgb(${r}, ${g}, ${b})`
  }
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, a))})`
}

/** 读取自定义 CSS token（如 `--color-accent`）并在当前作用域下转为 rgb/rgba 字符串。 */
export function resolveCssToken(
  tokenName: string,
  scopeEl?: Element | null,
  alphaOverride?: number
): string {
  const normalized = tokenName.startsWith('--') ? tokenName : `--${tokenName}`
  return resolveCssColor(`var(${normalized})`, scopeEl, alphaOverride)
}

function toHexByte(channel: number): string {
  return Math.max(0, Math.min(255, Math.round(channel)))
    .toString(16)
    .padStart(2, '0')
}

/**
 * 在指定作用域下将任意 CSS 颜色表达式（含 `oklch(...)` / `var(...)`）转为严格 6 位不透明 `#rrggbb`。
 * 适用于 Electron `setTitleBarOverlay` / `setBackgroundColor` 等仅接受不透明 HEX 的原生接口。
 */
export function resolveCssColorHex(cssExpr: string, scopeEl?: Element | null): string | null {
  const resolved = resolveCssColor(cssExpr, scopeEl, 1).trim()
  if (/^#[0-9a-fA-F]{6}$/.test(resolved)) {
    return resolved.toLowerCase()
  }
  const rgbMatch = /^rgba?\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)/.exec(
    resolved
  )
  if (!rgbMatch) return null
  return `#${toHexByte(Number(rgbMatch[1]))}${toHexByte(Number(rgbMatch[2]))}${toHexByte(Number(rgbMatch[3]))}`
}

/** 读取自定义 CSS token 并转为严格 6 位不透明 `#rrggbb`。 */
export function resolveCssTokenHex(tokenName: string, scopeEl?: Element | null): string | null {
  const normalized = tokenName.startsWith('--') ? tokenName : `--${tokenName}`
  return resolveCssColorHex(`var(${normalized})`, scopeEl)
}

/**
 * 监听当前元素所属的主题作用域变化（同时观察 `document.documentElement` 与所有祖先 `[data-theme]` / `[data-surface]`）。
 * `data-theme-rev` 用于同明暗基调下切换预设或实时微调自定义调色板时通知 Canvas 库重采样。
 * 同一帧内的多次属性写入会通过 requestAnimationFrame 去抖合并。
 */
export function observeThemeScope(targetEl: Element | null, onChange: () => void): () => void {
  if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') {
    return () => {}
  }

  const targets = new Set<Element>([document.documentElement])
  let cur: Element | null = targetEl
  while (cur) {
    if (cur.hasAttribute('data-theme') || cur.hasAttribute('data-surface')) {
      targets.add(cur)
    }
    cur = cur.parentElement
  }

  let rafId = 0
  const schedule = (): void => {
    if (rafId) cancelAnimationFrame(rafId)
    rafId = requestAnimationFrame(() => {
      rafId = 0
      onChange()
    })
  }

  const observer = new MutationObserver(schedule)
  for (const el of targets) {
    observer.observe(el, {
      attributes: true,
      attributeFilter: ['data-theme', 'data-surface', 'data-theme-rev']
    })
  }

  return () => {
    if (rafId) cancelAnimationFrame(rafId)
    observer.disconnect()
  }
}

/** 订阅指定容器（缺省为根节点）的主题作用域版本号，主题或暗场切换时自动递增。 */
export function useThemeScopeVersion(targetRef?: RefObject<Element | null>): number {
  const [version, setVersion] = useState(0)

  useEffect(() => {
    return observeThemeScope(targetRef?.current ?? null, () => {
      setVersion((v) => v + 1)
    })
  }, [targetRef])

  return version
}
