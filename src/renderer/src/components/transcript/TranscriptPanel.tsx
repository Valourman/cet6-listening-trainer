import { useEffect, useMemo, useRef, useState } from 'react'
import type { SectionCode, SectionGroup, TranscriptLine } from '@shared/types/domain'
import { MIN_LOOP_MS, usePlayerStore } from '../../stores/player.store'
import { useSettingsStore } from '../../stores/settings.store'
import { playerEngine } from '../../lib/player-engine'
import { pickActiveSentenceId } from './pickActiveSentence'
import { Badge, Button, Card } from '../ui'
import { cn } from '../../lib/cn'
import WordLookupPopover from '../vocab/WordLookupPopover'
import AiTranscriptAnalysis from '../ai/AiTranscriptAnalysis'
import DictationRow from './DictationRow'
import DictationSectionSummary from './DictationSectionSummary'
import { diffDictation, type DictationResult } from '../../lib/dictation'
import SpeakerBadge from './SpeakerBadge'
import { resolveSpeaker } from './speaker'

/** 用户手动滚动后，自动滚动让位多久（毫秒） */
const USER_SCROLL_PAUSE_MS = 3000

/**
 * 考试说明句：每套开头都有 5–7 句（"College English Test, Band 6…"、"In this section…"、
 * "Then mark the corresponding letter…"）。音频里确实有，但作为「原文」价值为零，
 * 全展开会让用户第一眼看到一屏废话，所以默认折叠成一行。
 *
 * 刻意不匹配 "Questions 1 to 4 are based on…" 和 "Conversation 1"——
 * 那是有效结构提示，折掉反而看不懂。
 */
const INSTRUCTION_RE =
  /^(College English Test|Part\s+(?:\d|I{1,3})\b|Section\s+[A-C]\b|Directions\b|In this section|At the end of each|Both the conversation|After you hear|Then mark|The recordings will be played|You will hear)/i

function isInstruction(text: string): boolean {
  return INSTRUCTION_RE.test(text.trim())
}

/** 每个 Section 开头连续说明句的条数 */
function countLeadingInstructions(lines: TranscriptLine[]): number {
  let count = 0
  for (const line of lines) {
    if (!isInstruction(line.textEn)) break
    count += 1
  }
  return count
}

interface TranscriptPanelProps {
  paperId?: number
  sections: SectionGroup[]
  /** 点句子时的跳转回调，参数是句子起点（毫秒） */
  onSeek: (ms: number) => void
  onOpenSettings?: () => void
  /** 是否强制隐藏听力原文（模考期间锁定隐藏） */
  forceHideTranscript?: boolean
}

/**
 * 逐句听力原文面板：像歌词一样跟着音频走。
 *
 * 性能关键点：本组件**不订阅** `currentTimeMs`，只订阅「当前句 id」。
 * 选择器返回原始值，Zustand 用 Object.is 比较，时间推进时返回值不变就不会重渲染，
 * 实际重渲染频率 ≈ 句子切换频率（约每 5 秒一次），而不是每秒 10 次。
 */
export default function TranscriptPanel({
  paperId,
  sections,
  onSeek,
  onOpenSettings,
  forceHideTranscript = false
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

  const globalHideTranscript = useSettingsStore((state) => state.hideTranscript)
  const [temporaryShow, setTemporaryShow] = useState(false)
  const isHidden = forceHideTranscript || (globalHideTranscript && !temporaryShow)

  /** 用户手动展开过的 Section */
  const [revealed, setRevealed] = useState<Set<string>>(() => new Set())
  /** 因播放进入说明段而自动展开的 Section：只加不减，否则播放到正文时突然收起，内容会跳 */
  const [autoRevealed, setAutoRevealed] = useState<Set<string>>(() => new Set())
  /** 当前展开 AI 精讲的 Section（组件内自持，无全局状态） */
  const [activeAiSection, setActiveAiSection] = useState<SectionCode | null>(null)
  /** 划词取词悬浮窗 */
  const [lookupTarget, setLookupTarget] = useState<{
    word: string
    x: number
    y: number
  } | null>(null)

  /** 逐句听写模式 */
  const [dictationMode, setDictationMode] = useState(false)
  const [dictationInputs, setDictationInputs] = useState<Record<number, string>>({})
  const [dictationResults, setDictationResults] = useState<Record<number, DictationResult>>({})
  const [focusedDictationId, setFocusedDictationId] = useState<number | null>(null)
  const [dismissedSummaries, setDismissedSummaries] = useState<Set<string>>(() => new Set())

  // 换卷：滚动位置、暂停自动滚动、展开状态与听写/取词状态都归零
  useEffect(() => {
    pauseAutoScrollUntil.current = 0
    setRevealed(new Set())
    setAutoRevealed(new Set())
    setTemporaryShow(false)
    setActiveAiSection(null)
    setDictationMode(false)
    setLookupTarget(null)
    setDictationInputs({})
    setDictationResults({})
    setFocusedDictationId(null)
    setDismissedSummaries(new Set())
    containerRef.current?.scrollTo({ top: 0 })
  }, [sorted])

  // 全真模考锁定期间强制关闭听写模式、AI 精讲与划词弹窗，杜绝绕过原文锁定
  useEffect(() => {
    if (!forceHideTranscript) return
    setDictationMode(false)
    setActiveAiSection(null)
    setLookupTarget(null)
    setFocusedDictationId(null)
  }, [forceHideTranscript])

  const sectionByLineId = useMemo(() => {
    const map = new Map<number, string>()
    for (const section of sections) {
      for (const line of section.transcripts) {
        map.set(line.id, section.code)
      }
    }
    return map
  }, [sections])

  const applyLineLoop = (line: TranscriptLine): void => {
    const store = usePlayerStore.getState()
    if (line.endMs - line.startMs >= MIN_LOOP_MS) {
      store.setLoop(line.startMs, line.endMs)
    } else {
      store.clearLoop()
    }
  }

  const handleSelectDictation = (line: TranscriptLine): void => {
    onSeek(line.startMs)
    applyLineLoop(line)
    setFocusedDictationId(line.id)
  }

  const handleReplayDictation = (line: TranscriptLine): void => {
    onSeek(line.startMs)
    applyLineLoop(line)
    playerEngine.play()
    setFocusedDictationId(line.id)
  }

  const handleSubmitDictation = (line: TranscriptLine): void => {
    const text = dictationInputs[line.id] ?? ''
    const { cleanText } = resolveSpeaker(line.speaker, line.textEn)
    const res = diffDictation(cleanText, text)
    setDictationResults((prev) => ({ ...prev, [line.id]: res }))

    const section = sectionByLineId.get(line.id) ?? 'A'

    if (paperId && window.api?.dictation?.submit) {
      window.api.dictation
        .submit({
          transcriptId: line.id,
          paperId,
          section,
          inputText: text,
          score: res.score,
          passed: res.passed
        })
        .catch(() => {
          // 提交错误不打断用户作答流程
        })
    }

    // 按 Enter 判分后切到下一句
    const currentIndex = sorted.findIndex((l) => l.id === line.id)
    if (currentIndex >= 0 && currentIndex < sorted.length - 1) {
      const nextLine = sorted[currentIndex + 1]
      onSeek(nextLine.startMs)
      applyLineLoop(nextLine)
      setFocusedDictationId(nextLine.id)
    }
  }

  const toggleDictationMode = (): void => {
    if (forceHideTranscript) return
    const next = !dictationMode
    setDictationMode(next)
    if (!next) {
      usePlayerStore.getState().clearLoop()
      setFocusedDictationId(null)
    } else {
      const targetLine = sorted.find((l) => l.id === activeId) ?? sorted[0]
      if (targetLine) {
        onSeek(targetLine.startMs)
        applyLineLoop(targetLine)
        setFocusedDictationId(targetLine.id)
      }
    }
  }

  const instructionCounts = useMemo(() => {
    const map = new Map<string, number>()
    for (const section of sections) {
      map.set(section.code, countLeadingInstructions(section.transcripts))
    }
    return map
  }, [sections])

  /**
   * 当前句落进折叠区时展开它。
   * 否则播到开头 30 秒时面板上没有 aria-current 元素：高亮看不见，
   * 自动滚动也会因为找不到目标行而停住。
   */
  useEffect(() => {
    if (activeId === null) return
    const hits = sections
      .filter((section) => {
        const count = instructionCounts.get(section.code) ?? 0
        if (count === 0) return false
        return section.transcripts.slice(0, count).some((line) => line.id === activeId)
      })
      .map((section) => section.code)
    if (hits.length === 0) return

    setAutoRevealed((prev) => {
      if (hits.every((code) => prev.has(code))) return prev
      const next = new Set(prev)
      for (const code of hits) next.add(code)
      return next
    })
  }, [activeId, sections, instructionCounts])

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

  const handleMouseUp = (): void => {
    const sel = window.getSelection()
    if (!sel || sel.isCollapsed) return
    const text = sel.toString().trim()
    if (/^[a-zA-Z'-]{2,35}$/.test(text)) {
      try {
        const range = sel.getRangeAt(0)
        const rect = range.getBoundingClientRect()
        setLookupTarget({
          word: text,
          x: rect.left + rect.width / 2,
          y: rect.bottom
        })
      } catch {
        // 忽略选区越界
      }
    }
  }

  return (
    <Card flush className="flex flex-1 min-h-0 flex-col overflow-hidden">
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-line px-5 py-3">
        <div className="flex items-center gap-2">
          <h2 className="text-[13px] font-medium text-ink">听力原文</h2>
          {!forceHideTranscript && (
            <Button
              variant={dictationMode ? 'primary' : 'subtle'}
              size="sm"
              className="h-6 px-2 text-[11px] gap-1"
              onClick={toggleDictationMode}
              title={dictationMode ? '退出听写模式' : '开启逐句听写精听模式'}
            >
              <svg
                width="12"
                height="12"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z" />
              </svg>
              {dictationMode ? '听写中' : '逐句听写'}
            </Button>
          )}
          {forceHideTranscript ? (
            <Badge tone="brand" className="text-[10px]">
              模考锁定
            </Badge>
          ) : !dictationMode && globalHideTranscript ? (
            <Badge tone="warn" className="text-[10px]">
              盲听模式
            </Badge>
          ) : null}
        </div>
        <div className="flex items-center gap-3">
          <span className="tnum text-[11px] text-ink-3">
            {sorted.length > 0 ? `共 ${sorted.length} 句` : '暂无原文'}
          </span>
          {!forceHideTranscript && !dictationMode && globalHideTranscript && (
            <button
              type="button"
              onClick={() => setTemporaryShow((v) => !v)}
              className="text-[11px] font-medium text-brand-600 hover:text-brand-700 transition-colors"
            >
              {temporaryShow ? '收起原文' : '查看原文'}
            </button>
          )}
        </div>
      </div>

      <div
        ref={containerRef}
        onMouseUp={handleMouseUp}
        className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 py-4"
      >
        {forceHideTranscript || (!dictationMode && isHidden) ? (
          <div className="flex h-full flex-col items-center justify-center py-16 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-brand-50 text-brand-600 mb-3">
              <svg
                width="24"
                height="24"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M3 18v-6a9 9 0 0 1 18 0v6" />
                <path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3zM3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z" />
              </svg>
            </div>
            <h3 className="text-[14px] font-medium text-ink">
              {forceHideTranscript ? '全真模考模式进行中' : '盲听精听模式已开启'}
            </h3>
            <p className="mt-1 max-w-xs text-[12px] leading-relaxed text-ink-3">
              {forceHideTranscript
                ? '还原真实考场听力环境，模考期间听力原文已锁定隐藏。'
                : '专注于耳朵听辨与纯音频理解，听力原文已自动隐藏。'}
            </p>
            {!forceHideTranscript && (
              <Button
                variant="subtle"
                size="sm"
                className="mt-4 border border-line bg-surface hover:bg-surface-sunken"
                onClick={() => setTemporaryShow(true)}
              >
                临时显示本卷原文
              </Button>
            )}
          </div>
        ) : sorted.length === 0 ? (
          <div className="py-12 text-center">
            <p className="text-[13px] text-ink-2">本套暂无听力原文</p>
            <p className="mt-1.5 text-[12px] leading-relaxed text-ink-3">
              逐句时间轴尚未回填，播放与作答不受影响
            </p>
          </div>
        ) : (
          sections.map((section) => {
            if (section.transcripts.length === 0) return null

            const instructionCount = instructionCounts.get(section.code) ?? 0
            const expanded = revealed.has(section.code) || autoRevealed.has(section.code)
            // 只有 1 句说明时不折：省 1 行却多一次点击，净收益为零
            const collapsed = instructionCount >= 2 && !expanded
            const visible = collapsed
              ? section.transcripts.slice(instructionCount)
              : section.transcripts

            const sectionTone =
              section.code === 'A' ? 'sectionA' : section.code === 'B' ? 'sectionB' : 'sectionC'

            return (
              <div key={section.code} className="mb-2 last:mb-0">
                <div className="sticky top-0 z-10 -mx-5 flex items-center gap-2 border-b border-line/60 bg-surface/95 backdrop-blur-sm px-5 py-2">
                  <Badge tone={sectionTone}>{section.code}</Badge>
                  <h3 className="text-[13px] font-medium text-ink-2">{section.title}</h3>
                  <div className="ml-auto flex items-center gap-2.5">
                    <span className="tnum text-[11px] text-ink-3">
                      {section.transcripts.length} 句
                    </span>
                    {paperId && (
                      <Button
                        variant={activeAiSection === section.code ? 'primary' : 'subtle'}
                        size="sm"
                        className="h-6 px-2 text-[11px] gap-1"
                        onClick={() =>
                          setActiveAiSection((curr) =>
                            curr === section.code ? null : section.code
                          )
                        }
                      >
                        <svg
                          width="12"
                          height="12"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                        >
                          <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83" />
                        </svg>
                        {activeAiSection === section.code ? '收起精讲' : 'AI 精讲'}
                      </Button>
                    )}
                  </div>
                </div>

                {activeAiSection === section.code && paperId && (
                  <div className="my-2.5">
                    <AiTranscriptAnalysis
                      paperId={paperId}
                      section={section.code}
                      onClose={() => setActiveAiSection(null)}
                      onOpenSettings={onOpenSettings}
                    />
                  </div>
                )}

                {collapsed && (
                  <button
                    type="button"
                    onClick={() => setRevealed((prev) => new Set(prev).add(section.code))}
                    className="mt-1 flex w-full items-center gap-1.5 rounded-ctl px-2.5 py-1.5 text-left text-[12px] text-ink-4 transition-colors hover:bg-surface-sunken hover:text-ink-3"
                  >
                    <svg width="10" height="10" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                      <path
                        d="M4 6l4 4 4-4"
                        stroke="currentColor"
                        strokeWidth="1.6"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                    考试说明 · {instructionCount} 句
                  </button>
                )}

                {dictationMode ? (
                  <div className="mt-1 space-y-2">
                    {visible.map((line) => {
                      const isActive = line.id === activeId || line.id === focusedDictationId
                      const isFocused = line.id === focusedDictationId
                      const result = dictationResults[line.id] ?? null
                      const inputText = dictationInputs[line.id] ?? ''

                      return (
                        <DictationRow
                          key={line.id}
                          line={line}
                          isActive={isActive}
                          isFocused={isFocused}
                          inputText={inputText}
                          result={result}
                          onInputChange={(val) =>
                            setDictationInputs((prev) => ({ ...prev, [line.id]: val }))
                          }
                          onSubmit={() => handleSubmitDictation(line)}
                          onReplay={() => handleReplayDictation(line)}
                          onSelect={() => handleSelectDictation(line)}
                        />
                      )
                    })}

                    {/* Section 全部完成时展示小结 */}
                    {visible.length > 0 &&
                      visible.every((l) => dictationResults[l.id] !== undefined) &&
                      !dismissedSummaries.has(section.code) && (
                        <DictationSectionSummary
                          sectionCode={section.code}
                          sectionTitle={section.title}
                          totalSentences={visible.length}
                          passedCount={visible.filter((l) => dictationResults[l.id]?.passed).length}
                          failedLines={visible
                            .filter((l) => dictationResults[l.id] && !dictationResults[l.id].passed)
                            .map((l) => ({
                              line: l,
                              result: dictationResults[l.id]!,
                              inputText: dictationInputs[l.id] ?? ''
                            }))}
                          onJumpToLine={(line) => handleSelectDictation(line)}
                          onClose={() =>
                            setDismissedSummaries((prev) => new Set(prev).add(section.code))
                          }
                        />
                      )}
                  </div>
                ) : (
                  <ul className="mt-1 space-y-1.5">
                    {visible.map((line) => {
                      const active = line.id === activeId
                      const interpolated = line.aligned === 0
                      const { speaker, cleanText } = resolveSpeaker(line.speaker, line.textEn)
                      return (
                        <li key={line.id}>
                          <button
                            type="button"
                            onClick={() => onSeek(line.startMs)}
                            title={interpolated ? '时间戳为插值，仅供参考' : undefined}
                            aria-current={active ? 'true' : undefined}
                            className={cn(
                              // 左侧竖条在两种状态下都占位，保证切换时文字不位移
                              'block w-full rounded-ctl border-l-4 py-2 pr-3.5 pl-3 text-left transition-all duration-150',
                              active
                                ? 'border-brand-500 bg-brand-50/90 shadow-sm ring-1 ring-brand-100'
                                : 'border-transparent hover:bg-surface-sunken/70'
                            )}
                          >
                            <span
                              className={cn(
                                'selectable text-[14px] leading-[1.75]',
                                active
                                  ? 'font-medium text-ink'
                                  : interpolated
                                    ? 'text-ink-3'
                                    : 'text-ink-2'
                              )}
                            >
                              <SpeakerBadge speaker={speaker} />
                              {cleanText}
                            </span>
                            {interpolated && (
                              <span aria-hidden="true" className="ml-1 text-[11px] text-ink-4">
                                ·
                              </span>
                            )}
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                )}
              </div>
            )
          })
        )}
      </div>

      {interpolatedCount > 0 && (
        <div className="shrink-0 border-t border-line px-5 py-2 text-[11px] text-ink-4">
          · {interpolatedCount} 句时间戳为插值，仅供参考
        </div>
      )}

      {lookupTarget && (
        <WordLookupPopover
          word={lookupTarget.word}
          x={lookupTarget.x}
          y={lookupTarget.y}
          onClose={() => setLookupTarget(null)}
        />
      )}
    </Card>
  )
}
