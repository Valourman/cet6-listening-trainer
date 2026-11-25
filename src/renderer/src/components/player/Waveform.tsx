import { useEffect, useRef, useState } from 'react'
import WaveSurfer from 'wavesurfer.js'
import RegionsPlugin from 'wavesurfer.js/plugins/regions'
import type { PeaksPayload } from '@shared/types/domain'
import { playerEngine } from '../../lib/player-engine'
import { usePlayerStore } from '../../stores/player.store'
import { cn } from '../../lib/cn'

const WAVE_COLOR = '#cbd5e1'
const PROGRESS_COLOR = '#2563eb'
const LOOP_REGION_ID = 'ab-loop'
/** 状态回写节流：10Hz 足够进度条和歌词高亮，再高就是白烧 CPU */
const TICK_INTERVAL_MS = 100

/**
 * 从库里读出来的 peaks 可能是三种形态，全部在这里收敛成「一串 0–1 的桶值」：
 * 1. number[]                      —— 扁平数组（当前 DB 里的约定）
 * 2. { rms, max, peaks }           —— 中间产物 JSON 原样落库
 * 3. 其它/损坏                     —— 返回 null，让 wavesurfer 自己解码
 *
 * 有 rms 时优先用 rms：实测 max 有 27% 的桶顶到 1.0，画出来是一块实心方块。
 */
function pickPeakSeries(raw: unknown): number[] | null {
  if (!raw) return null

  if (Array.isArray(raw)) {
    const series = raw.filter((v): v is number => typeof v === 'number')
    return series.length > 0 ? series : null
  }

  if (typeof raw === 'object') {
    const holder = raw as Record<string, unknown>
    for (const key of ['rms', 'peaks', 'max']) {
      const series = holder[key]
      if (Array.isArray(series) && series.length > 0) {
        const numbers = series.filter((v): v is number => typeof v === 'number')
        if (numbers.length > 0) return numbers
      }
    }
  }

  return null
}

type Phase = 'loading' | 'ready' | 'error'

interface WaveformProps {
  /** cet6-audio:// 协议地址 */
  url: string
  /** audio_assets.peaks 原文，结构不确定，交给 pickPeakSeries 判断 */
  peaks: PeaksPayload | number[] | null
  /** 已知时长（毫秒），有 peaks 缓存时可以不解码直接出图 */
  knownDurationMs: number
  /** 是否允许波形交互拖拽点击，模考中为 false */
  interact?: boolean
  /** 是否禁用置灰整个波形区域（如模考音频播完后） */
  disabled?: boolean
  onError: (message: string) => void
  onFinish?: () => void
  onReady?: () => void
}

export default function Waveform({
  url,
  peaks,
  knownDurationMs,
  interact = true,
  disabled = false,
  onError,
  onFinish,
  onReady
}: WaveformProps): React.JSX.Element {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const wsRef = useRef<WaveSurfer | null>(null)
  const regionsRef = useRef<ReturnType<typeof RegionsPlugin.create> | null>(null)
  const onFinishRef = useRef(onFinish)
  const onReadyRef = useRef(onReady)
  const onErrorRef = useRef(onError)
  onFinishRef.current = onFinish
  onReadyRef.current = onReady
  onErrorRef.current = onError

  const [phase, setPhase] = useState<Phase>('loading')
  const [percent, setPercent] = useState(0)

  const loopRegion = usePlayerStore((s) => s.loopRegion)

  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    setPhase('loading')
    setPercent(0)

    const peakSeries = pickPeakSeries(peaks)
    const regions = RegionsPlugin.create()
    regionsRef.current = regions

    const ws = WaveSurfer.create({
      container,
      url,
      height: 76,
      waveColor: WAVE_COLOR,
      progressColor: PROGRESS_COLOR,
      cursorColor: PROGRESS_COLOR,
      cursorWidth: 2,
      // 5px 一节：800 个峰值塞进 640px 会糊成实心条码，拉开才有包络感
      barWidth: 3,
      barGap: 2,
      barRadius: 1.5,
      // 关掉自动归一化，安静段就该看起来安静
      normalize: false,
      interact,
      // 有缓存就先把图渲出来，省掉整段解码的等待
      ...(peakSeries ? { peaks: [peakSeries] } : {}),
      ...(peakSeries && knownDurationMs > 0 ? { duration: knownDurationMs / 1000 } : {}),
      plugins: [regions]
    })

    wsRef.current = ws
    playerEngine.attach(ws)

    const offLoading = ws.on('loading', (value) => setPercent(Math.round(value)))

    const offReady = ws.on('ready', (duration) => {
      setPhase('ready')
      setPercent(100)
      usePlayerStore.getState().setDurationMs(duration * 1000)
      // 倍速可能在 ready 之前就设过，这里补一次，保证换卷后初次播放就是目标速率
      playerEngine.setRate(usePlayerStore.getState().rate)
      onReadyRef.current?.()
    })

    const offPlay = ws.on('play', () => usePlayerStore.getState().setPlaying(true))
    const offPause = ws.on('pause', () => usePlayerStore.getState().setPlaying(false))

    const offFinish = ws.on('finish', () => {
      usePlayerStore.getState().setPlaying(false)
      // A-B 区间的 B 点正好落在音频结尾时不会触发 region-out，这里兜一次底
      const loop = usePlayerStore.getState().loopRegion
      if (loop) {
        ws.setTime(loop.startMs / 1000)
        void ws.play().catch((error: unknown) => {
          console.error('[player] A-B 循环重播失败：', error)
        })
        return
      }
      onFinishRef.current?.()
    })

    let lastTick = 0
    const syncTime = (seconds: number): void => {
      const now = performance.now()
      if (now - lastTick < TICK_INTERVAL_MS) return
      lastTick = now
      usePlayerStore.getState().setCurrentTimeMs(seconds * 1000)
    }
    const offTime = ws.on('timeupdate', syncTime)
    const offSeek = ws.on('seeking', (seconds) => {
      lastTick = 0
      usePlayerStore.getState().setCurrentTimeMs(seconds * 1000)
    })

    // 循环靠 region-out 事件驱动，不用定时器：定时器会和音频时钟累积漂移
    const offRegionOut = regions.on('region-out', (region) => {
      if (region.id !== LOOP_REGION_ID) return
      ws.setTime(region.start)
    })

    // 拖拽 region 边界后把结果写回 store，保证 UI 和波形一致
    const offRegionUpdated = regions.on('region-updated', (region) => {
      if (region.id !== LOOP_REGION_ID) return
      const store = usePlayerStore.getState()
      const startMs = Math.round(region.start * 1000)
      const endMs = Math.round(region.end * 1000)
      if (store.loopRegion?.startMs === startMs && store.loopRegion?.endMs === endMs) return
      store.setLoop(startMs, endMs)
    })

    const offError = ws.on('error', (error) => {
      setPhase('error')
      onErrorRef.current(error.message || '音频加载失败')
    })

    return () => {
      offLoading()
      offReady()
      offPlay()
      offPause()
      offFinish()
      offTime()
      offSeek()
      offRegionOut()
      offRegionUpdated()
      offError()
      playerEngine.detach(ws)
      wsRef.current = null
      regionsRef.current = null
      ws.destroy()
      usePlayerStore.getState().setPlaying(false)
    }
    // 波形实例的生命周期只跟音频地址绑定，peaks / 时长在换卷时一起变
  }, [url])

  // 动态同步 interact 状态，避免在模考与非模考切换或播完后仍可拖动
  useEffect(() => {
    wsRef.current?.setOptions({ interact })
  }, [interact])

  // A-B 区间与波形上的 region 双向同步
  useEffect(() => {
    const regions = regionsRef.current
    if (!regions || phase !== 'ready') return

    const existing = regions.getRegions().find((r) => r.id === LOOP_REGION_ID)

    if (!loopRegion) {
      existing?.remove()
      return
    }

    if (existing) {
      const start = loopRegion.startMs / 1000
      const end = loopRegion.endMs / 1000
      // 容差内不重设，否则拖拽过程中会被自己写回的值打断
      if (Math.abs(existing.start - start) > 0.01 || Math.abs(existing.end - end) > 0.01) {
        existing.setOptions({ start, end })
      }
      return
    }

    regions.addRegion(regionParams(loopRegion.startMs, loopRegion.endMs))
  }, [loopRegion, phase])

  return (
    <div
      className={cn(
        'relative transition-opacity duration-200',
        disabled && 'pointer-events-none opacity-40 grayscale',
        !interact && 'select-none'
      )}
    >
      <div
        ref={containerRef}
        className={cn(
          'min-h-20 w-full overflow-hidden rounded-ctl bg-surface-sunken',
          phase === 'error' && 'opacity-30',
          !interact && 'cursor-default'
        )}
      />

      {phase === 'loading' && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 rounded-ctl bg-surface-sunken/90">
          <div className="text-[12px] text-ink-3">
            正在解析音频波形{percent > 0 ? ` ${percent}%` : '…'}
          </div>
          <div className="h-1 w-40 overflow-hidden rounded-full bg-line-strong">
            <div
              className="h-full rounded-full bg-brand-500 transition-[width] duration-150"
              style={{ width: `${Math.max(percent, 6)}%` }}
            />
          </div>
        </div>
      )}
    </div>
  )
}

function regionParams(
  startMs: number,
  endMs: number
): {
  id: string
  start: number
  end: number
  color: string
  drag: boolean
  resize: boolean
  minLength: number
} {
  return {
    id: LOOP_REGION_ID,
    start: startMs / 1000,
    end: endMs / 1000,
    color: 'rgba(74, 108, 247, 0.16)',
    drag: true,
    resize: true,
    minLength: 0.5
  }
}
