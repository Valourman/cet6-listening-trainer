import { beforeEach, describe, expect, it } from 'vitest'
import {
  DEFAULT_DARK_THEME_ID,
  DEFAULT_LIGHT_THEME_ID,
  DEFAULT_READING_FONT_SCALE,
  DEFAULT_UI_FONT_SCALE,
  MAX_READING_FONT_SCALE,
  MAX_UI_FONT_SCALE,
  MIN_READING_FONT_SCALE,
  MIN_UI_FONT_SCALE,
  clampFontScale,
  mergeSettingsState,
  useSettingsStore
} from '../src/renderer/src/stores/settings.store'
import {
  applyTypographyToDocument,
  resolveTypographyCssVars
} from '../src/renderer/src/lib/typography'

function resetStore(): void {
  useSettingsStore.setState({
    hideTranscript: false,
    hideStem: false,
    highlightOptionFocus: true,
    clickWordLookup: true,
    themeMode: 'system',
    preferredLightThemeId: DEFAULT_LIGHT_THEME_ID,
    preferredDarkThemeId: DEFAULT_DARK_THEME_ID,
    customThemes: [],
    sidebarCollapsed: false,
    uiFontScale: DEFAULT_UI_FONT_SCALE,
    readingFontScale: DEFAULT_READING_FONT_SCALE,
    lastPractice: null
  })
}

describe('settings.store 字体大小与缩放配置', () => {
  beforeEach(() => {
    resetStore()
  })

  it('初始默认值为 100%', () => {
    const state = useSettingsStore.getState()
    expect(state.uiFontScale).toBe(100)
    expect(state.readingFontScale).toBe(100)
  })

  it('setUiFontScale 与 setReadingFontScale 支持正常设定及上下界钳位', () => {
    const store = useSettingsStore.getState()

    store.setUiFontScale(115)
    store.setReadingFontScale(130)
    expect(useSettingsStore.getState().uiFontScale).toBe(115)
    expect(useSettingsStore.getState().readingFontScale).toBe(130)

    store.setUiFontScale(10)
    store.setReadingFontScale(999)
    expect(useSettingsStore.getState().uiFontScale).toBe(MIN_UI_FONT_SCALE)
    expect(useSettingsStore.getState().readingFontScale).toBe(MAX_READING_FONT_SCALE)

    store.setUiFontScale(999)
    store.setReadingFontScale(10)
    expect(useSettingsStore.getState().uiFontScale).toBe(MAX_UI_FONT_SCALE)
    expect(useSettingsStore.getState().readingFontScale).toBe(MIN_READING_FONT_SCALE)
  })

  it('非法值（NaN / Infinity）安全回退默认值，小数取整', () => {
    const store = useSettingsStore.getState()
    store.setUiFontScale(Number.NaN)
    store.setReadingFontScale(Number.POSITIVE_INFINITY)
    expect(useSettingsStore.getState().uiFontScale).toBe(DEFAULT_UI_FONT_SCALE)
    expect(useSettingsStore.getState().readingFontScale).toBe(DEFAULT_READING_FONT_SCALE)

    expect(clampFontScale(107.6, 85, 125, 100)).toBe(108)
  })

  it('resetFontScales 一键恢复两项缩放为 100%', () => {
    const store = useSettingsStore.getState()
    store.setUiFontScale(120)
    store.setReadingFontScale(135)
    store.resetFontScales()
    expect(useSettingsStore.getState().uiFontScale).toBe(100)
    expect(useSettingsStore.getState().readingFontScale).toBe(100)
  })

  it('mergeSettingsState 兼容无字体字段的旧缓存并安全清洗异常值', () => {
    const base = useSettingsStore.getState()

    const legacyMerged = mergeSettingsState({ themeMode: 'dark' }, base)
    expect(legacyMerged.uiFontScale).toBe(100)
    expect(legacyMerged.readingFontScale).toBe(100)

    const validMerged = mergeSettingsState({ uiFontScale: 110, readingFontScale: 125 }, base)
    expect(validMerged.uiFontScale).toBe(110)
    expect(validMerged.readingFontScale).toBe(125)

    const corruptedMerged = mergeSettingsState(
      { uiFontScale: 'large', readingFontScale: 400 },
      base
    )
    expect(corruptedMerged.uiFontScale).toBe(100)
    expect(corruptedMerged.readingFontScale).toBe(MAX_READING_FONT_SCALE)
  })
})

describe('typography CSS 变量解析', () => {
  it('resolveTypographyCssVars 准确换算 CSS 缩放因子', () => {
    expect(resolveTypographyCssVars({ uiFontScale: 100, readingFontScale: 100 })).toEqual({
      '--ui-font-scale': '1',
      '--reading-font-scale': '1'
    })

    expect(resolveTypographyCssVars({ uiFontScale: 115, readingFontScale: 90 })).toEqual({
      '--ui-font-scale': '1.15',
      '--reading-font-scale': '0.9'
    })

    expect(resolveTypographyCssVars({ uiFontScale: 50, readingFontScale: 300 })).toEqual({
      '--ui-font-scale': '0.85',
      '--reading-font-scale': '1.4'
    })
  })

  it('applyTypographyToDocument 在无 DOM 的 Node 环境中安全执行并返回变量值', () => {
    expect(applyTypographyToDocument({ uiFontScale: 110, readingFontScale: 120 })).toEqual({
      '--ui-font-scale': '1.1',
      '--reading-font-scale': '1.2'
    })
  })
})
