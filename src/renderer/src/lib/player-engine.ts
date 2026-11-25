import type WaveSurfer from 'wavesurfer.js'

/**
 * wavesurfer 实例的唯一持有者。
 *
 * 为什么不让 Store 直接存实例：Zustand 里放一个可变的大对象，任何一次
 * setState 都可能让订阅者拿到新引用；而且实例本身不是可序列化状态。
 * 这里做成模块级命令对象，Store 只存可序列化的播放状态，
 * 命令一律通过本模块下发，组件永远拿不到实例。
 */
let instance: WaveSurfer | null = null

export const playerEngine = {
  attach(ws: WaveSurfer): void {
    instance = ws
  },

  detach(ws: WaveSurfer): void {
    if (instance === ws) instance = null
  },

  get ready(): boolean {
    return instance !== null
  },

  play(): void {
    void instance?.play().catch((error: unknown) => {
      console.error('[player] 播放失败：', error)
    })
  },

  pause(): void {
    instance?.pause()
  },

  togglePlay(): void {
    // playPause 内部会 await play()，不 catch 会在自动播放策略拒绝时抛未处理异常
    void instance?.playPause().catch((error: unknown) => {
      console.error('[player] 播放失败：', error)
    })
  },

  seekMs(ms: number): void {
    if (!instance) return
    const duration = instance.getDuration()
    const seconds = Math.min(
      Math.max(ms / 1000, 0),
      duration > 0 ? duration : Number.MAX_SAFE_INTEGER
    )
    instance.setTime(seconds)
  },

  skipSeconds(seconds: number): void {
    instance?.skip(seconds)
  },

  /** 第二个参数必须显式传 false：不传时 Chromium 默认保留音高，1.5 倍速听起来就是原调 */
  setRate(rate: number): void {
    instance?.setPlaybackRate(rate, false)
  },

  getCurrentMs(): number {
    return instance ? instance.getCurrentTime() * 1000 : 0
  },

  getDurationMs(): number {
    return instance ? instance.getDuration() * 1000 : 0
  }
}
