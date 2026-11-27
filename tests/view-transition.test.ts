import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  prefersReducedMotion,
  resolveTabDirection,
  runCircularThemeTransition,
  runViewTransition
} from '../src/renderer/src/lib/view-transition'

describe('view-transition 工具函数', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  describe('resolveTabDirection', () => {
    it('向后索引切换返回 forward，向前索引切换返回 backward', () => {
      expect(resolveTabDirection(0, 3)).toBe('forward')
      expect(resolveTabDirection(5, 1)).toBe('backward')
    })

    it('相同索引或非法索引返回 undefined', () => {
      expect(resolveTabDirection(2, 2)).toBeUndefined()
      expect(resolveTabDirection(-1, 2)).toBeUndefined()
      expect(resolveTabDirection(2, -1)).toBeUndefined()
    })
  })

  describe('prefersReducedMotion', () => {
    it('无 window 环境安全返回 false', () => {
      expect(prefersReducedMotion()).toBe(false)
    })

    it('正确读取 matchMedia 偏好', () => {
      vi.stubGlobal('window', {
        matchMedia: vi.fn().mockReturnValue({ matches: true })
      })
      expect(prefersReducedMotion()).toBe(true)
    })
  })

  describe('runViewTransition', () => {
    it('无 document 时直接执行 update 与 onFinish', () => {
      const update = vi.fn()
      const onFinish = vi.fn()
      runViewTransition({ kind: 'push', update, onFinish })
      expect(update).toHaveBeenCalledTimes(1)
      expect(onFinish).toHaveBeenCalledTimes(1)
    })

    it('prefers-reduced-motion 开启时跳过 startViewTransition 并触发降级回调', async () => {
      const dataset: Record<string, string | undefined> = { vtKind: 'stale', vtDir: 'forward' }
      const startViewTransition = vi.fn()
      vi.stubGlobal('window', {
        matchMedia: vi.fn().mockReturnValue({ matches: true })
      })
      vi.stubGlobal('document', {
        documentElement: { dataset },
        querySelector: vi.fn().mockReturnValue(null),
        startViewTransition
      })

      const update = vi.fn()
      const afterUpdate = vi.fn()
      const onFinish = vi.fn()
      runViewTransition({
        kind: 'push',
        direction: 'forward',
        update,
        afterUpdate,
        onFinish
      })

      expect(startViewTransition).not.toHaveBeenCalled()
      expect(update).toHaveBeenCalledTimes(1)
      expect(afterUpdate).toHaveBeenCalledTimes(1)
      expect(dataset.vtKind).toBeUndefined()
      expect(dataset.vtDir).toBeUndefined()
      await Promise.resolve()
      expect(onFinish).toHaveBeenCalledTimes(1)
    })

    it('支持 startViewTransition 时设置作用域属性并在 finished 后清理', async () => {
      const dataset: Record<string, string | undefined> = {}
      let resolveFinished!: () => void
      const finished = new Promise<void>((res) => {
        resolveFinished = res
      })
      const startViewTransition = vi.fn((cb: () => void) => {
        cb()
        return {
          ready: Promise.resolve(),
          updateCallbackDone: Promise.resolve(),
          finished
        }
      })

      vi.stubGlobal('window', {
        matchMedia: vi.fn().mockReturnValue({ matches: false })
      })
      vi.stubGlobal('document', {
        documentElement: { dataset },
        querySelector: vi.fn().mockReturnValue(null),
        startViewTransition
      })

      const update = vi.fn()
      const onFinish = vi.fn()
      runViewTransition({ kind: 'push', direction: 'forward', update, onFinish })

      expect(startViewTransition).toHaveBeenCalledTimes(1)
      expect(update).toHaveBeenCalledTimes(1)
      expect(dataset.vtKind).toBe('push')
      expect(dataset.vtDir).toBe('forward')

      resolveFinished()
      await new Promise((r) => setTimeout(r, 0))
      expect(dataset.vtKind).toBeUndefined()
      expect(dataset.vtDir).toBeUndefined()
      expect(onFinish).toHaveBeenCalledTimes(1)
    })

    it('连续触发转场时旧 finished 回调不会清理新转场状态', async () => {
      const dataset: Record<string, string | undefined> = {}
      let resolveFirst!: () => void
      let resolveSecond!: () => void
      const firstFinished = new Promise<void>((res) => {
        resolveFirst = res
      })
      const secondFinished = new Promise<void>((res) => {
        resolveSecond = res
      })

      let callIdx = 0
      const startViewTransition = vi.fn((cb: () => void) => {
        cb()
        callIdx += 1
        return {
          ready: Promise.resolve(),
          updateCallbackDone: Promise.resolve(),
          finished: callIdx === 1 ? firstFinished : secondFinished
        }
      })

      vi.stubGlobal('window', {
        matchMedia: vi.fn().mockReturnValue({ matches: false })
      })
      vi.stubGlobal('document', {
        documentElement: { dataset },
        querySelector: vi.fn().mockReturnValue(null),
        startViewTransition
      })

      const firstFinish = vi.fn()
      const secondFinish = vi.fn()

      runViewTransition({ kind: 'push', update: () => {}, onFinish: firstFinish })
      runViewTransition({ kind: 'pop', update: () => {}, onFinish: secondFinish })

      expect(dataset.vtKind).toBe('pop')

      resolveFirst()
      await new Promise((r) => setTimeout(r, 0))
      expect(dataset.vtKind).toBe('pop')
      expect(firstFinish).not.toHaveBeenCalled()

      resolveSecond()
      await new Promise((r) => setTimeout(r, 0))
      expect(dataset.vtKind).toBeUndefined()
      expect(secondFinish).toHaveBeenCalledTimes(1)
    })
  })

  describe('runCircularThemeTransition', () => {
    it('无 DOM 或降级环境直接执行 update', () => {
      const update = vi.fn()
      runCircularThemeTransition({ update })
      expect(update).toHaveBeenCalledTimes(1)
    })
  })
})
