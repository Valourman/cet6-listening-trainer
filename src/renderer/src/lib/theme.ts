import {
  useSettingsStore,
  type ResolvedTheme,
  type ThemePreference
} from '../stores/settings.store'

const DARK_MEDIA_QUERY = '(prefers-color-scheme: dark)'

export function resolveTheme(pref: ThemePreference): ResolvedTheme {
  if (pref === 'light' || pref === 'dark') return pref
  if (typeof window !== 'undefined' && window.matchMedia?.(DARK_MEDIA_QUERY).matches) {
    return 'dark'
  }
  return 'light'
}

export function applyThemeToDocument(pref: ThemePreference): ResolvedTheme {
  const resolved = resolveTheme(pref)
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.theme = resolved
    document.documentElement.style.colorScheme = resolved
  }
  return resolved
}

/**
 * 在 React 挂载前同步初始化根节点 `data-theme` 与 `color-scheme`，
 * 并持续同步 settings.store 的 theme 偏好及系统 `prefers-color-scheme` 变化。
 */
export function initThemeSync(): () => void {
  applyThemeToDocument(useSettingsStore.getState().theme)

  const unsubscribeStore = useSettingsStore.subscribe((state, prev) => {
    if (state.theme !== prev.theme) {
      applyThemeToDocument(state.theme)
    }
  })

  const mql = typeof window !== 'undefined' ? window.matchMedia?.(DARK_MEDIA_QUERY) : undefined
  const onMediaChange = (): void => {
    const currentPref = useSettingsStore.getState().theme
    if (currentPref === 'system') {
      applyThemeToDocument('system')
    }
  }
  mql?.addEventListener('change', onMediaChange)

  return () => {
    unsubscribeStore()
    mql?.removeEventListener('change', onMediaChange)
  }
}
