import { create } from 'zustand'
import type { AmbientTrack } from '@shared/types/domain'
import { call } from '../lib/ipc'
import { isForegroundAudioActive } from '../lib/audio-ducking'
import { DEFAULT_AMBIENT_TRACK_VOLUME, useSettingsStore } from './settings.store'
import { toast } from '../components/ui'

export interface AmbientRuntimeState {
  tracks: AmbientTrack[]
  userDir: string
  tracksLoaded: boolean
  loadingTracks: boolean
  /** 运行期总播放开关（冷启动固定 false，不自动强起 AudioContext） */
  playing: boolean
  /** 当前是否有前台听力 / 发音处于活跃态 */
  foregroundActive: boolean
  errorMessage: string | null
  loadTracks: (force?: boolean) => Promise<void>
  setPlaying: (playing: boolean) => void
  togglePlaying: () => void
  openFolder: () => Promise<void>
  syncDuckingState: (active: boolean) => void
}

let loadSeq = 0

function ensureAtLeastOneTrackEnabled(tracks: readonly AmbientTrack[]): void {
  if (tracks.length === 0) return
  const settings = useSettingsStore.getState()
  const hasEnabledVisible = tracks.some((t) => settings.ambientTracks[t.id]?.enabled)
  if (hasEnabledVisible) return

  const preferred =
    tracks.find((t) => t.id === '02-light-rain') ?? tracks[0]
  if (!preferred) return

  const existingPref = settings.ambientTracks[preferred.id]
  settings.setAmbientTrackState(preferred.id, {
    enabled: true,
    volume: existingPref?.volume ?? DEFAULT_AMBIENT_TRACK_VOLUME
  })
}

export const useAmbientStore = create<AmbientRuntimeState>()((set, get) => ({
  tracks: [],
  userDir: '',
  tracksLoaded: false,
  loadingTracks: false,
  playing: false,
  foregroundActive: isForegroundAudioActive(),
  errorMessage: null,

  loadTracks: async (force = false) => {
    const state = get()
    if (!force && (state.tracksLoaded || state.loadingTracks)) return

    const seq = ++loadSeq
    set({ loadingTracks: true, errorMessage: null })

    try {
      const result = await call(() => window.api.ambient.list())
      if (seq !== loadSeq) return

      set({
        tracks: result.tracks,
        userDir: result.userDir,
        tracksLoaded: true,
        loadingTracks: false,
        errorMessage: null
      })

      if (get().playing) {
        ensureAtLeastOneTrackEnabled(result.tracks)
      }
    } catch (error) {
      if (seq !== loadSeq) return
      const message = error instanceof Error ? error.message : String(error)
      set({
        loadingTracks: false,
        errorMessage: message
      })
      toast.error(`读取环境音列表失败：${message}`)
    }
  },

  setPlaying: (playing) => {
    set({ playing })
    if (!playing) return

    const state = get()
    if (!state.tracksLoaded) {
      void state.loadTracks()
      return
    }
    if (state.tracks.length === 0) {
      toast.info('当前没有可用的环境音频文件，请检查音频目录')
      set({ playing: false })
      return
    }
    ensureAtLeastOneTrackEnabled(state.tracks)
  },

  togglePlaying: () => {
    get().setPlaying(!get().playing)
  },

  openFolder: async () => {
    try {
      await call(() => window.api.ambient.openFolder())
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      toast.error(`打开音频目录失败：${message}`)
    }
  },

  syncDuckingState: (foregroundActive) => {
    set({ foregroundActive })
  }
}))
