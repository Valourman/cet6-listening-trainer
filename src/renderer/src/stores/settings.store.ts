import { create } from 'zustand'
import { persist } from 'zustand/middleware'

interface SettingsState {
  /** 是否隐藏听力原文（盲听模式） */
  hideTranscript: boolean
  /** 是否隐藏题干（考场真题模拟） */
  hideStem: boolean
  setHideTranscript: (hide: boolean) => void
  setHideStem: (hide: boolean) => void
}

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set) => ({
      hideTranscript: false,
      hideStem: false,
      setHideTranscript: (hideTranscript) => set({ hideTranscript }),
      setHideStem: (hideStem) => set({ hideStem })
    }),
    {
      name: 'cet6-trainer-settings'
    }
  )
)
