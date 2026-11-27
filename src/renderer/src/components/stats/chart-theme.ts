import { resolveCssToken } from '../../lib/css-color'

/**
 * ECharts 在 Canvas 2D 中仅支持标准 rgb/rgba/#hex/hsl，无法解析 oklch(...) 或 var(--color-*)。
 * 通过 resolveCssToken 在指定主题作用域下实时求值并转为 rgb()/rgba()，
 * 既支持 Light / Dark / Studio 三套作用域隔离，又不在源码中写死任何裸色值。
 */
export interface ChartPalette {
  ink: string
  ink2: string
  ink3: string
  line: string
  lineStrong: string
  accent: string
  accentSoft: string
  accentMid: string
  ok: string
  warn: string
  bad: string
  surface: string
  canvas: string
  fontSans: string
  fontMono: string
}

export function chartPalette(scopeEl?: Element | null): ChartPalette {
  const host = scopeEl ?? (typeof document !== 'undefined' ? document.documentElement : null)
  const style = host && typeof getComputedStyle === 'function' ? getComputedStyle(host) : null

  const accent = resolveCssToken('--color-accent', scopeEl)
  const accentSoft = resolveCssToken('--color-accent-soft', scopeEl)
  const accentMid = resolveCssToken('--color-accent', scopeEl, 0.28)

  return {
    ink: resolveCssToken('--color-ink', scopeEl),
    ink2: resolveCssToken('--color-ink-2', scopeEl),
    ink3: resolveCssToken('--color-ink-3', scopeEl),
    line: resolveCssToken('--color-line', scopeEl),
    lineStrong: resolveCssToken('--color-line-strong', scopeEl),
    accent,
    accentSoft,
    accentMid,
    ok: resolveCssToken('--color-ok', scopeEl),
    warn: resolveCssToken('--color-warn', scopeEl),
    bad: resolveCssToken('--color-bad', scopeEl),
    surface: resolveCssToken('--color-surface', scopeEl),
    canvas: resolveCssToken('--color-canvas', scopeEl),
    fontSans: style?.getPropertyValue('--font-sans').trim() || 'sans-serif',
    fontMono: style?.getPropertyValue('--font-mono').trim() || 'monospace'
  }
}

/** 各图共用的坐标轴/文字基座：全部走语义 token。 */
export function axisBase(p: ChartPalette) {
  return {
    axisLabel: { color: p.ink3, fontSize: 11, fontFamily: p.fontMono },
    axisLine: { lineStyle: { color: p.lineStrong } },
    axisTick: { show: false },
    splitLine: { lineStyle: { color: p.line } }
  }
}

/** 统一编辑部风格 Tooltip 基座 */
export function tooltipBase(p: ChartPalette) {
  return {
    backgroundColor: p.surface,
    borderColor: p.lineStrong,
    borderWidth: 1,
    textStyle: { color: p.ink, fontSize: 12, fontFamily: p.fontSans }
  }
}
