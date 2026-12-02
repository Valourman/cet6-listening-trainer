import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { SectionCode, SectionGroup, TranscriptLine } from '@shared/types/domain'
import { MIN_LOOP_MS, usePlayerStore } from '../../stores/player.store'
import { useSettingsStore } from '../../stores/settings.store'
import { playerEngine } from '../../lib/player-engine'
import { pickActiveSentenceId } from './pickActiveSentence'
import {
  ArrowRightIcon,
  Badge,
  Button,
  ChevronDownIcon,
  HeadphonesIcon,
  LockIcon,
  PenLineIcon,
  SparklesIcon,
  Surface
} from '../ui'
import { cn } from '../../lib/cn'
import WordLookupPopover, { type AnchorRect } from '../vocab/WordLookupPopover'
import AiTranscriptAnalysis from '../ai/AiTranscriptAnalysis'
import DictationRow from './DictationRow'
import DictationSectionSummary from './DictationSectionSummary'
import { diffDictation, type DictationResult } from '../../lib/dictation'
import SpeakerBadge from './SpeakerBadge'
import { resolveSpeaker } from './speaker'

/** 用户手动滚动后，自动滚动让位多久（毫秒） */
const USER_SCROLL_PAUSE_MS = 3000
const GOLDEN_SCROLL_RATIO = 0.37

const SECTION_INDEX: Record<SectionCode, string> = {
  A: '01',
  B: '02',
  C: '03'
}

const INSTRUCTION_RE =
  /^(College English Test|Part\s+(?:\d|I{1,3})\b|Listening Comprehension|Section\s+[A-C]\b|Directions\b|In this section|At the end of each|Both the (?:conversation|news|passage|recording)|After you hear|Then mark|The recordings? will be played|You will hear)/i

function isInstruction(text: string): boolean {
  return INSTRUCTION_RE.test(text.trim())
}

function countLeadingInstructions(lines: TranscriptLine[]): number {
  let count = 0
  for (const line of lines) {
    if (!isInstruction(line.textEn)) break
    count += 1
  }
  return count
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
  )
}

interface TranscriptPanelProps {
  paperId?: number
  sections: SectionGroup[]
  /** 点句子时的跳转回调，参数是句子起点（毫秒） */
  onSeek: (ms: number) => void
  onOpenSettings?: () => void
  /** 窄窗口下提供快速跳转至作答区入口 */
  onJumpToAnswer?: () => void
  /** 是否强制隐藏听力原文（模考期间锁定隐藏） */
  forceHideTranscript?: boolean
}

/**
 * 逐句听力原文面板：出版物级英文排版 + 37% 黄金自动滚动 + 暂停跟随回弹按钮。
 *
 * 性能红线：本组件**严禁订阅** `currentTimeMs`，仅订阅 `pickActiveSentenceId(...)` 返回的句 `id`。
 */
export default function TranscriptPanel({
  paperId,
  sections,
  onSeek,
  onOpenSettings,
  onJumpToAnswer,
  forceHideTranscript = false
}: TranscriptPanelProps): React.JSX.Element {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const pauseAutoScrollUntil = useRef(0)
  const isPausedRef = useRef(false)
  const pauseTimerRef = useRef<number | null>(null)
  const suppressClickSeekUntilRef = useRef(0)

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

  const [revealed, setRevealed] = useState<Set<string>>(() => new Set())
  const [autoRevealed, setAutoRevealed] = useState<Set<string>>(() => new Set())
  const [activeAiSection, setActiveAiSection] = useState<SectionCode | null>(null)
  const [autoScrollPaused, setAutoScrollPaused] = useState(false)

  const [lookupTarget, setLookupTarget] = useState<{
    word: string
    sourceContext?: string
    anchorRect: AnchorRect
  } | null>(null)

  const [dictationMode, setDictationMode] = useState(false)
  const [dictationInputs, setDictationInputs] = useState<Record<number, string>>({})
  const [dictationResults, setDictationResults] = useState<Record<number, DictationResult>>({})
  const [focusedDictationId, setFocusedDictationId] = useState<number | null>(null)
  const [dismissedSummaries, setDismissedSummaries] = useState<Set<string>>(() => new Set())

  const clearPauseTimer = useCallback(() => {
    if (pauseTimerRef.current !== null) {
      window.clearTimeout(pauseTimerRef.current)
      pauseTimerRef.current = null
    }
  }, [])

  const resumeAutoScrollState = useCallback(() => {
    clearPauseTimer()
    pauseAutoScrollUntil.current = 0
    if (isPausedRef.current) {
      isPausedRef.current = false
      setAutoScrollPaused(false)
    }
  }, [clearPauseTimer])

  const scrollRowToGoldenPosition = useCallback(
    (lineId: number, behaviorOverride?: ScrollBehavior): void => {
      const container = containerRef.current
      const row = container?.querySelector<HTMLElement>(`[data-line-id="${lineId}"]`)
      if (!container || !row) return

      const containerRect = container.getBoundingClientRect()
      const rowRect = row.getBoundingClientRect()
      const rowTopInContent = rowRect.top - containerRect.top + container.scrollTop
      const target = Math.max(
        0,
        rowTopInContent - container.clientHeight * GOLDEN_SCROLL_RATIO + rowRect.height / 2
      )
      if (Math.abs(target - container.scrollTop) < 4) return

      const behavior: ScrollBehavior =
        behaviorOverride ??
        (document.visibilityState === 'visible' && !prefersReducedMotion() ? 'smooth' : 'auto')
      container.scrollTo({ top: target, behavior })
    },
    []
  )

  // 换卷复位
  useEffect(() => {
    resumeAutoScrollState()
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
  }, [sorted, resumeAutoScrollState])

  // 全真模考锁定期间强制关闭听写模式、AI 精讲与划词弹窗
  useEffect(() => {
    if (!forceHideTranscript) return
    setDictationMode(false)
    setActiveAiSection(null)
    setLookupTarget(null)
    setFocusedDictationId(null)
    resumeAutoScrollState()
  }, [forceHideTranscript, resumeAutoScrollState])

  useEffect(() => () => clearPauseTimer(), [clearPauseTimer])

  const sectionByLineId = useMemo(() => {
    const map = new Map<number, string>()
    for (const section of sections) {
      for (const line of section.transcripts) {
        map.set(line.id, section.code)
      }
    }
    return map
  }, [sections])

  const instructionCounts = useMemo(() => {
    const map = new Map<string, number>()
    for (const section of sections) {
      map.set(section.code, countLeadingInstructions(section.transcripts))
    }
    return map
  }, [sections])

  const visibleLines = useMemo<TranscriptLine[]>(() => {
    const out: TranscriptLine[] = []
    for (const section of sections) {
      if (section.transcripts.length === 0) continue
      const instructionCount = instructionCounts.get(section.code) ?? 0
      const expanded = revealed.has(section.code) || autoRevealed.has(section.code)
      const collapsed = instructionCount >= 2 && !expanded
      const list = collapsed ? section.transcripts.slice(instructionCount) : section.transcripts
      out.push(...list)
    }
    return out
  }, [sections, instructionCounts, revealed, autoRevealed])

  const ensureLineVisible = useCallback(
    (targetLine: TranscriptLine): void => {
      const targetSec = sections.find((s) => s.transcripts.some((l) => l.id === targetLine.id))
      if (!targetSec) return
      const instructionCount = instructionCounts.get(targetSec.code) ?? 0
      if (instructionCount < 2) return
      const isInCollapsedHead = targetSec.transcripts
        .slice(0, instructionCount)
        .some((l) => l.id === targetLine.id)
      if (!isInCollapsedHead) return
      setRevealed((prev) => {
        if (prev.has(targetSec.code)) return prev
        const next = new Set(prev)
        next.add(targetSec.code)
        return next
      })
    },
    [sections, instructionCounts]
  )

  const applyLineLoop = (line: TranscriptLine): void => {
    const store = usePlayerStore.getState()
    if (line.endMs - line.startMs >= MIN_LOOP_MS) {
      store.setLoop(line.startMs, line.endMs)
    } else {
      store.clearLoop()
    }
  }

  const handleSelectDictation = (line: TranscriptLine): void => {
    ensureLineVisible(line)
    onSeek(line.startMs)
    applyLineLoop(line)
    setFocusedDictationId(line.id)
  }

  const handleReplayDictation = (line: TranscriptLine): void => {
    ensureLineVisible(line)
    onSeek(line.startMs)
    applyLineLoop(line)
    playerEngine.play()
    setFocusedDictationId(line.id)
  }

  const handleSubmitDictation = (line: TranscriptLine, submittedText?: string): void => {
    const text = submittedText ?? dictationInputs[line.id] ?? ''
    if (submittedText !== undefined && dictationInputs[line.id] !== submittedText) {
      setDictationInputs((prev) => ({ ...prev, [line.id]: submittedText }))
    }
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
        .catch(() => {})
    }

    let nextLine: TranscriptLine | undefined
    const visibleIndex = visibleLines.findIndex((l) => l.id === line.id)
    if (visibleIndex >= 0) {
      if (visibleIndex < visibleLines.length - 1) {
        nextLine = visibleLines[visibleIndex + 1]
      }
    } else {
      const sortedIndex = sorted.findIndex((l) => l.id === line.id)
      if (sortedIndex >= 0 && sortedIndex < sorted.length - 1) {
        nextLine = sorted[sortedIndex + 1]
      }
    }

    if (nextLine) {
      ensureLineVisible(nextLine)
      onSeek(nextLine.startMs)
      applyLineLoop(nextLine)
      resumeAutoScrollState()
      setFocusedDictationId(nextLine.id)
      requestAnimationFrame(() => scrollRowToGoldenPosition(nextLine.id))
    }
  }

  const dictationActionsRef = useRef({
    onSubmit: handleSubmitDictation,
    onReplay: handleReplayDictation,
    onSelect: handleSelectDictation
  })
  dictationActionsRef.current = {
    onSubmit: handleSubmitDictation,
    onReplay: handleReplayDictation,
    onSelect: handleSelectDictation
  }

  const dictationRowHandlers = useMemo(() => {
    const map = new Map<
      number,
      {
        onInputChange: (val: string) => void
        onSubmit: (val: string) => void
        onReplay: () => void
        onSelect: () => void
      }
    >()
    for (const line of sorted) {
      map.set(line.id, {
        onInputChange: (val: string) =>
          setDictationInputs((prev) => ({ ...prev, [line.id]: val })),
        onSubmit: (val: string) => dictationActionsRef.current.onSubmit(line, val),
        onReplay: () => dictationActionsRef.current.onReplay(line),
        onSelect: () => dictationActionsRef.current.onSelect(line)
      })
    }
    return map
  }, [sorted])

  const toggleDictationMode = (): void => {
    if (forceHideTranscript) return
    const next = !dictationMode
    setDictationMode(next)
    if (!next) {
      usePlayerStore.getState().clearLoop()
      setFocusedDictationId(null)
    } else {
      const targetLine =
        visibleLines.find((l) => l.id === activeId) ?? visibleLines[0] ?? sorted[0]
      if (targetLine) {
        ensureLineVisible(targetLine)
        onSeek(targetLine.startMs)
        applyLineLoop(targetLine)
        setFocusedDictationId(targetLine.id)
      }
    }
  }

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

  // 用户手动滚动（滚轮 / 触屏 / 拖滚动条）时暂停自动滚动，用 isPausedRef 去重防滚轮每帧 setState
  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    const pauseAutoScroll = (): void => {
      pauseAutoScrollUntil.current = Date.now() + USER_SCROLL_PAUSE_MS
      if (!isPausedRef.current) {
        isPausedRef.current = true
        setAutoScrollPaused(true)
      }
      clearPauseTimer()
      pauseTimerRef.current = window.setTimeout(() => {
        pauseTimerRef.current = null
        pauseAutoScrollUntil.current = 0
        if (isPausedRef.current) {
          isPausedRef.current = false
          setAutoScrollPaused(false)
        }
      }, USER_SCROLL_PAUSE_MS)
    }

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
  }, [clearPauseTimer])

  // 当前句变更时自动定位到 37% 黄金高度
  useEffect(() => {
    if (activeId === null) return
    if (Date.now() < pauseAutoScrollUntil.current) return
    scrollRowToGoldenPosition(activeId)
  }, [activeId, scrollRowToGoldenPosition])

  const handleResumeFollow = (): void => {
    resumeAutoScrollState()
    if (activeId !== null) {
      scrollRowToGoldenPosition(activeId)
    }
  }

  const handleMouseUp = (): void => {
    if (isHidden) return
    const sel = window.getSelection()
    if (!sel || sel.isCollapsed) return
    const text = sel.toString().trim().replace(/\s+/g, ' ')
    const wordCount = text.split(' ').length
    if (wordCount <= 4 && /^[a-zA-Z][a-zA-Z'’\- ]{0,48}[a-zA-Z]$/.test(text)) {
      try {
        const range = sel.getRangeAt(0)
        const rect = range.getBoundingClientRect()
        if (rect.width === 0 && rect.height === 0) return
        const rowEl =
          sel.anchorNode instanceof Element
            ? sel.anchorNode.closest('[data-transcript-text]')
            : sel.anchorNode?.parentElement?.closest('[data-transcript-text]')
        const sourceContext = rowEl?.getAttribute('data-transcript-text') || undefined
        suppressClickSeekUntilRef.current = performance.now() + 100
        setLookupTarget({
          word: text,
          sourceContext,
          anchorRect: {
            left: rect.left,
            top: rect.top,
            width: rect.width,
            height: rect.height
          }
        })
      } catch {
        // 忽略选区越界
      }
    }
  }

  const handleSentenceClick = (startMs: number): void => {
    // 若用户正在划词查词或刚结束划词的同手势尾随 click，不触发整句跳转
    if (performance.now() < suppressClickSeekUntilRef.current) return
    const selectedText = window.getSelection()?.toString().trim()
    if (selectedText && selectedText.length > 0) return
    onSeek(startMs)
  }

  return (
    <Surface elevation="raised" padding="none" className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3">
        <div className="flex items-center gap-2">
          <h2 className="text-body font-semibold text-ink">听力原文</h2>
          {!forceHideTranscript && (
            <Button
              variant={dictationMode ? 'primary' : 'subtle'}
              size="sm"
              aria-pressed={dictationMode}
              leftIcon={<PenLineIcon size="xs" />}
              onClick={toggleDictationMode}
              title={dictationMode ? '退出听写模式' : '开启逐句听写精听模式'}
            >
              {dictationMode ? '听写中' : '逐句听写'}
            </Button>
          )}
          {forceHideTranscript ? (
            <Badge tone="brand" className="gap-1 font-mono text-micro">
              <LockIcon size="xs" />
              模考锁定
            </Badge>
          ) : !dictationMode && globalHideTranscript ? (
            <Badge tone="warn" className="text-micro">
              盲听模式
            </Badge>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!isHidden && !forceHideTranscript && autoScrollPaused && activeId !== null && (
            <Button
              variant="outline"
              size="sm"
              leftIcon={<ChevronDownIcon size="xs" />}
              onClick={handleResumeFollow}
              className="rounded-pill border-accent bg-accent-soft/60 text-accent hover:bg-accent-soft"
            >
              暂停跟随中 · 回到当前句
            </Button>
          )}
          <span className="font-mono text-caption text-ink-3 tnum">
            {sorted.length > 0 ? `共 ${sorted.length} 句` : '暂无原文'}
          </span>
          {!forceHideTranscript && !dictationMode && globalHideTranscript && (
            <Button
              variant="ghost"
              size="sm"
              aria-pressed={temporaryShow}
              onClick={() => setTemporaryShow((v) => !v)}
            >
              {temporaryShow ? '收起原文' : '查看原文'}
            </Button>
          )}
          {onJumpToAnswer && (
            <Button
              variant="ghost"
              size="sm"
              rightIcon={<ArrowRightIcon size="xs" />}
              onClick={onJumpToAnswer}
              className="@[1060px]/player:hidden"
            >
              作答区
            </Button>
          )}
        </div>
      </div>

      <div
        ref={containerRef}
        onMouseUp={handleMouseUp}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain scroll-pt-14 px-5 pt-0 pb-16"
      >
        {forceHideTranscript || (!dictationMode && isHidden) ? (
          <div className="my-auto flex min-h-full flex-col items-center justify-center py-6 text-center">
            <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-pill border border-accent/30 bg-accent-soft text-accent">
              {forceHideTranscript ? <LockIcon size="md" /> : <HeadphonesIcon size="md" />}
            </div>
            <h3 className="text-title font-semibold text-ink">
              {forceHideTranscript ? '全真模考模式进行中' : '盲听精听模式已开启'}
            </h3>
            <p className="mt-1.5 max-w-sm text-fine leading-relaxed text-ink-2">
              {forceHideTranscript
                ? '为严格模拟考场听力环境，模考期间听力原文、逐句跳转、倍速调节与 A-B 复读均已锁定禁用。'
                : '专注于耳朵听辨与纯音频理解，听力原文已自动隐藏。'}
            </p>
            {!forceHideTranscript && (
              <Button
                variant="outline"
                size="sm"
                className="mt-4"
                onClick={() => setTemporaryShow(true)}
              >
                临时显示本卷原文
              </Button>
            )}
          </div>
        ) : sorted.length === 0 ? (
          <div className="py-12 text-center">
            <p className="text-body text-ink-2">本套暂无听力原文</p>
            <p className="mt-1.5 text-fine leading-relaxed text-ink-3">
              逐句时间轴尚未回填，播放与作答不受影响
            </p>
          </div>
        ) : (
          sections.map((section) => {
            if (section.transcripts.length === 0) return null

            const instructionCount = instructionCounts.get(section.code) ?? 0
            const expanded = revealed.has(section.code) || autoRevealed.has(section.code)
            const collapsed = instructionCount >= 2 && !expanded
            const visible = collapsed
              ? section.transcripts.slice(instructionCount)
              : section.transcripts

            const sectionTone =
              section.code === 'A' ? 'sectionA' : section.code === 'B' ? 'sectionB' : 'sectionC'

            return (
              <div key={section.code} className="mb-4 last:mb-0">
                <div className="sticky top-0 z-10 -mx-5 flex items-center gap-2.5 border-b border-line bg-surface px-5 py-2.5">
                  <Badge tone={sectionTone} className="font-mono">
                    {SECTION_INDEX[section.code]} · SECTION {section.code}
                  </Badge>
                  <h3 className="text-body font-medium text-ink">{section.title}</h3>
                  <div className="ml-auto flex items-center gap-2.5">
                    <span className="font-mono text-caption text-ink-3 tnum">
                      {section.transcripts.length} 句
                    </span>
                    {paperId && (
                      <Button
                        variant={activeAiSection === section.code ? 'primary' : 'subtle'}
                        size="sm"
                        aria-expanded={activeAiSection === section.code}
                        leftIcon={<SparklesIcon size="xs" />}
                        onClick={() =>
                          setActiveAiSection((curr) =>
                            curr === section.code ? null : section.code
                          )
                        }
                      >
                        {activeAiSection === section.code ? '收起精讲' : 'AI 精讲'}
                      </Button>
                    )}
                  </div>
                </div>

                {activeAiSection === section.code && paperId && (
                  <div className="my-3">
                    <AiTranscriptAnalysis
                      paperId={paperId}
                      section={section.code}
                      onClose={() => setActiveAiSection(null)}
                      onOpenSettings={onOpenSettings}
                    />
                  </div>
                )}

                {collapsed && (
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-expanded={false}
                    leftIcon={<ChevronDownIcon size="xs" />}
                    onClick={() => setRevealed((prev) => new Set(prev).add(section.code))}
                    className="mt-2 w-full justify-start text-ink-3"
                  >
                    展开考试说明（{instructionCount} 句）
                  </Button>
                )}

                {dictationMode ? (
                  <div className="mt-2 space-y-2">
                    {visible.map((line) => {
                      const isActive = line.id === activeId || line.id === focusedDictationId
                      const isFocused = line.id === focusedDictationId
                      const result = dictationResults[line.id] ?? null
                      const inputText = dictationInputs[line.id] ?? ''
                      const rowHandlers = dictationRowHandlers.get(line.id)

                      return (
                        <div key={line.id} data-line-id={line.id}>
                          <DictationRow
                            line={line}
                            isActive={isActive}
                            isFocused={isFocused}
                            inputText={inputText}
                            result={result}
                            onInputChange={
                              rowHandlers?.onInputChange ??
                              ((val) =>
                                setDictationInputs((prev) => ({ ...prev, [line.id]: val })))
                            }
                            onSubmit={
                              rowHandlers?.onSubmit ??
                              ((val) => handleSubmitDictation(line, val))
                            }
                            onReplay={rowHandlers?.onReplay ?? (() => handleReplayDictation(line))}
                            onSelect={rowHandlers?.onSelect ?? (() => handleSelectDictation(line))}
                          />
                        </div>
                      )
                    })}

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
                  <ul className="mt-2 max-w-[68ch] space-y-1">
                    {visible.map((line) => {
                      const active = line.id === activeId
                      const interpolated = line.aligned === 0
                      const { speaker, cleanText } = resolveSpeaker(line.speaker, line.textEn)
                      return (
                        <li key={line.id}>
                          <div
                            data-line-id={line.id}
                            role="button"
                            tabIndex={0}
                            onClick={() => handleSentenceClick(line.startMs)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault()
                                e.stopPropagation()
                                onSeek(line.startMs)
                              }
                            }}
                            title={interpolated ? '时间戳为插值，仅供参考' : '点击跳转播放该句'}
                            aria-current={active ? 'true' : undefined}
                            className={cn(
                              'cursor-pointer rounded-r-ctl border-l-2 py-2.5 pr-3.5 pl-3 text-left transition-colors duration-150',
                              active
                                ? 'border-l-accent bg-accent-soft/75'
                                : 'border-l-transparent hover:bg-surface-sunken/70'
                            )}
                          >
                            <p
                              lang="en"
                              data-transcript-text={cleanText}
                              className={cn(
                                'selectable text-reading leading-[1.68] tracking-[0.005em]',
                                active
                                  ? 'font-medium text-ink'
                                  : interpolated
                                    ? 'text-ink-3'
                                    : 'text-ink-2'
                              )}
                            >
                              <SpeakerBadge speaker={speaker} />
                              <span>{cleanText}</span>
                              {interpolated && (
                                <span
                                  aria-label="时间戳为插值"
                                  title="时间戳为插值，仅供参考"
                                  className="ml-2 inline-block h-1.5 w-1.5 rounded-pill bg-ink-4 align-middle"
                                />
                              )}
                            </p>
                          </div>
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

      {interpolatedCount > 0 && !isHidden && (
        <div className="flex shrink-0 items-center gap-2 border-t border-line px-5 py-2 text-caption text-ink-3">
          <span aria-hidden="true" className="inline-block h-1.5 w-1.5 rounded-pill bg-ink-4" />
          <span className="tnum">{interpolatedCount} 句时间戳为插值，仅供参考</span>
        </div>
      )}

      {lookupTarget && !isHidden && (
        <WordLookupPopover
          key={`${lookupTarget.word}-${Math.round(lookupTarget.anchorRect.left)}-${Math.round(lookupTarget.anchorRect.top)}`}
          word={lookupTarget.word}
          anchorRect={lookupTarget.anchorRect}
          sourceContext={lookupTarget.sourceContext}
          onClose={() =>
            setLookupTarget((curr) => (curr === lookupTarget ? null : curr))
          }
        />
      )}
    </Surface>
  )
}
