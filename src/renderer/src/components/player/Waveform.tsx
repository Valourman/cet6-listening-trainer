import { useEffect, useMemo, useRef, useState } from 'react'
import WaveSurfer from 'wavesurfer.js'
import RegionsPlugin from 'wavesurfer.js/plugins/regions'
import type { PeaksPayload, TranscriptLine } from '@shared/types/domain'
import { observeThemeScope, resolveCssToken } from '../../lib/css-color'
import { playerEngine } from '../../lib/player-engine'
import { MIN_LOOP_MS, usePlayerStore } from '../../stores/player.store'
import { pickActiveSentenceId } from '../transcript/pickActiveSentence'
import { Skeleton } from '../ui'
import { cn } from '../../lib/cn'

const LOOP_REGION_ID = 'ab-loop'
const ACTIVE_SENTENCE_REGION_ID = 'active-sentence'
/** 状态回写节流：10Hz 足够进度条和歌词高亮，再高就是白烧 CPU */
const TICK_INTERVAL_MS = 100

interface WaveformPalette {
  waveColor: string
  progressColor: string
  cursorColor: string
  loopRegionColor: string
  activeSentenceColor: string
  activeSentenceLineColor: string
}

function readWaveformPalette(scopeEl: Element): WaveformPalette {
  const waveColor = resolveCssToken('--color-wave-unplayed', scopeEl)
  const progressColor = resolveCssToken('--color-wave-played', scopeEl)
  const cursorColor = resolveCssToken('--color-wave-active', scopeEl)
  const loopRegionColor = resolveCssToken('--color-wave-active', scopeEl, 0.16)
  const activeSentenceColor = resolveCssToken('--color-wave-active', scopeEl, 0.14)
  const activeSentenceLineColor = resolveCssToken('--color-wave-active', scopeEl)
  return {
    waveColor,
    progressColor,
    cursorColor,
    loopRegionColor,
    activeSentenceColor,
    activeSentenceLineColor
  }
}

function styleActiveSentenceRegion(
  region: { element?: HTMLElement | null },
  lineColor: string
): void {
  const el = region.element
  if (!el) return
  el.style.borderTop = `2px solid ${lineColor}`
  el.style.pointerEvents = 'none'
}

/**
 * 从库里读出来的 peaks 可能是三种形态，全部在这里收敛成「一串 0–1 的桶值」：
 * 1. number[]                      —— 扁平数组（当前 DB 里的约定）
 * 2. { rms, max, peaks }           —— 中间产物 JSON 原样落库
 * 3. 其它/损坏                     —— 返回 null，让 wavesurfer 自己解码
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
  /** 可选逐句时间轴：仅用于订阅当前句 id 与绘制当前句高亮区段（向后兼容 DrillPage） */
  sentences?: readonly TranscriptLine[]
  /** 是否在波形上显示当前句高亮区段（模考传 false，练习态传 true） */
  showActiveSentence?: boolean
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
  sentences,
  showActiveSentence = false,
  onError,
  onFinish,
  onReady
}: WaveformProps): React.JSX.Element {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const wsRef = useRef<WaveSurfer | null>(null)
  const regionsRef = useRef<ReturnType<typeof RegionsPlugin.create> | null>(null)
  const paletteRef = useRef<WaveformPalette | null>(null)
  const onFinishRef = useRef(onFinish)
  const onReadyRef = useRef(onReady)
  const onErrorRef = useRef(onError)
  const initialPeaksRef = useRef(peaks)
  const initialKnownDurationMsRef = useRef(knownDurationMs)
  const initialInteractRef = useRef(interact)
  onFinishRef.current = onFinish
  onReadyRef.current = onReady
  onErrorRef.current = onError
  initialPeaksRef.current = peaks
  initialKnownDurationMsRef.current = knownDurationMs
  initialInteractRef.current = interact

  const [phase, setPhase] = useState<Phase>('loading')
  const [percent, setPercent] = useState(0)

  const sortedSentences = useMemo<TranscriptLine[]>(() => {
    if (!sentences || sentences.length === 0) return []
    return sentences.slice().sort((a, b) => a.startMs - b.startMs)
  }, [sentences])

  const sentenceMap = useMemo(() => {
    const map = new Map<number, TranscriptLine>()
    for (const line of sortedSentences) {
      map.set(line.id, line)
    }
    return map
  }, [sortedSentences])

  const loopRegion = usePlayerStore((s) => s.loopRegion)
  // 性能红线：严禁订阅 currentTimeMs，仅订阅当前句 id（句切换时才重渲染）
  const activeSentenceId = usePlayerStore((s) =>
    showActiveSentence && sortedSentences.length > 0
      ? pickActiveSentenceId(s.currentTimeMs, sortedSentences)
      : null
  )

  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    let destroyed = false

    setPhase('loading')
    setPercent(0)

    const initialPalette = readWaveformPalette(container)
    paletteRef.current = initialPalette

    const peakSeries = pickPeakSeries(initialPeaksRef.current)
    const initialKnownDurationMs = initialKnownDurationMsRef.current
    const initialInteract = initialInteractRef.current
    const regions = RegionsPlugin.create()
    regionsRef.current = regions

    const ws = WaveSurfer.create({
      container,
      url,
      height: 76,
      waveColor: initialPalette.waveColor,
      progressColor: initialPalette.progressColor,
      cursorColor: initialPalette.cursorColor,
      cursorWidth: 2,
      // 5px 一节：800 个峰值塞进 640px 会糊成实心条码，拉开才有包络感
      barWidth: 3,
      barGap: 2,
      barRadius: 1.5,
      // 关掉自动归一化，安静段就该看起来安静
      normalize: false,
      interact: initialInteract,
      // 有缓存就先把图渲出来，省掉整段解码的等待
      ...(peakSeries ? { peaks: [peakSeries] } : {}),
      ...(peakSeries && initialKnownDurationMs > 0
        ? { duration: initialKnownDurationMs / 1000 }
        : {}),
      plugins: [regions]
    })

    wsRef.current = ws
    playerEngine.attach(ws)

    const offLoading = ws.on('loading', (value) => {
      if (destroyed) return
      setPercent(Math.round(value))
    })

    const offReady = ws.on('ready', (duration) => {
      if (destroyed) return
      setPhase('ready')
      setPercent(100)
      usePlayerStore.getState().setDurationMs(duration * 1000)
      playerEngine.setRate(usePlayerStore.getState().rate)
      onReadyRef.current?.()
    })

    const offPlay = ws.on('play', () => {
      if (destroyed) return
      usePlayerStore.getState().setPlaying(true)
    })
    const offPause = ws.on('pause', () => {
      if (destroyed) return
      usePlayerStore.getState().setPlaying(false)
    })

    const offFinish = ws.on('finish', () => {
      if (destroyed) return
      usePlayerStore.getState().setPlaying(false)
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
      if (destroyed) return
      const now = performance.now()
      if (now - lastTick < TICK_INTERVAL_MS) return
      lastTick = now
      usePlayerStore.getState().setCurrentTimeMs(seconds * 1000)
    }
    const offTime = ws.on('timeupdate', syncTime)
    const offSeek = ws.on('seeking', (seconds) => {
      if (destroyed) return
      lastTick = 0
      usePlayerStore.getState().setCurrentTimeMs(seconds * 1000)
    })

    let pendingLoopSeek = false
    let loopReentering = false

    const offRegionOut = regions.on('region-out', (region) => {
      if (destroyed || loopReentering || region.id !== LOOP_REGION_ID) return
      if (!regions.getRegions().includes(region)) return
      const loop = usePlayerStore.getState().loopRegion
      if (!loop) return
      if (
        Math.abs(region.start - loop.startMs / 1000) > 0.05 ||
        Math.abs(region.end - loop.endMs / 1000) > 0.05
      ) {
        return
      }
      if (pendingLoopSeek) return
      pendingLoopSeek = true
      // 在 RegionsPlugin 的 timeupdate 回调栈外再调度 setTime，防止同步重入触发无限递归
      queueMicrotask(() => {
        pendingLoopSeek = false
        if (destroyed || wsRef.current !== ws || regionsRef.current !== regions) return
        if (!regions.getRegions().includes(region)) return
        const currentLoop = usePlayerStore.getState().loopRegion
        if (!currentLoop) return
        if (
          Math.abs(region.start - currentLoop.startMs / 1000) > 0.05 ||
          Math.abs(region.end - currentLoop.endMs / 1000) > 0.05
        ) {
          return
        }
        loopReentering = true
        try {
          ws.setTime(currentLoop.startMs / 1000)
        } finally {
          loopReentering = false
        }
      })
    })

    const offRegionUpdated = regions.on('region-updated', (region) => {
      if (destroyed || region.id !== LOOP_REGION_ID) return
      const minSec = MIN_LOOP_MS / 1000
      let startMs = Math.round(region.start * 1000)
      let endMs = Math.round(region.end * 1000)
      if (endMs - startMs < MIN_LOOP_MS) {
        const durationSec = ws.getDuration()
        let clampedStart = region.start
        let clampedEnd = clampedStart + minSec
        if (durationSec > minSec && clampedEnd > durationSec) {
          clampedEnd = durationSec
          clampedStart = Math.max(0, clampedEnd - minSec)
        }
        region.setOptions({ start: clampedStart, end: clampedEnd })
        startMs = Math.round(clampedStart * 1000)
        endMs = Math.max(startMs + MIN_LOOP_MS, Math.round(clampedEnd * 1000))
      }
      const store = usePlayerStore.getState()
      if (store.loopRegion?.startMs === startMs && store.loopRegion?.endMs === endMs) return
      store.setLoop(startMs, endMs)
    })

    const offError = ws.on('error', (error) => {
      if (destroyed) return
      setPhase('error')
      onErrorRef.current(error.message || '音频加载失败')
    })

    return () => {
      destroyed = true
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
  }, [url])

  // 监听主题或 Studio 暗场变更，实时通过 ws.setOptions / region.setOptions 刷新画布，零音频中断、零重渲染
  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    const syncThemePalette = (): void => {
      const next = readWaveformPalette(container)
      const prev = paletteRef.current
      if (
        prev &&
        prev.waveColor === next.waveColor &&
        prev.progressColor === next.progressColor &&
        prev.cursorColor === next.cursorColor &&
        prev.loopRegionColor === next.loopRegionColor &&
        prev.activeSentenceColor === next.activeSentenceColor &&
        prev.activeSentenceLineColor === next.activeSentenceLineColor
      ) {
        return
      }
      paletteRef.current = next
      wsRef.current?.setOptions({
        waveColor: next.waveColor,
        progressColor: next.progressColor,
        cursorColor: next.cursorColor
      })
      regionsRef.current?.getRegions().forEach((r) => {
        if (r.id === LOOP_REGION_ID) {
          r.setOptions({ color: next.loopRegionColor })
        } else if (r.id === ACTIVE_SENTENCE_REGION_ID) {
          r.setOptions({ color: next.activeSentenceColor })
          styleActiveSentenceRegion(r, next.activeSentenceLineColor)
        }
      })
    }

    return observeThemeScope(container, syncThemePalette)
  }, [])

  // 动态同步 interact 状态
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
      if (Math.abs(existing.start - start) > 0.01 || Math.abs(existing.end - end) > 0.01) {
        existing.setOptions({ start, end })
      }
      return
    }

    const regionColor =
      paletteRef.current?.loopRegionColor ??
      (containerRef.current
        ? readWaveformPalette(containerRef.current).loopRegionColor
        : resolveCssToken('--color-wave-active', null, 0.16))

    regions.addRegion(regionParams(loopRegion.startMs, loopRegion.endMs, regionColor))
  }, [loopRegion, phase])

  // 当前句高亮区段同步（只读 Region，随句 id 与主题实时更新）
  useEffect(() => {
    const regions = regionsRef.current
    if (!regions || phase !== 'ready') return

    const existing = regions.getRegions().find((r) => r.id === ACTIVE_SENTENCE_REGION_ID)
    const activeLine =
      showActiveSentence && activeSentenceId !== null
        ? sentenceMap.get(activeSentenceId) ?? null
        : null

    if (!activeLine || activeLine.endMs <= activeLine.startMs) {
      existing?.remove()
      return
    }

    const start = activeLine.startMs / 1000
    const end = activeLine.endMs / 1000
    const palette =
      paletteRef.current ??
      (containerRef.current ? readWaveformPalette(containerRef.current) : null)
    const color =
      palette?.activeSentenceColor ?? resolveCssToken('--color-wave-active', null, 0.14)
    const lineColor =
      palette?.activeSentenceLineColor ?? resolveCssToken('--color-wave-active', null)

    if (existing) {
      if (Math.abs(existing.start - start) > 0.01 || Math.abs(existing.end - end) > 0.01) {
        existing.setOptions({ start, end })
      }
      styleActiveSentenceRegion(existing, lineColor)
      return
    }

    const added = regions.addRegion({
      id: ACTIVE_SENTENCE_REGION_ID,
      start,
      end,
      color,
      drag: false,
      resize: false
    })
    styleActiveSentenceRegion(added, lineColor)
  }, [activeSentenceId, showActiveSentence, phase, sentenceMap])

  const activeLine = activeSentenceId !== null ? sentenceMap.get(activeSentenceId) ?? null : null
  const metaStatus = !interact
    ? 'MOCK STREAM · LOCKED'
    : activeLine
      ? `SENTENCE #${activeLine.seq}`
      : sortedSentences.length > 0
        ? 'READY · SENTENCE SYNC'
        : 'AUDIO WAVEFORM'

  return (
    <div
      className={cn(
        'relative transition-opacity duration-200',
        disabled && 'pointer-events-none opacity-40 grayscale',
        !interact && 'select-none'
      )}
    >
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 font-mono text-caption text-ink-3">
        <span className="flex items-center gap-1.5 tnum">
          <span
            aria-hidden="true"
            className={cn(
              'h-1.5 w-1.5 rounded-full',
              activeLine ? 'bg-accent' : 'bg-line-strong'
            )}
          />
          {metaStatus}
        </span>

        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="h-1 w-2.5 rounded-xs bg-wave-played" />
            <span>已播</span>
          </span>
          {showActiveSentence && (
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="h-1 w-2.5 rounded-xs bg-wave-active" />
              <span>当前句</span>
            </span>
          )}
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="h-1 w-2.5 rounded-xs bg-wave-unplayed" />
            <span>未播</span>
          </span>
        </div>
      </div>

      <div className="relative rounded-ctl border border-line bg-surface-sunken px-3 py-2">
        <div
          ref={containerRef}
          className={cn(
            'min-h-20 w-full overflow-hidden',
            phase === 'error' && 'opacity-30',
            !interact && 'cursor-default'
          )}
        />

        {phase === 'loading' && (
          <div className="absolute inset-0 flex flex-col justify-center gap-2 rounded-ctl bg-surface-sunken/95 px-3 py-2">
            <Skeleton variant="waveform" className="h-14 border-0 bg-transparent px-0 py-0" />
            <div className="flex items-center justify-between gap-3">
              <span className="font-mono text-caption text-ink-3 tnum">
                正在解析音频波形{percent > 0 ? ` · ${percent}%` : '…'}
              </span>
              <div className="h-1 w-32 overflow-hidden rounded-pill bg-line-strong">
                <div
                  className="h-full rounded-pill bg-accent transition-[width] duration-150"
                  style={{ width: `${Math.max(percent, 6)}%` }}
                />
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

function regionParams(
  startMs: number,
  endMs: number,
  color: string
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
    color,
    drag: true,
    resize: true,
    minLength: 0.5
  }
}
