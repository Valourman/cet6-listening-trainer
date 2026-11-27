import { beforeEach, describe, expect, it } from 'vitest'
import {
  DEFAULT_DARK_THEME_ID,
  DEFAULT_LIGHT_THEME_ID,
  MAX_CUSTOM_THEMES,
  mergeSettingsState,
  useSettingsStore
} from '../src/renderer/src/stores/settings.store'

function resetStore(): void {
  useSettingsStore.setState({
    hideTranscript: false,
    hideStem: false,
    highlightOptionFocus: true,
    clickWordLookup: true,
    themeMode: 'system',
    theme: 'system',
    preferredLightThemeId: DEFAULT_LIGHT_THEME_ID,
    preferredDarkThemeId: DEFAULT_DARK_THEME_ID,
    customThemes: [],
    sidebarCollapsed: false,
    lastPractice: null
  })
}

describe('settings.store 主题状态、迁移与双轨 CRUD', () => {
  beforeEach(() => {
    resetStore()
  })

  it('向后兼容迁移旧版 { theme: "dark", hideTranscript: true }', () => {
    const baseState = useSettingsStore.getState()
    const merged = mergeSettingsState(
      { theme: 'dark', hideTranscript: true } as unknown,
      baseState
    )
    expect(merged.themeMode).toBe('dark')
    expect(merged.preferredLightThemeId).toBe(DEFAULT_LIGHT_THEME_ID)
    expect(merged.preferredDarkThemeId).toBe(DEFAULT_DARK_THEME_ID)
    expect(merged.hideTranscript).toBe(true)
    expect(merged.customThemes).toEqual([])
  })

  it('selectTheme 更新对应明暗轨道且不污染另一轨道，setThemeMode 保留双轨记忆', () => {
    const store = useSettingsStore.getState()
    store.selectTheme('sage-eye-care')
    expect(useSettingsStore.getState().themeMode).toBe('light')
    expect(useSettingsStore.getState().preferredLightThemeId).toBe('sage-eye-care')
    expect(useSettingsStore.getState().preferredDarkThemeId).toBe(DEFAULT_DARK_THEME_ID)

    store.selectTheme('midnight-indigo')
    expect(useSettingsStore.getState().themeMode).toBe('dark')
    expect(useSettingsStore.getState().preferredDarkThemeId).toBe('midnight-indigo')
    expect(useSettingsStore.getState().preferredLightThemeId).toBe('sage-eye-care')

    store.setThemeMode('system')
    expect(useSettingsStore.getState().themeMode).toBe('system')
    expect(useSettingsStore.getState().preferredLightThemeId).toBe('sage-eye-care')
    expect(useSettingsStore.getState().preferredDarkThemeId).toBe('midnight-indigo')
  })

  it('createCustomTheme 正常创建与激活，并强制执行 12 套上限', () => {
    const store = useSettingsStore.getState()
    for (let i = 1; i <= MAX_CUSTOM_THEMES; i++) {
      const created = store.createCustomTheme({
        name: `方案 ${i}`,
        recipe: { base: 'light', tint: 'paper', contrast: 'standard', accentHue: (i * 25) % 360 },
        activate: i === 1
      })
      expect(created).not.toBeNull()
    }
    expect(useSettingsStore.getState().customThemes).toHaveLength(MAX_CUSTOM_THEMES)
    const firstId = useSettingsStore.getState().customThemes[0].id
    expect(useSettingsStore.getState().preferredLightThemeId).toBe(firstId)

    const overflow = store.createCustomTheme({
      name: '第 13 套',
      recipe: { base: 'dark', tint: 'cool', contrast: 'high', accentHue: 220 }
    })
    expect(overflow).toBeNull()
    expect(useSettingsStore.getState().customThemes).toHaveLength(MAX_CUSTOM_THEMES)
  })

  it('updateCustomTheme 反转 base 时自动恢复原轨道默认并同步新轨道', () => {
    const store = useSettingsStore.getState()
    const created = store.createCustomTheme({
      name: '可反转主题',
      recipe: { base: 'light', tint: 'sage', contrast: 'standard', accentHue: 150 },
      activate: true
    })
    expect(created).not.toBeNull()
    const id = created!.id
    expect(useSettingsStore.getState().themeMode).toBe('light')
    expect(useSettingsStore.getState().preferredLightThemeId).toBe(id)

    store.updateCustomTheme(id, {
      name: '已转深色',
      recipe: { base: 'dark', tint: 'cool', contrast: 'high', accentHue: 210 }
    })

    const next = useSettingsStore.getState()
    expect(next.preferredLightThemeId).toBe(DEFAULT_LIGHT_THEME_ID)
    expect(next.preferredDarkThemeId).toBe(id)
    expect(next.themeMode).toBe('dark')
    expect(next.customThemes.find((t) => t.id === id)?.name).toBe('已转深色')
  })

  it('deleteCustomTheme 删除正激活主题时安全回退到内置默认', () => {
    const store = useSettingsStore.getState()
    const lightCustom = store.createCustomTheme({
      name: '临时浅色',
      recipe: { base: 'light', tint: 'warm', contrast: 'soft', accentHue: 40 },
      activate: true
    })!
    const darkCustom = store.createCustomTheme({
      name: '临时深色',
      recipe: { base: 'dark', tint: 'warm', contrast: 'soft', accentHue: 70 },
      activate: true
    })!

    expect(useSettingsStore.getState().preferredLightThemeId).toBe(lightCustom.id)
    expect(useSettingsStore.getState().preferredDarkThemeId).toBe(darkCustom.id)

    store.deleteCustomTheme(lightCustom.id)
    expect(useSettingsStore.getState().preferredLightThemeId).toBe(DEFAULT_LIGHT_THEME_ID)

    store.deleteCustomTheme(darkCustom.id)
    expect(useSettingsStore.getState().preferredDarkThemeId).toBe(DEFAULT_DARK_THEME_ID)
    expect(useSettingsStore.getState().customThemes).toHaveLength(0)
  })

  it('mergeSettingsState 安全清洗损坏的 customThemes 与跨轨首选 ID', () => {
    const baseState = useSettingsStore.getState()
    const corrupted = {
      themeMode: 'invalid-mode',
      preferredLightThemeId: 'editorial-ink', // 深色预设错放到浅色轨
      preferredDarkThemeId: 'non-existent-id',
      customThemes: [
        null,
        { id: 'editorial-paper', name: '冒充内置', recipe: { base: 'light', tint: 'paper', contrast: 'standard', accentHue: 200 } },
        { id: 'dup-1', name: '   ', recipe: { base: 'light', tint: 'paper', contrast: 'standard', accentHue: 200 } },
        { id: 'dup-1', name: '有效方案甲', recipe: { base: 'light', tint: 'sage', contrast: 'high', accentHue: Number.NaN } },
        { id: 'dup-1', name: '重复ID', recipe: { base: 'dark', tint: 'cool', contrast: 'soft', accentHue: 240 } },
        { id: 'valid-2', name: '超长名称'.repeat(10), recipe: { base: 'dark', tint: 'warm', contrast: 'soft', accentHue: 450 } }
      ]
    }

    const merged = mergeSettingsState(corrupted, baseState)
    expect(merged.themeMode).toBe('system')
    expect(merged.preferredLightThemeId).toBe(DEFAULT_LIGHT_THEME_ID)
    expect(merged.preferredDarkThemeId).toBe(DEFAULT_DARK_THEME_ID)
    expect(merged.customThemes).toHaveLength(2)
    expect(merged.customThemes[0].id).toBe('dup-1')
    expect(merged.customThemes[0].recipe.accentHue).toBe(0)
    expect(merged.customThemes[1].id).toBe('valid-2')
    expect(merged.customThemes[1].name.length).toBeLessThanOrEqual(24)
    expect(merged.customThemes[1].recipe.accentHue).toBe(90)
  })
})
