import {
  DEFAULT_READING_FONT_SCALE,
  DEFAULT_UI_FONT_SCALE,
  MAX_READING_FONT_SCALE,
  MAX_UI_FONT_SCALE,
  MIN_READING_FONT_SCALE,
  MIN_UI_FONT_SCALE,
  clampFontScale,
  useSettingsStore
} from '../stores/settings.store'

export interface TypographyScaleConfig {
  uiFontScale: number
  readingFontScale: number
}

export interface TypographyCssVars {
  '--ui-font-scale': string
  '--reading-font-scale': string
}

function formatScaleFactor(percent: number): string {
  const factor = percent / 100
  return Number(factor.toFixed(4)).toString()
}

export function resolveTypographyCssVars(config: TypographyScaleConfig): TypographyCssVars {
  const safeUi = clampFontScale(
    config.uiFontScale,
    MIN_UI_FONT_SCALE,
    MAX_UI_FONT_SCALE,
    DEFAULT_UI_FONT_SCALE
  )
  const safeReading = clampFontScale(
    config.readingFontScale,
    MIN_READING_FONT_SCALE,
    MAX_READING_FONT_SCALE,
    DEFAULT_READING_FONT_SCALE
  )

  return {
    '--ui-font-scale': formatScaleFactor(safeUi),
    '--reading-font-scale': formatScaleFactor(safeReading)
  }
}

export function applyTypographyToDocument(config: TypographyScaleConfig): TypographyCssVars {
  const vars = resolveTypographyCssVars(config)

  if (typeof document !== 'undefined') {
    const root = document.documentElement
    if (vars['--ui-font-scale'] === '1') {
      root.style.removeProperty('--ui-font-scale')
    } else {
      root.style.setProperty('--ui-font-scale', vars['--ui-font-scale'])
    }

    if (vars['--reading-font-scale'] === '1') {
      root.style.removeProperty('--reading-font-scale')
    } else {
      root.style.setProperty('--reading-font-scale', vars['--reading-font-scale'])
    }
  }

  return vars
}

export function applyCurrentStoreTypography(): TypographyCssVars {
  const { uiFontScale, readingFontScale } = useSettingsStore.getState()
  return applyTypographyToDocument({ uiFontScale, readingFontScale })
}

/**
 * 在 React 挂载前同步应用字体缩放 CSS 变量，
 * 并持续监听 settings.store 的 uiFontScale / readingFontScale 变更。
 */
export function initTypographySync(): () => void {
  applyCurrentStoreTypography()

  return useSettingsStore.subscribe((state, prev) => {
    if (
      state.uiFontScale !== prev.uiFontScale ||
      state.readingFontScale !== prev.readingFontScale
    ) {
      applyTypographyToDocument({
        uiFontScale: state.uiFontScale,
        readingFontScale: state.readingFontScale
      })
    }
  })
}
