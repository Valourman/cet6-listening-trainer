import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  DUCKING_RESTORE_DELAY_MS,
  DUCKING_SCALE,
  isForegroundAudioActive,
  resetForegroundAudioForTest,
  resolveAmbientDuckScale,
  setForegroundAudioActive,
  subscribeForegroundAudio
} from '../src/renderer/src/lib/audio-ducking'

describe('audio-ducking 前台音源避让追踪器', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    resetForegroundAudioForTest()
  })

  afterEach(() => {
    resetForegroundAudioForTest()
    vi.useRealTimers()
  })

  it('单音源注册立即触发 active=true，注销后延迟 250ms 防抖才恢复 active=false', () => {
    const events: boolean[] = []
    const unsub = subscribeForegroundAudio((active) => events.push(active))

    expect(isForegroundAudioActive()).toBe(false)

    setForegroundAudioActive('player', true)
    expect(isForegroundAudioActive()).toBe(true)
    expect(events).toEqual([true])

    setForegroundAudioActive('player', false)
    // 防抖窗口未到前仍保持 active=true
    vi.advanceTimersByTime(DUCKING_RESTORE_DELAY_MS - 1)
    expect(isForegroundAudioActive()).toBe(true)
    expect(events).toEqual([true])

    // 到达 250ms 后恢复 false
    vi.advanceTimersByTime(1)
    expect(isForegroundAudioActive()).toBe(false)
    expect(events).toEqual([true, false])

    unsub()
  })

  it('并发多个前台音源时，必须全部结束并经过防抖期才恢复 false', () => {
    const events: boolean[] = []
    const unsub = subscribeForegroundAudio((active) => events.push(active))

    setForegroundAudioActive('wrongbook', true)
    setForegroundAudioActive('speech', true)
    expect(isForegroundAudioActive()).toBe(true)
    expect(events).toEqual([true])

    // 先停掉 wrongbook，由于 speech 仍在活跃，即使超过 250ms 也不能恢复
    setForegroundAudioActive('wrongbook', false)
    vi.advanceTimersByTime(DUCKING_RESTORE_DELAY_MS + 100)
    expect(isForegroundAudioActive()).toBe(true)
    expect(events).toEqual([true])

    // speech 也结束后等待 250ms 才恢复
    setForegroundAudioActive('speech', false)
    vi.advanceTimersByTime(DUCKING_RESTORE_DELAY_MS - 1)
    expect(isForegroundAudioActive()).toBe(true)

    vi.advanceTimersByTime(1)
    expect(isForegroundAudioActive()).toBe(false)
    expect(events).toEqual([true, false])

    unsub()
  })

  it('250ms 防抖窗口内重新激活任意音源时取消恢复定时器，保持 active=true 不抖动', () => {
    const events: boolean[] = []
    const unsub = subscribeForegroundAudio((active) => events.push(active))

    setForegroundAudioActive('player', true)
    setForegroundAudioActive('player', false)
    vi.advanceTimersByTime(DUCKING_RESTORE_DELAY_MS - 50)
    expect(isForegroundAudioActive()).toBe(true)

    // 快速切词/切句重新触发
    setForegroundAudioActive('speech', true)
    vi.advanceTimersByTime(DUCKING_RESTORE_DELAY_MS + 100)
    expect(isForegroundAudioActive()).toBe(true)
    expect(events).toEqual([true])

    // 全部结束后才恢复
    setForegroundAudioActive('speech', false)
    vi.advanceTimersByTime(DUCKING_RESTORE_DELAY_MS)
    expect(isForegroundAudioActive()).toBe(false)
    expect(events).toEqual([true, false])

    unsub()
  })

  it('resolveAmbientDuckScale 正确映射三种联动模式下的增益倍率', () => {
    expect(DUCKING_SCALE).toBe(0.3)

    expect(resolveAmbientDuckScale('mix', false)).toBe(1)
    expect(resolveAmbientDuckScale('mix', true)).toBe(1)

    expect(resolveAmbientDuckScale('duck', false)).toBe(1)
    expect(resolveAmbientDuckScale('duck', true)).toBe(0.3)

    expect(resolveAmbientDuckScale('pause', false)).toBe(1)
    expect(resolveAmbientDuckScale('pause', true)).toBe(0)
  })
})
