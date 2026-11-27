export type ThemeMode = 'light' | 'dark' | 'system'
export type ThemeBase = 'light' | 'dark'
export type ThemeTint = 'paper' | 'neutral' | 'sage' | 'cool' | 'warm'
export type ThemeContrast = 'soft' | 'standard' | 'high'

export interface ThemeRecipe {
  base: ThemeBase
  /** 强调色色相（0 ~ 360°） */
  accentHue: number
  /** 强调色色度（可选，缺省时按 base 与 contrast 自动选择安全值，范围 0.02 ~ 0.19） */
  accentChroma?: number
  /** 画布与表面色调倾向 */
  tint: ThemeTint
  /** 阅读对比度档位 */
  contrast: ThemeContrast
}

export const THEME_TOKEN_KEYS = [
  '--color-canvas',
  '--color-surface',
  '--color-surface-sunken',
  '--color-line',
  '--color-line-strong',
  '--color-ink',
  '--color-ink-2',
  '--color-ink-3',
  '--color-ink-4',
  '--color-accent',
  '--color-accent-hover',
  '--color-accent-soft',
  '--color-accent-ink',
  '--color-focus',
  '--color-ok',
  '--color-ok-soft',
  '--color-ok-ink',
  '--color-warn',
  '--color-warn-soft',
  '--color-warn-ink',
  '--color-bad',
  '--color-bad-soft',
  '--color-bad-ink',
  '--color-wave-unplayed',
  '--color-wave-played',
  '--color-wave-active',
  '--color-backdrop',
  '--shadow-sm',
  '--shadow-md',
  '--shadow-lg',
  '--shadow-card',
  '--shadow-float'
] as const

export type ThemeTokenKey = (typeof THEME_TOKEN_KEYS)[number]
export type ThemeTokens = Record<ThemeTokenKey, string>

export interface ReadabilityReport {
  inkOnSurfaceRatio: number
  accentInkRatio: number
  wcagLevel: 'AA' | 'AAA'
}

export interface OklchColor {
  l: number
  c: number
  h: number
  alpha?: number
}

function clamp(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min
  return Math.min(max, Math.max(min, val))
}

export function normalizeHue(hue: number): number {
  if (!Number.isFinite(hue)) return 0
  const mod = hue % 360
  return mod < 0 ? mod + 360 : mod
}

export function formatOklch(l: number, c: number, h: number, alpha?: number): string {
  const cl = clamp(l, 0, 1).toFixed(3)
  const cc = clamp(c, 0, 0.4).toFixed(3)
  const ch = Math.round(normalizeHue(h) * 10) / 10
  if (alpha !== undefined) {
    const ca = clamp(alpha, 0, 1).toFixed(2)
    return `oklch(${cl} ${cc} ${ch} / ${ca})`
  }
  return `oklch(${cl} ${cc} ${ch})`
}

export function parseOklchString(str: string): OklchColor | null {
  const m =
    /^oklch\(\s*([+-]?\d*\.?\d+)\s+([+-]?\d*\.?\d+)\s+([+-]?\d*\.?\d+)(?:\s*\/\s*([+-]?\d*\.?\d+))?\s*\)$/i.exec(
      str.trim()
    )
  if (!m) return null
  const l = Number(m[1])
  const c = Number(m[2])
  const h = Number(m[3])
  const alpha = m[4] !== undefined ? Number(m[4]) : undefined
  if (!Number.isFinite(l) || !Number.isFinite(c) || !Number.isFinite(h)) return null
  if (alpha !== undefined && !Number.isFinite(alpha)) return null
  return { l, c, h, alpha }
}

function rawOklchToLinearSrgb(l: number, c: number, hDeg: number): [number, number, number] {
  const hRad = (hDeg * Math.PI) / 180
  const a = c * Math.cos(hRad)
  const b = c * Math.sin(hRad)

  const l_ = l + 0.3963377774 * a + 0.2158037573 * b
  const m_ = l - 0.1055613458 * a - 0.0638541728 * b
  const s_ = l - 0.0894841775 * a - 1.291485548 * b

  const l3 = l_ * l_ * l_
  const m3 = m_ * m_ * m_
  const s3 = s_ * s_ * s_

  const r = +4.0767416621 * l3 - 3.3077115913 * m3 + 0.2309699292 * s3
  const g = -1.2684380046 * l3 + 2.6097574011 * m3 - 0.3413193965 * s3
  const bl = -0.0041960863 * l3 - 0.7034186147 * m3 + 1.707614701 * s3
  return [r, g, bl]
}

function isInSrgbGamut([r, g, b]: [number, number, number]): boolean {
  const eps = 1e-5
  return r >= -eps && r <= 1 + eps && g >= -eps && g <= 1 + eps && b >= -eps && b <= 1 + eps
}

/**
 * 将 OKLCH 映射至 sRGB 色域内并转线性 sRGB（色度二分压缩），保证对比度评估与渲染一致。
 */
export function oklchToLinearSrgb(l: number, c: number, h: number): [number, number, number] {
  const cl = clamp(l, 0, 1)
  const cc = Math.max(0, c)
  const ch = normalizeHue(h)

  const direct = rawOklchToLinearSrgb(cl, cc, ch)
  if (isInSrgbGamut(direct) || cc === 0) {
    return [clamp(direct[0], 0, 1), clamp(direct[1], 0, 1), clamp(direct[2], 0, 1)]
  }

  let lo = 0
  let hi = cc
  for (let i = 0; i < 16; i++) {
    const mid = (lo + hi) / 2
    if (isInSrgbGamut(rawOklchToLinearSrgb(cl, mid, ch))) {
      lo = mid
    } else {
      hi = mid
    }
  }
  const mapped = rawOklchToLinearSrgb(cl, lo, ch)
  return [clamp(mapped[0], 0, 1), clamp(mapped[1], 0, 1), clamp(mapped[2], 0, 1)]
}

export function relativeLuminance(l: number, c: number, h: number): number {
  const [r, g, b] = oklchToLinearSrgb(l, c, h)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function contrastRatioFromLuminance(lumA: number, lumB: number): number {
  const lighter = Math.max(lumA, lumB)
  const darker = Math.min(lumA, lumB)
  return (lighter + 0.05) / (darker + 0.05)
}

export function computeOklchContrastRatio(fgOklch: string, bgOklch: string): number {
  const fg = parseOklchString(fgOklch)
  const bg = parseOklchString(bgOklch)
  if (!fg || !bg) return 0
  const fgLum = relativeLuminance(fg.l, fg.c, fg.h)
  const bgLum = relativeLuminance(bg.l, bg.c, bg.h)
  return contrastRatioFromLuminance(fgLum, bgLum)
}

export function normalizeRecipe(raw: ThemeRecipe): Required<ThemeRecipe> {
  const base: ThemeBase = raw.base === 'dark' ? 'dark' : 'light'
  const tint: ThemeTint =
    raw.tint === 'neutral' ||
    raw.tint === 'sage' ||
    raw.tint === 'cool' ||
    raw.tint === 'warm' ||
    raw.tint === 'paper'
      ? raw.tint
      : 'paper'
  const contrast: ThemeContrast =
    raw.contrast === 'soft' || raw.contrast === 'high' || raw.contrast === 'standard'
      ? raw.contrast
      : 'standard'
  const defaultChroma = base === 'light' ? (contrast === 'high' ? 0.125 : 0.105) : 0.130
  const accentChroma =
    raw.accentChroma !== undefined && Number.isFinite(raw.accentChroma)
      ? clamp(raw.accentChroma, 0.02, 0.19)
      : defaultChroma

  return {
    base,
    accentHue: Math.round(normalizeHue(raw.accentHue) * 10) / 10,
    accentChroma,
    tint,
    contrast
  }
}

interface TintProfile {
  hue: number
  chromaCanvas: number
  chromaSurface: number
  chromaInk: number
  inkHue: number
}

function getTintProfile(base: ThemeBase, tint: ThemeTint): TintProfile {
  if (base === 'light') {
    switch (tint) {
      case 'neutral':
        return { hue: 250, chromaCanvas: 0.002, chromaSurface: 0.001, chromaInk: 0.006, inkHue: 250 }
      case 'sage':
        return { hue: 142, chromaCanvas: 0.022, chromaSurface: 0.014, chromaInk: 0.016, inkHue: 145 }
      case 'cool':
        return { hue: 245, chromaCanvas: 0.014, chromaSurface: 0.008, chromaInk: 0.015, inkHue: 245 }
      case 'warm':
        return { hue: 72, chromaCanvas: 0.024, chromaSurface: 0.014, chromaInk: 0.018, inkHue: 55 }
      case 'paper':
      default:
        return { hue: 85, chromaCanvas: 0.008, chromaSurface: 0.004, chromaInk: 0.014, inkHue: 70 }
    }
  }

  switch (tint) {
    case 'neutral':
      return { hue: 250, chromaCanvas: 0.002, chromaSurface: 0.002, chromaInk: 0.004, inkHue: 250 }
    case 'sage':
      return { hue: 162, chromaCanvas: 0.014, chromaSurface: 0.015, chromaInk: 0.010, inkHue: 155 }
    case 'cool':
      return { hue: 250, chromaCanvas: 0.018, chromaSurface: 0.020, chromaInk: 0.010, inkHue: 235 }
    case 'warm':
      return { hue: 55, chromaCanvas: 0.016, chromaSurface: 0.017, chromaInk: 0.012, inkHue: 70 }
    case 'paper':
    default:
      return { hue: 75, chromaCanvas: 0.009, chromaSurface: 0.010, chromaInk: 0.008, inkHue: 82 }
  }
}

interface ContrastLevels {
  canvasL: number
  surfaceL: number
  sunkenL: number
  lineL: number
  lineStrongL: number
  inkL: number
  ink2L: number
  ink3L: number
  ink4L: number
  waveUnplayedL: number
}

function getContrastLevels(base: ThemeBase, contrast: ThemeContrast): ContrastLevels {
  if (base === 'light') {
    if (contrast === 'soft') {
      return {
        canvasL: 0.955,
        surfaceL: 0.976,
        sunkenL: 0.922,
        lineL: 0.868,
        lineStrongL: 0.635,
        inkL: 0.255,
        ink2L: 0.390,
        ink3L: 0.505,
        ink4L: 0.595,
        waveUnplayedL: 0.565
      }
    }
    if (contrast === 'high') {
      return {
        canvasL: 0.990,
        surfaceL: 1.0,
        sunkenL: 0.952,
        lineL: 0.840,
        lineStrongL: 0.495,
        inkL: 0.145,
        ink2L: 0.295,
        ink3L: 0.435,
        ink4L: 0.550,
        waveUnplayedL: 0.520
      }
    }
    return {
      canvasL: 0.975,
      surfaceL: 0.992,
      sunkenL: 0.945,
      lineL: 0.885,
      lineStrongL: 0.615,
      inkL: 0.205,
      ink2L: 0.365,
      ink3L: 0.495,
      ink4L: 0.585,
      waveUnplayedL: 0.555
    }
  }

  if (contrast === 'soft') {
    return {
      canvasL: 0.185,
      surfaceL: 0.228,
      sunkenL: 0.158,
      lineL: 0.318,
      lineStrongL: 0.505,
      inkL: 0.895,
      ink2L: 0.785,
      ink3L: 0.675,
      ink4L: 0.560,
      waveUnplayedL: 0.540
    }
  }
  if (contrast === 'high') {
    return {
      canvasL: 0.125,
      surfaceL: 0.175,
      sunkenL: 0.100,
      lineL: 0.340,
      lineStrongL: 0.580,
      inkL: 0.968,
      ink2L: 0.855,
      ink3L: 0.735,
      ink4L: 0.600,
      waveUnplayedL: 0.560
    }
  }
  return {
    canvasL: 0.165,
    surfaceL: 0.210,
    sunkenL: 0.140,
    lineL: 0.310,
    lineStrongL: 0.515,
    inkL: 0.935,
    ink2L: 0.805,
    ink3L: 0.680,
    ink4L: 0.560,
    waveUnplayedL: 0.525
  }
}

function tuneLuminanceAgainstBackgrounds(
  base: ThemeBase,
  initialL: number,
  chroma: number,
  hue: number,
  bgLums: number[],
  minRatio: number
): number {
  let l = initialL
  const step = base === 'light' ? -0.012 : 0.012
  const minL = base === 'light' ? 0.05 : 0.45
  const maxL = base === 'light' ? 0.58 : 0.992

  for (let i = 0; i < 45; i++) {
    const lum = relativeLuminance(l, chroma, hue)
    const ok = bgLums.every((bgLum) => contrastRatioFromLuminance(lum, bgLum) >= minRatio)
    if (ok) return l
    const next = clamp(l + step, minL, maxL)
    if (next === l) break
    l = next
  }
  return l
}

export function deriveThemeTokens(rawRecipe: ThemeRecipe): ThemeTokens {
  const recipe = normalizeRecipe(rawRecipe)
  const { base, accentHue, accentChroma, tint, contrast } = recipe
  const tintProfile = getTintProfile(base, tint)
  const levels = getContrastLevels(base, contrast)

  const canvasL = levels.canvasL
  const surfaceL = levels.surfaceL
  const canvasLum = relativeLuminance(canvasL, tintProfile.chromaCanvas, tintProfile.hue)
  const surfaceLum = relativeLuminance(surfaceL, tintProfile.chromaSurface, tintProfile.hue)
  const bgLums = [canvasLum, surfaceLum]

  const minInkRatio = contrast === 'high' ? 10.0 : 7.0
  const inkL = tuneLuminanceAgainstBackgrounds(
    base,
    levels.inkL,
    tintProfile.chromaInk,
    tintProfile.inkHue,
    bgLums,
    minInkRatio
  )
  const ink3L = tuneLuminanceAgainstBackgrounds(
    base,
    levels.ink3L,
    tintProfile.chromaInk * 0.8,
    tintProfile.inkHue,
    bgLums,
    4.55
  )
  const ink2L =
    base === 'light'
      ? Math.min(levels.ink2L, ink3L - 0.06)
      : Math.max(levels.ink2L, ink3L + 0.06)

  // 强调色与反白字对比度安全护栏
  let accentL =
    base === 'light'
      ? contrast === 'high'
        ? 0.400
        : 0.430
      : contrast === 'high'
        ? 0.755
        : 0.715

  // 1. 保证 accent 在 surface 与 canvas 上至少 4.6:1
  accentL = tuneLuminanceAgainstBackgrounds(base, accentL, accentChroma, accentHue, bgLums, 4.6)

  // 2. 选择并保证 accent-ink 在 accent 上至少 4.6:1
  const lightInkCandidate: OklchColor = { l: 0.990, c: 0.004, h: tintProfile.hue }
  const darkInkCandidate: OklchColor = { l: 0.150, c: 0.015, h: accentHue }
  const lightInkLum = relativeLuminance(lightInkCandidate.l, lightInkCandidate.c, lightInkCandidate.h)
  const darkInkLum = relativeLuminance(darkInkCandidate.l, darkInkCandidate.c, darkInkCandidate.h)

  let chosenAccentInk: OklchColor
  if (base === 'light') {
    let accLum = relativeLuminance(accentL, accentChroma, accentHue)
    // 若高亮色相下浅色反白字未达 4.6:1，优先尝试压暗 accent 至最低 0.28
    while (contrastRatioFromLuminance(lightInkLum, accLum) < 4.6 && accentL > 0.28) {
      accentL = Math.max(0.28, accentL - 0.012)
      accLum = relativeLuminance(accentL, accentChroma, accentHue)
    }
    const rLight = contrastRatioFromLuminance(lightInkLum, accLum)
    const rDark = contrastRatioFromLuminance(darkInkLum, accLum)
    chosenAccentInk = rLight >= 4.5 || rLight >= rDark ? lightInkCandidate : darkInkCandidate
  } else {
    let accLum = relativeLuminance(accentL, accentChroma, accentHue)
    while (contrastRatioFromLuminance(darkInkLum, accLum) < 4.6 && accentL < 0.86) {
      accentL = Math.min(0.86, accentL + 0.012)
      accLum = relativeLuminance(accentL, accentChroma, accentHue)
    }
    const rLight = contrastRatioFromLuminance(lightInkLum, accLum)
    const rDark = contrastRatioFromLuminance(darkInkLum, accLum)
    chosenAccentInk = rDark >= 4.5 || rDark >= rLight ? darkInkCandidate : lightInkCandidate
  }

  const accentHoverL = base === 'light' ? Math.max(0.22, accentL - 0.055) : Math.min(0.88, accentL + 0.05)
  const accentSoftL = base === 'light' ? 0.945 : 0.265
  const accentSoftC = base === 'light' ? Math.min(0.028, accentChroma * 0.24) : Math.min(0.052, accentChroma * 0.36)
  const focusL = base === 'light' ? Math.min(0.49, accentL + 0.03) : Math.min(0.82, accentL + 0.03)

  // 状态语义色（确保同样受 base / contrast 调谐并满足可读性）
  const okL = tuneLuminanceAgainstBackgrounds(
    base,
    base === 'light' ? 0.455 : 0.745,
    base === 'light' ? 0.105 : 0.135,
    155,
    bgLums,
    4.5
  )
  const warnL = tuneLuminanceAgainstBackgrounds(
    base,
    base === 'light' ? 0.485 : 0.785,
    base === 'light' ? 0.105 : 0.135,
    base === 'light' ? 65 : 75,
    bgLums,
    4.5
  )
  const badL = tuneLuminanceAgainstBackgrounds(
    base,
    base === 'light' ? 0.485 : 0.710,
    base === 'light' ? 0.165 : 0.165,
    22,
    bgLums,
    4.5
  )

  const shadowHue = tintProfile.inkHue
  const shadowSm =
    base === 'light'
      ? `0 1px 2px oklch(0.18 0.014 ${shadowHue} / 0.05)`
      : `0 1px 2px oklch(0.04 0.006 ${shadowHue} / 0.36)`
  const shadowMd =
    base === 'light'
      ? `0 4px 12px -2px oklch(0.18 0.014 ${shadowHue} / 0.08), 0 1px 3px oklch(0.18 0.014 ${shadowHue} / 0.04)`
      : `0 6px 16px -4px oklch(0.04 0.006 ${shadowHue} / 0.48), 0 0 0 1px oklch(0.36 0.012 ${shadowHue} / 0.35)`
  const shadowLg =
    base === 'light'
      ? `0 18px 36px -10px oklch(0.18 0.014 ${shadowHue} / 0.14), 0 4px 12px -2px oklch(0.18 0.014 ${shadowHue} / 0.06)`
      : `0 20px 44px -10px oklch(0.04 0.006 ${shadowHue} / 0.65), 0 0 0 1px oklch(0.38 0.012 ${shadowHue} / 0.45)`
  const shadowCard =
    base === 'light'
      ? `0 1px 3px oklch(0.18 0.014 ${shadowHue} / 0.05), 0 1px 2px oklch(0.18 0.014 ${shadowHue} / 0.03)`
      : `0 2px 8px -2px oklch(0.04 0.006 ${shadowHue} / 0.42), 0 1px 0 oklch(0.95 0.008 ${shadowHue} / 0.04) inset`

  return {
    '--color-canvas': formatOklch(canvasL, tintProfile.chromaCanvas, tintProfile.hue),
    '--color-surface': formatOklch(surfaceL, tintProfile.chromaSurface, tintProfile.hue),
    '--color-surface-sunken': formatOklch(
      levels.sunkenL,
      tintProfile.chromaCanvas * 1.15,
      tintProfile.hue
    ),
    '--color-line': formatOklch(levels.lineL, tintProfile.chromaCanvas * 1.25, tintProfile.hue),
    '--color-line-strong': formatOklch(
      levels.lineStrongL,
      tintProfile.chromaInk,
      tintProfile.hue
    ),
    '--color-ink': formatOklch(inkL, tintProfile.chromaInk, tintProfile.inkHue),
    '--color-ink-2': formatOklch(ink2L, tintProfile.chromaInk, tintProfile.inkHue),
    '--color-ink-3': formatOklch(ink3L, tintProfile.chromaInk * 0.8, tintProfile.inkHue),
    '--color-ink-4': formatOklch(levels.ink4L, tintProfile.chromaInk * 0.65, tintProfile.inkHue),
    '--color-accent': formatOklch(accentL, accentChroma, accentHue),
    '--color-accent-hover': formatOklch(accentHoverL, accentChroma * 0.9, accentHue),
    '--color-accent-soft': formatOklch(accentSoftL, accentSoftC, accentHue),
    '--color-accent-ink': formatOklch(chosenAccentInk.l, chosenAccentInk.c, chosenAccentInk.h),
    '--color-focus': formatOklch(focusL, Math.min(0.19, accentChroma * 1.05), accentHue),
    '--color-ok': formatOklch(okL, base === 'light' ? 0.105 : 0.135, 155),
    '--color-ok-soft': formatOklch(base === 'light' ? 0.950 : 0.255, base === 'light' ? 0.024 : 0.045, 155),
    '--color-ok-ink':
      base === 'light' ? formatOklch(0.990, 0.004, 85) : formatOklch(0.140, 0.015, 155),
    '--color-warn': formatOklch(
      warnL,
      base === 'light' ? 0.105 : 0.135,
      base === 'light' ? 65 : 75
    ),
    '--color-warn-soft': formatOklch(
      base === 'light' ? 0.955 : 0.270,
      base === 'light' ? 0.030 : 0.045,
      78
    ),
    '--color-warn-ink':
      base === 'light' ? formatOklch(0.990, 0.004, 85) : formatOklch(0.150, 0.015, 75),
    '--color-bad': formatOklch(badL, 0.165, 22),
    '--color-bad-soft': formatOklch(
      base === 'light' ? 0.952 : 0.260,
      base === 'light' ? 0.022 : 0.055,
      22
    ),
    '--color-bad-ink':
      base === 'light' ? formatOklch(0.990, 0.004, 85) : formatOklch(0.150, 0.015, 22),
    '--color-wave-unplayed': formatOklch(
      levels.waveUnplayedL,
      tintProfile.chromaInk * 1.1,
      tintProfile.hue
    ),
    '--color-wave-played': formatOklch(accentL, accentChroma, accentHue),
    '--color-wave-active': formatOklch(accentHoverL, accentChroma * 0.92, accentHue),
    '--color-backdrop':
      base === 'light'
        ? formatOklch(0.160, 0.010, tintProfile.hue, 0.44)
        : formatOklch(0.060, 0.006, tintProfile.hue, 0.64),
    '--shadow-sm': shadowSm,
    '--shadow-md': shadowMd,
    '--shadow-lg': shadowLg,
    '--shadow-card': shadowCard,
    '--shadow-float': shadowLg
  }
}

export function evaluateRecipeReadability(recipe: ThemeRecipe): ReadabilityReport {
  const tokens = deriveThemeTokens(recipe)
  const inkOnSurfaceRatio =
    Math.round(computeOklchContrastRatio(tokens['--color-ink'], tokens['--color-surface']) * 10) /
    10
  const accentInkRatio =
    Math.round(
      computeOklchContrastRatio(tokens['--color-accent-ink'], tokens['--color-accent']) * 10
    ) / 10
  return {
    inkOnSurfaceRatio,
    accentInkRatio,
    wcagLevel: inkOnSurfaceRatio >= 7 ? 'AAA' : 'AA'
  }
}
