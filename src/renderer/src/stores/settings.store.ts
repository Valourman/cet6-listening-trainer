import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { AttemptMode } from '@shared/types/domain'

export type ThemePreference = 'light' | 'dark' | 'system'
export type ResolvedTheme = 'light' | 'dark'

export interface LastPracticeRecord {
  paperId: number
  mode: AttemptMode
  practicedAt: string
}

function parseLastPractice(raw: unknown): LastPracticeRecord | null {
  if (!raw || typeof raw !== 'object') return null
  const candidate = raw as Record<string, unknown>
  const { paperId, mode, practicedAt } = candidate
  if (typeof paperId !== 'number' || !Number.isInteger(paperId) || paperId <= 0) return null
  if (mode !== 'practice' && mode !== 'mock' && mode !== 'review') return null
  if (typeof practicedAt !== 'string' || practicedAt.trim().length === 0) return null
  return { paperId, mode, practicedAt }
}

interface SettingsState {
  /** 是否隐藏听力原文（盲听模式） */
  hideTranscript: boolean
  /** 是否隐藏题干（考场真题模拟） */
  hideStem: boolean
  /** 自主练习时是否高亮同题选项差异焦点词 */
  highlightOptionFocus: boolean
  /** 自主练习与复盘时是否开启选项点击查词 */
  clickWordLookup: boolean
  /** 界面外观主题偏好（与模考偏好锁定相互独立） */
  theme: ThemePreference
  /** 侧边导航是否折叠为图标栏（与模考偏好锁定相互独立） */
  sidebarCollapsed: boolean
  /** 最近一次进卷练习记录（渲染端本地持久化，与模考偏好锁定相互独立） */
  lastPractice: LastPracticeRecord | null
  setHideTranscript: (hide: boolean) => void
  setHideStem: (hide: boolean) => void
  setHighlightOptionFocus: (enabled: boolean) => void
  setClickWordLookup: (enabled: boolean) => void
  setTheme: (theme: ThemePreference) => void
  setSidebarCollapsed: (collapsed: boolean) => void
  toggleSidebar: () => void
  setLastPractice: (record: LastPracticeRecord | null) => void
}

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set) => ({
      hideTranscript: false,
      hideStem: false,
      highlightOptionFocus: true,
      clickWordLookup: true,
      theme: 'system',
      sidebarCollapsed: false,
      lastPractice: null,
      setHideTranscript: (hideTranscript) => set({ hideTranscript }),
      setHideStem: (hideStem) => set({ hideStem }),
      setHighlightOptionFocus: (highlightOptionFocus) => set({ highlightOptionFocus }),
      setClickWordLookup: (clickWordLookup) => set({ clickWordLookup }),
      setTheme: (theme) => set({ theme }),
      setSidebarCollapsed: (sidebarCollapsed) => set({ sidebarCollapsed }),
      toggleSidebar: () => set((state) => ({ sidebarCollapsed: !state.sidebarCollapsed })),
      setLastPractice: (lastPractice) => set({ lastPractice })
    }),
    {
      name: 'cet6-trainer-settings',
      merge: (persistedState, currentState) => {
        const raw = (
          persistedState && typeof persistedState === 'object' ? persistedState : {}
        ) as Partial<SettingsState>
        const theme: ThemePreference =
          raw.theme === 'light' || raw.theme === 'dark' || raw.theme === 'system'
            ? raw.theme
            : currentState.theme
        const lastPractice =
          raw.lastPractice === null
            ? null
            : raw.lastPractice === undefined
              ? currentState.lastPractice
              : parseLastPractice(raw.lastPractice) ?? currentState.lastPractice
        return {
          ...currentState,
          hideTranscript:
            typeof raw.hideTranscript === 'boolean'
              ? raw.hideTranscript
              : currentState.hideTranscript,
          hideStem: typeof raw.hideStem === 'boolean' ? raw.hideStem : currentState.hideStem,
          highlightOptionFocus:
            typeof raw.highlightOptionFocus === 'boolean'
              ? raw.highlightOptionFocus
              : currentState.highlightOptionFocus,
          clickWordLookup:
            typeof raw.clickWordLookup === 'boolean'
              ? raw.clickWordLookup
              : currentState.clickWordLookup,
          theme,
          sidebarCollapsed:
            typeof raw.sidebarCollapsed === 'boolean'
              ? raw.sidebarCollapsed
              : currentState.sidebarCollapsed,
          lastPractice
        }
      }
    }
  )
)
