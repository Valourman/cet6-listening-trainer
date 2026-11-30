import { useCallback, useEffect, useMemo, useState, type MouseEvent } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { getSystemDarkMode, resolveActiveTheme } from '../lib/theme'
import type { ThemeMode } from '../lib/theme-engine'
import { getAllThemes } from '../lib/theme-presets'
import { runCircularThemeTransition } from '../lib/view-transition'
import { useSettingsStore } from '../stores/settings.store'

const THEME_MODE_CYCLE: readonly ThemeMode[] = ['light', 'dark', 'system']
const THEME_MODE_LABEL: Record<ThemeMode, string> = {
  light: '浅色模式',
  dark: '深色模式',
  system: '跟随系统'
}

export function useThemeTransition() {
  const [systemIsDark, setSystemIsDark] = useState<boolean>(() => getSystemDarkMode())

  const {
    themeMode,
    preferredLightThemeId,
    preferredDarkThemeId,
    customThemes,
    setThemeMode,
    selectTheme
  } = useSettingsStore(
    useShallow((s) => ({
      themeMode: s.themeMode,
      preferredLightThemeId: s.preferredLightThemeId,
      preferredDarkThemeId: s.preferredDarkThemeId,
      customThemes: s.customThemes,
      setThemeMode: s.setThemeMode,
      selectTheme: s.selectTheme
    }))
  )

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const mql = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = (e: MediaQueryListEvent): void => setSystemIsDark(e.matches)
    setSystemIsDark(mql.matches)
    mql.addEventListener('change', onChange)
    return () => mql.removeEventListener('change', onChange)
  }, [])

  const allThemes = useMemo(() => getAllThemes(customThemes), [customThemes])

  const activeTheme = useMemo(
    () =>
      resolveActiveTheme(
        { themeMode, preferredLightThemeId, preferredDarkThemeId, customThemes },
        systemIsDark
      ),
    [themeMode, preferredLightThemeId, preferredDarkThemeId, customThemes, systemIsDark]
  )

  const themeModeLabel = `${THEME_MODE_LABEL[themeMode]} · ${activeTheme.shortName}`

  const handleSelectThemeMode = useCallback(
    (nextMode: ThemeMode, event?: MouseEvent<HTMLElement>) => {
      const state = useSettingsStore.getState()
      const dark = getSystemDarkMode()
      const currentEntry = resolveActiveTheme(state, dark)
      const nextEntry = resolveActiveTheme({ ...state, themeMode: nextMode }, dark)

      if (currentEntry.id === nextEntry.id) {
        setThemeMode(nextMode)
        return
      }

      runCircularThemeTransition({
        event,
        update: () => {
          setThemeMode(nextMode)
        }
      })
    },
    [setThemeMode]
  )

  const handleSelectTheme = useCallback(
    (themeId: string, event?: MouseEvent<HTMLElement>) => {
      const state = useSettingsStore.getState()
      const currentEntry = resolveActiveTheme(state, getSystemDarkMode())
      if (currentEntry.id === themeId) {
        selectTheme(themeId)
        return
      }

      runCircularThemeTransition({
        event,
        update: () => {
          selectTheme(themeId)
        }
      })
    },
    [selectTheme]
  )

  const cycleThemeMode = useCallback(() => {
    const idx = THEME_MODE_CYCLE.indexOf(themeMode)
    const next = THEME_MODE_CYCLE[(idx + 1) % THEME_MODE_CYCLE.length]
    handleSelectThemeMode(next)
  }, [themeMode, handleSelectThemeMode])

  return {
    themeMode,
    preferredLightThemeId,
    preferredDarkThemeId,
    customThemes,
    allThemes,
    activeTheme,
    themeModeLabel,
    handleSelectThemeMode,
    handleSelectTheme,
    cycleThemeMode
  }
}
