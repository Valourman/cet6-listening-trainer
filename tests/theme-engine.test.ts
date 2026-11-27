import { describe, expect, it } from 'vitest'
import {
  THEME_TOKEN_KEYS,
  computeOklchContrastRatio,
  deriveThemeTokens,
  evaluateRecipeReadability,
  parseOklchString,
  type ThemeBase,
  type ThemeContrast,
  type ThemeTint
} from '../src/renderer/src/lib/theme-engine'
import { THEME_PRESETS } from '../src/renderer/src/lib/theme-presets'

const EXPECTED_TOKEN_KEYS = [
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

const TINTS: ThemeTint[] = ['paper', 'neutral', 'sage', 'cool', 'warm']
const CONTRASTS: ThemeContrast[] = ['soft', 'standard', 'high']
const BASES: ThemeBase[] = ['light', 'dark']
const HUES = [0, 30, 60, 65, 90, 95, 115, 120, 135, 150, 180, 210, 240, 270, 300, 330]

describe('theme-engine OKLCH 派生与对比度校验', () => {
  it('THEME_TOKEN_KEYS 精确匹配 32 个语义 Token', () => {
    expect(THEME_TOKEN_KEYS).toHaveLength(32)
    expect([...THEME_TOKEN_KEYS]).toEqual([...EXPECTED_TOKEN_KEYS])
  })

  it('THEME_PRESETS 包含 4 浅 + 4 深共 8 套唯一预设', () => {
    expect(THEME_PRESETS).toHaveLength(8)
    const ids = new Set(THEME_PRESETS.map((p) => p.id))
    expect(ids.size).toBe(8)
    expect(THEME_PRESETS.filter((p) => p.recipe.base === 'light')).toHaveLength(4)
    expect(THEME_PRESETS.filter((p) => p.recipe.base === 'dark')).toHaveLength(4)
    expect(THEME_PRESETS.find((p) => p.id === 'editorial-paper')?.useStaticCssTokens).toBe(true)
    expect(THEME_PRESETS.find((p) => p.id === 'editorial-ink')?.useStaticCssTokens).toBe(true)
  })

  it('全部 8 套预设均生成完整 Token 且满足 WCAG 对比度底线', () => {
    for (const preset of THEME_PRESETS) {
      const tokens = deriveThemeTokens(preset.recipe)
      for (const key of THEME_TOKEN_KEYS) {
        expect(tokens[key]).toBeTruthy()
        expect(tokens[key]).not.toContain('NaN')
        expect(tokens[key]).not.toContain('Infinity')
      }
      const minInk = preset.recipe.contrast === 'high' ? 10.0 : 7.0
      expect(
        computeOklchContrastRatio(tokens['--color-ink'], tokens['--color-canvas'])
      ).toBeGreaterThanOrEqual(minInk)
      expect(
        computeOklchContrastRatio(tokens['--color-ink'], tokens['--color-surface'])
      ).toBeGreaterThanOrEqual(minInk)
      expect(
        computeOklchContrastRatio(tokens['--color-ink-3'], tokens['--color-canvas'])
      ).toBeGreaterThanOrEqual(4.5)
      expect(
        computeOklchContrastRatio(tokens['--color-ink-3'], tokens['--color-surface'])
      ).toBeGreaterThanOrEqual(4.5)
      expect(
        computeOklchContrastRatio(tokens['--color-accent'], tokens['--color-surface'])
      ).toBeGreaterThanOrEqual(4.5)
      expect(
        computeOklchContrastRatio(tokens['--color-accent-ink'], tokens['--color-accent'])
      ).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('全矩阵配方（含高亮黄/绿强调色）均自动钳位并达标 WCAG AA/AAA', () => {
    for (const base of BASES) {
      for (const tint of TINTS) {
        for (const contrast of CONTRASTS) {
          for (const accentHue of HUES) {
            const tokens = deriveThemeTokens({
              base,
              tint,
              contrast,
              accentHue,
              accentChroma: 0.18
            })
            expect(parseOklchString(tokens['--color-canvas'])).not.toBeNull()
            expect(parseOklchString(tokens['--color-accent'])).not.toBeNull()
            const minInk = contrast === 'high' ? 10.0 : 7.0
            expect(
              computeOklchContrastRatio(tokens['--color-ink'], tokens['--color-surface'])
            ).toBeGreaterThanOrEqual(minInk)
            expect(
              computeOklchContrastRatio(tokens['--color-ink-3'], tokens['--color-surface'])
            ).toBeGreaterThanOrEqual(4.5)
            expect(
              computeOklchContrastRatio(tokens['--color-accent'], tokens['--color-surface'])
            ).toBeGreaterThanOrEqual(4.5)
            expect(
              computeOklchContrastRatio(tokens['--color-accent-ink'], tokens['--color-accent'])
            ).toBeGreaterThanOrEqual(4.5)
          }
        }
      }
    }
  })

  it('evaluateRecipeReadability 返回准确的对比度与等级', () => {
    const report = evaluateRecipeReadability({
      base: 'light',
      tint: 'paper',
      contrast: 'standard',
      accentHue: 248
    })
    expect(report.inkOnSurfaceRatio).toBeGreaterThanOrEqual(7.0)
    expect(report.accentInkRatio).toBeGreaterThanOrEqual(4.5)
    expect(report.wcagLevel).toBe('AAA')
  })
})
