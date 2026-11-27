import { useMemo } from 'react'
import type { AttemptMode } from '@shared/types/domain'

export interface MockRules {
  /** 是否为全真模考模式 */
  readonly isMock: boolean
  /** 音频是否已播完 */
  readonly isEnded: boolean
  /** 是否允许手动暂停/播放（模考中全程连播，禁止暂停；音频播完后也禁止重播） */
  readonly canTogglePlay: boolean
  /** 是否允许拖拽波形、跳句、前进后退 5 秒等 seek 操作 */
  readonly canSeek: boolean
  /** 是否允许调整倍速（模考必须锁定 1.0 倍速） */
  readonly canChangeRate: boolean
  /** 是否展示 A-B 复读控制面板 */
  readonly showLoopControls: boolean
  /** wavesurfer 波形图是否允许交互点击 */
  readonly interactWaveform: boolean
  /** 播放器控件和波形整体是否置灰不可用 */
  readonly isPlayerDisabled: boolean
  /** 强制隐藏听力原文 */
  readonly forceHideTranscript: boolean
  /** 强制隐藏题干 */
  readonly forceHideStem: boolean
  /** 设置弹窗中是否锁定训练偏好（禁止修改原文与题干开关） */
  readonly lockSettingsPreferences: boolean
  /** 答题卡点选题目时是否禁止联动跳播音频 */
  readonly disableAudioJumpOnQuestionSelect: boolean
  /** 顶部是否显示剩余时间倒计时（非正向累计计时） */
  readonly useCountdown: boolean
  /** 是否允许选项辅助（点词/划词查词、差异焦点词高亮、生词扫盲、AI选项速通） */
  readonly allowOptionAid: boolean
}

/**
 * 纯函数计算模考规则集，统一驱动所有 UI 与行为分支。
 */
export function getMockRules(mode: AttemptMode, isAudioEnded = false): MockRules {
  const isMock = mode === 'mock'
  return {
    isMock,
    isEnded: isAudioEnded,
    canTogglePlay: !isMock,
    canSeek: !isMock,
    canChangeRate: !isMock,
    showLoopControls: !isMock,
    interactWaveform: !isMock,
    isPlayerDisabled: isMock && isAudioEnded,
    forceHideTranscript: isMock,
    forceHideStem: isMock,
    lockSettingsPreferences: isMock,
    disableAudioJumpOnQuestionSelect: isMock,
    useCountdown: isMock,
    allowOptionAid: !isMock
  }
}

/**
 * React Hook 便捷访问当前模式规则。
 */
export function useMockRules(mode: AttemptMode, isAudioEnded = false): MockRules {
  return useMemo(() => getMockRules(mode, isAudioEnded), [mode, isAudioEnded])
}
