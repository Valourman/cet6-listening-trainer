import {
  DEFAULT_READING_FONT_SCALE,
  DEFAULT_READING_OPTION_FONT_SCALE,
  DEFAULT_READING_STEM_FONT_SCALE,
  DEFAULT_UI_FONT_SCALE,
  MAX_READING_FONT_SCALE,
  MAX_READING_OPTION_FONT_SCALE,
  MAX_READING_STEM_FONT_SCALE,
  MAX_UI_FONT_SCALE,
  MIN_READING_FONT_SCALE,
  MIN_READING_OPTION_FONT_SCALE,
  MIN_READING_STEM_FONT_SCALE,
  MIN_UI_FONT_SCALE,
  clampFontScale,
  useSettingsStore
} from '../stores/settings.store'

export interface TypographyScaleConfig {
  uiFontScale: number
  readingFontScale: number
  readingStemFontScale?: number
  readingOptionFontScale?: number
}

export interface TypographyCssVars {
  '--ui-font-scale': string
  '--reading-font-scale': string
  '--reading-stem-font-scale'?: string
  '--reading-option-font-scale'?: string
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

  const vars: TypographyCssVars = {
    '--ui-font-scale': formatScaleFactor(safeUi),
    '--reading-font-scale': formatScaleFactor(safeReading)
  }

  if (config.readingStemFontScale !== undefined) {
    const safeStem = clampFontScale(
      config.readingStemFontScale,
      MIN_READING_STEM_FONT_SCALE,
      MAX_READING_STEM_FONT_SCALE,
      DEFAULT_READING_STEM_FONT_SCALE
    )
    vars['--reading-stem-font-scale'] = formatScaleFactor(safeStem)
  }

  if (config.readingOptionFontScale !== undefined) {
    const safeOption = clampFontScale(
      config.readingOptionFontScale,
      MIN_READING_OPTION_FONT_SCALE,
      MAX_READING_OPTION_FONT_SCALE,
      DEFAULT_READING_OPTION_FONT_SCALE
    )
    vars['--reading-option-font-scale'] = formatScaleFactor(safeOption)
  }

  return vars
}

function syncRootCssVar(root: HTMLElement, name: string, value: string): void {
  if (value === '1') {
    root.style.removeProperty(name)
  } else {
    root.style.setProperty(name, value)
  }
}

export function applyTypographyToDocument(config: TypographyScaleConfig): TypographyCssVars {
  const vars = resolveTypographyCssVars(config)

  if (typeof document !== 'undefined') {
    const root = document.documentElement
    syncRootCssVar(root, '--ui-font-scale', vars['--ui-font-scale'])
    syncRootCssVar(root, '--reading-font-scale', vars['--reading-font-scale'])
    if (vars['--reading-stem-font-scale'] !== undefined) {
      syncRootCssVar(root, '--reading-stem-font-scale', vars['--reading-stem-font-scale'])
    }
    if (vars['--reading-option-font-scale'] !== undefined) {
      syncRootCssVar(root, '--reading-option-font-scale', vars['--reading-option-font-scale'])
    }
  }

  return vars
}

export function applyCurrentStoreTypography(): TypographyCssVars {
  const { uiFontScale, readingFontScale, readingStemFontScale, readingOptionFontScale } =
    useSettingsStore.getState()
  return applyTypographyToDocument({
    uiFontScale,
    readingFontScale,
    readingStemFontScale,
    readingOptionFontScale
  })
}

/**
 * 在 React 挂载前同步应用字体缩放 CSS 变量，
 * 并持续监听 settings.store 的字体缩放字段变更。
 */
export function initTypographySync(): () => void {
  applyCurrentStoreTypography()

  return useSettingsStore.subscribe((state, prev) => {
    if (
      state.uiFontScale !== prev.uiFontScale ||
      state.readingFontScale !== prev.readingFontScale ||
      state.readingStemFontScale !== prev.readingStemFontScale ||
      state.readingOptionFontScale !== prev.readingOptionFontScale
    ) {
      applyTypographyToDocument({
        uiFontScale: state.uiFontScale,
        readingFontScale: state.readingFontScale,
        readingStemFontScale: state.readingStemFontScale,
        readingOptionFontScale: state.readingOptionFontScale
      })
    }
  })
}
