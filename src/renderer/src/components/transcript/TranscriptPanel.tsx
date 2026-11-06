import { useEffect, useMemo, useRef } from 'react'
import type { SectionGroup, TranscriptLine } from '@shared/types/domain'
import { usePlayerStore } from '../../stores/player.store'
import { pickActiveSentenceId } from './pickActiveSentence'

/** 用户手动滚动后，自动滚动让位多久（毫秒） */
const USER_SCROLL_PAUSE_MS = 3000

interface TranscriptPanelProps {
  sections: SectionGroup[]
  /** 点句子时的跳转回调，参数是句子起点（毫秒） */
  onSeek: (ms: number) => void
}

/**
 * 逐句听力原文面板：像歌词一样跟着音频走。
 *
 * 性能关键点：本组件**不订阅** `currentTimeMs`，只订阅「当前句 id」。
 * 选择器返回原始值，Zustand 用 Object.is 比较，时间推进时返回值不变就不会重渲染，
 * 实际重渲染频率 ≈ 句子切换频率（约每 5 秒一次），而不是每秒 10 次。
 */
export default function TranscriptPanel({
  sections,
  onSeek
}: TranscriptPanelProps): React.JSX.Element {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const pauseAutoScrollUntil = useRef(0)

  // 二分查找要求数组按 startMs 升序，而 seq 顺序不保证等于时间顺序，这里统一排序。
  // 显示仍按 Section + seq 的原始顺序，两套顺序互不干扰。
  const sorted = useMemo<TranscriptLine[]>(() => {
    const all = sections.flatMap((section) => section.transcripts)
    return all.slice().sort((a, b) => a.startMs - b.startMs)
  }, [sections])

  const interpolatedCount = useMemo(
    () => sorted.reduce((count, line) => (line.aligned === 0 ? count + 1 : count), 0),
    [sorted]
  )

  const activeId = usePlayerStore((state) => pickActiveSentenceId(state.currentTimeMs, sorted))

  // 换卷：滚动位置和「暂停自动滚动」都归零
  useEffect(() => {
    pauseAutoScrollUntil.current = 0
    containerRef.current?.scrollTo({ top: 0 })
  }, [sorted])

  // 用户手动滚动（滚轮 / 触屏 / 拖滚动条）时暂停自动滚动，否则想回看会被拽走
  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    const pauseAutoScroll = (): void => {
      pauseAutoScrollUntil.current = Date.now() + USER_SCROLL_PAUSE_MS
    }
    // 只有 pointerdown 落在容器本身（滚动条）时才算手动滚动，
    // 点句子时的 pointerdown 目标是行内的 button，不该触发暂停
    const onPointerDown = (event: PointerEvent): void => {
      if (event.target === container) pauseAutoScroll()
    }

    container.addEventListener('wheel', pauseAutoScroll, { passive: true })
    container.addEventListener('touchmove', pauseAutoScroll, { passive: true })
    container.addEventListener('pointerdown', onPointerDown, { passive: true })

    return () => {
      container.removeEventListener('wheel', pauseAutoScroll)
      container.removeEventListener('touchmove', pauseAutoScroll)
      container.removeEventListener('pointerdown', onPointerDown)
    }
  }, [])

  // 当前句变了才滚动。不用 scrollIntoView：它会连带滚动外层 main，
  // 播放器会被顶出视口，所以只在容器内部按「行中心对齐容器中心」调 scrollTop。
  // 目标位置用「行相对滚动内容的偏移」算，而不是 currentScrollTop + delta：
  // 这样重复调用算出的目标一致，不会在平滑滚动动画中途叠加出过冲。
  useEffect(() => {
    if (activeId === null) return
    if (Date.now() < pauseAutoScrollUntil.current) return

    const container = containerRef.current
    if (!container) return
    const row = container.querySelector<HTMLElement>('[aria-current="true"]')
    if (!row) return

    const containerRect = container.getBoundingClientRect()
    const rowRect = row.getBoundingClientRect()
    const rowTopInContent = rowRect.top - containerRect.top + container.scrollTop
    const target = rowTopInContent + rowRect.height / 2 - container.clientHeight / 2
    if (Math.abs(target - container.scrollTop) < 4) return

    // 窗口最小化/被遮挡时 Chromium 会暂停动画帧，smooth 滚动永远走不完，
    // 这时退化成瞬时跳转，保证用户切回来看到的是正确位置
    container.scrollTo({
      top: target,
      behavior: document.visibilityState === 'visible' ? 'smooth' : 'auto'
    })
  }, [activeId])

  return (
    <section className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="flex shrink-0 items-baseline justify-between gap-2 border-b border-slate-100 px-4 py-3">
        <h2 className="text-sm font-semibold text-slate-800">听力原文</h2>
        <span className="text-[11px] text-slate-400">
          {sorted.length > 0 ? `共 ${sorted.length} 句 · 点击任意句跳转` : '暂无原文'}
        </span>
      </div>

      <div
        ref={containerRef}
        className="max-h-[420px] min-h-[120px] overflow-y-auto overscroll-contain px-1 py-2"
      >
        {sorted.length === 0 ? (
          <div className="px-3 py-12 text-center">
            <p className="text-sm text-slate-500">本套暂无听力原文</p>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
              逐句时间轴尚未回填，播放与作答不受影响
            </p>
          </div>
        ) : (
          sections.map((section) =>
            section.transcripts.length === 0 ? null : (
              <div key={section.code} className="mb-1 last:mb-0">
                <div className="sticky top-0 z-10 flex items-center gap-2 bg-white px-2 py-1.5">
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-600">
                    {section.code}
                  </span>
                  <h3 className="text-[11px] font-semibold tracking-wide text-slate-500">
                    {section.title}
                  </h3>
                  <span className="text-[11px] text-slate-300">
                    {section.transcripts.length} 句
                  </span>
                </div>

                <ul className="space-y-2">
                  {section.transcripts.map((line) => {
                    const active = line.id === activeId
                    const interpolated = line.aligned === 0
                    return (
                      <li key={line.id}>
                        <button
                          type="button"
                          onClick={() => onSeek(line.startMs)}
                          title={interpolated ? '时间戳为插值，仅供参考' : undefined}
                          aria-current={active ? 'true' : undefined}
                          className={`flex w-full items-start gap-2 border-l-[3px] py-1 pr-2 pl-2 text-left transition-colors ${
                            active
                              ? 'border-brand-500 bg-brand-50'
                              : 'border-transparent hover:bg-slate-50'
                          }`}
                        >
                          {line.speaker && (
                            <span
                              className={`mt-[3px] shrink-0 font-mono text-[11px] font-bold ${
                                active ? 'text-brand-500' : 'text-slate-400'
                              }`}
                            >
                              {line.speaker}
                            </span>
                          )}
                          <span
                            className={`selectable text-[15px] leading-relaxed ${
                              active ? 'text-slate-900' : 'text-slate-600'
                            }`}
                          >
                            {line.textEn}
                          </span>
                          {interpolated && (
                            <span
                              aria-hidden="true"
                              className="mt-px shrink-0 text-xs text-slate-300"
                            >
                              ·
                            </span>
                          )}
                        </button>
                      </li>
                    )
                  })}
                </ul>
              </div>
            )
          )
        )}
      </div>

      {interpolatedCount > 0 && (
        <div className="shrink-0 border-t border-slate-100 px-4 py-2 text-[11px] text-slate-400">
          <span className="mr-1 text-slate-300">·</span>
          {interpolatedCount} 句时间戳为插值，仅供参考，不参与高亮
        </div>
      )}
    </section>
  )
}
