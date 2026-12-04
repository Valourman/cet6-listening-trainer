import { create } from 'zustand'
import { playerEngine } from '../lib/player-engine'

/**
 * 播放器状态。
 *
 * ⚠️ 性能红线：`currentTimeMs` 每秒变化约 10 次。**页面级组件绝不能订阅它**，
 * 只有进度显示、时间码这类叶子组件可以用选择器单独订阅：
 *   const ms = usePlayerStore((s) => s.currentTimeMs)
 * 一旦被 PlayerPage 这种父组件订阅，整页每秒重渲染 10 次。
 */

export interface LoopRegion {
  startMs: number
  endMs: number
}

/** A-B 区间的最短长度，太短的循环听不出内容 */
export const MIN_LOOP_MS = 500

export const PLAYBACK_RATES = [0.8, 0.9, 1.0, 1.2, 1.5] as const

export interface PlayerState {
  playing: boolean
  currentTimeMs: number
  durationMs: number
  rate: number
  activeSentenceId: number | null
  loopRegion: LoopRegion | null
  /** 已打 A 点但还没打 B 点的中间态，UI 需要它来决定「设 B」是否可用 */
  pendingAMs: number | null

  setPlaying(playing: boolean): void
  setCurrentTimeMs(ms: number): void
  setDurationMs(ms: number): void
  setActiveSentenceId(id: number | null): void
  setRate(rate: number): void
  seek(ms: number): void
  setLoop(startMs: number, endMs: number): void
  clearLoop(): void
  /** 打 A 点：若已有合法 B 点且新区间够长，直接成形，否则退回待定点 */
  markA(ms: number): void
  /** 打 B 点：只有与 A 点间距 ≥ MIN_LOOP_MS 才生效 */
  markB(ms: number): boolean
  reset(): void
}

const initialState = {
  playing: false,
  currentTimeMs: 0,
  durationMs: 0,
  rate: 1,
  activeSentenceId: null,
  loopRegion: null,
  pendingAMs: null
}

export const usePlayerStore = create<PlayerState>()((set, get) => ({
  ...initialState,

  setPlaying: (playing) => set({ playing }),

  setCurrentTimeMs: (ms) => set({ currentTimeMs: ms }),

  setDurationMs: (ms) => set({ durationMs: ms }),

  setActiveSentenceId: (id) => set({ activeSentenceId: id }),

  setRate: (rate) => {
    // 先下发到引擎再改状态：切倍速不能暂停，setPlaybackRate 本身不会打断播放
    playerEngine.setRate(rate)
    set({ rate })
  },

  seek: (ms) => {
    const duration = get().durationMs
    const clamped = Math.max(0, duration > 0 ? Math.min(ms, duration) : ms)
    playerEngine.seekMs(clamped)
    set({ currentTimeMs: clamped })
  },

  setLoop: (startMs, endMs) => {
    if (endMs - startMs < MIN_LOOP_MS) return
    set({ loopRegion: { startMs, endMs }, pendingAMs: null })
  },

  clearLoop: () => set({ loopRegion: null, pendingAMs: null }),

  markA: (ms) => {
    const { loopRegion } = get()
    if (loopRegion && loopRegion.endMs - ms >= MIN_LOOP_MS && ms < loopRegion.endMs) {
      set({ loopRegion: { startMs: ms, endMs: loopRegion.endMs }, pendingAMs: null })
      return
    }
    set({ loopRegion: null, pendingAMs: ms })
  },

  markB: (ms) => {
    const { pendingAMs, loopRegion } = get()
    const anchor = pendingAMs ?? loopRegion?.startMs ?? null
    if (anchor === null || ms - anchor < MIN_LOOP_MS) return false
    set({ loopRegion: { startMs: anchor, endMs: ms }, pendingAMs: null })
    return true
  },

  reset: () => set({ ...initialState })
}))
