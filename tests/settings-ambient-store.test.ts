import { beforeEach, describe, expect, it } from 'vitest'
import {
  DEFAULT_AMBIENT_DUCKING_MODE,
  DEFAULT_AMBIENT_MASTER_VOLUME,
  DEFAULT_AMBIENT_TRACKS,
  mergeSettingsState,
  useSettingsStore
} from '../src/renderer/src/stores/settings.store'

function resetAmbientSettings(): void {
  useSettingsStore.setState({
    ambientMasterVolume: DEFAULT_AMBIENT_MASTER_VOLUME,
    ambientDuckingMode: DEFAULT_AMBIENT_DUCKING_MODE,
    ambientTracks: { ...DEFAULT_AMBIENT_TRACKS }
  })
}

describe('settings.store 白噪音配置与边界防护', () => {
  beforeEach(() => {
    resetAmbientSettings()
  })

  it('提供规格约定的默认值：总音量 60、模式 duck、内置 4 轨预设音量且默认关闭', () => {
    const state = useSettingsStore.getState()
    expect(state.ambientMasterVolume).toBe(60)
    expect(state.ambientDuckingMode).toBe('duck')
    expect(state.ambientTracks['01-pink-noise']).toEqual({ enabled: false, volume: 40 })
    expect(state.ambientTracks['02-light-rain']).toEqual({ enabled: false, volume: 50 })
    expect(state.ambientTracks['03-study-room']).toEqual({ enabled: false, volume: 35 })
    expect(state.ambientTracks['04-exam-hall']).toEqual({ enabled: false, volume: 35 })
  })

  it('setAmbientMasterVolume 对 NaN、负数与超界数值进行 [0, 100] clamp', () => {
    const store = useSettingsStore.getState()

    store.setAmbientMasterVolume(82.6)
    expect(useSettingsStore.getState().ambientMasterVolume).toBe(83)

    store.setAmbientMasterVolume(Number.NaN)
    expect(useSettingsStore.getState().ambientMasterVolume).toBe(83)

    store.setAmbientMasterVolume(Number.POSITIVE_INFINITY)
    expect(useSettingsStore.getState().ambientMasterVolume).toBe(83)

    store.setAmbientMasterVolume(-10)
    expect(useSettingsStore.getState().ambientMasterVolume).toBe(0)

    store.setAmbientMasterVolume(180)
    expect(useSettingsStore.getState().ambientMasterVolume).toBe(100)
  })

  it('setAmbientTrackState 合并启用状态并对单轨音量执行 [0, 100] clamp', () => {
    const store = useSettingsStore.getState()

    store.setAmbientTrackState('02-light-rain', { enabled: true })
    expect(useSettingsStore.getState().ambientTracks['02-light-rain']).toEqual({
      enabled: true,
      volume: 50
    })

    store.setAmbientTrackState('02-light-rain', { volume: 150 })
    expect(useSettingsStore.getState().ambientTracks['02-light-rain']).toEqual({
      enabled: true,
      volume: 100
    })

    store.setAmbientTrackState('02-light-rain', { volume: -20 })
    expect(useSettingsStore.getState().ambientTracks['02-light-rain']).toEqual({
      enabled: true,
      volume: 0
    })

    store.setAmbientTrackState('02-light-rain', { volume: Number.NaN })
    expect(useSettingsStore.getState().ambientTracks['02-light-rain']).toEqual({
      enabled: true,
      volume: 0
    })

    store.setAmbientTrackState('custom-cafe', { enabled: true, volume: 72.4 })
    expect(useSettingsStore.getState().ambientTracks['custom-cafe']).toEqual({
      enabled: true,
      volume: 72
    })
  })

  it('setAmbientDuckingMode 仅接受合法模式，mergeSettingsState 安全清洗损坏的持久化数据', () => {
    const store = useSettingsStore.getState()
    store.setAmbientDuckingMode('mix')
    expect(useSettingsStore.getState().ambientDuckingMode).toBe('mix')

    const baseState = useSettingsStore.getState()
    const merged = mergeSettingsState(
      {
        ambientMasterVolume: 999,
        ambientDuckingMode: 'invalid-mode',
        ambientTracks: {
          '02-light-rain': { enabled: true, volume: Number.NaN },
          'custom-broken': 'not-an-object',
          'custom-valid': { enabled: 'yes', volume: -15 }
        }
      },
      baseState
    )

    expect(merged.ambientMasterVolume).toBe(100)
    expect(merged.ambientDuckingMode).toBe('mix')
    expect(merged.ambientTracks['02-light-rain']).toEqual({ enabled: true, volume: 50 })
    expect(merged.ambientTracks['01-pink-noise']).toEqual({ enabled: false, volume: 40 })
    expect(merged.ambientTracks['custom-broken']).toBeUndefined()
    expect(merged.ambientTracks['custom-valid']).toEqual({ enabled: false, volume: 0 })
  })
})
