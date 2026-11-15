import { describe, expect, it } from 'vitest'
import { getMockRules } from '../src/renderer/src/lib/mock-rules'

describe('getMockRules', () => {
  it('正确配置 practice 模式规则', () => {
    const rules = getMockRules('practice', false)
    expect(rules.isMock).toBe(false)
    expect(rules.canTogglePlay).toBe(true)
    expect(rules.canSeek).toBe(true)
    expect(rules.canChangeRate).toBe(true)
    expect(rules.showLoopControls).toBe(true)
    expect(rules.interactWaveform).toBe(true)
    expect(rules.isPlayerDisabled).toBe(false)
    expect(rules.forceHideTranscript).toBe(false)
    expect(rules.forceHideStem).toBe(false)
    expect(rules.lockSettingsPreferences).toBe(false)
    expect(rules.disableAudioJumpOnQuestionSelect).toBe(false)
    expect(rules.useCountdown).toBe(false)
  })

  it('正确配置 mock 模式在播放中的规则', () => {
    const rules = getMockRules('mock', false)
    expect(rules.isMock).toBe(true)
    expect(rules.isEnded).toBe(false)
    // 模考中禁止暂停、禁止拖动、禁止调速、禁止复读
    expect(rules.canTogglePlay).toBe(false)
    expect(rules.canSeek).toBe(false)
    expect(rules.canChangeRate).toBe(false)
    expect(rules.showLoopControls).toBe(false)
    expect(rules.interactWaveform).toBe(false)
    expect(rules.isPlayerDisabled).toBe(false)
    // 强制盲听与隐藏题干，锁定设置
    expect(rules.forceHideTranscript).toBe(true)
    expect(rules.forceHideStem).toBe(true)
    expect(rules.lockSettingsPreferences).toBe(true)
    expect(rules.disableAudioJumpOnQuestionSelect).toBe(true)
    expect(rules.useCountdown).toBe(true)
  })

  it('正确配置 mock 模式在音频播放结束后的规则', () => {
    const rules = getMockRules('mock', true)
    expect(rules.isMock).toBe(true)
    expect(rules.isEnded).toBe(true)
    // 播完后播放器必须置灰且禁止再播放
    expect(rules.canTogglePlay).toBe(false)
    expect(rules.canSeek).toBe(false)
    expect(rules.interactWaveform).toBe(false)
    expect(rules.isPlayerDisabled).toBe(true)
  })
})
