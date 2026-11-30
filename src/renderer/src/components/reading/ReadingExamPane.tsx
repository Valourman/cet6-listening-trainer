import { useEffect, useMemo, useRef, useState } from 'react'
import type {
  OptionItem,
  ReadingPassageDetail,
  ReadingQuestionDetail,
  ReadingResultItem,
  ReadingSectionCode
} from '@shared/types/domain'
import { cn } from '../../lib/cn'
import { hasOpenModal, hasOpenPopover, isImeComposing, isTextInputTarget } from '../../lib/shortcuts'
import LookupableText, { isRecentWordLookupInteraction } from '../vocab/LookupableText'
import { Badge, Button, Collapsible, FlagIcon, MarkdownView, Surface } from '../ui'
import { ReadingTypographyPopover } from './ReadingTypographyPopover'

export interface ReadingExamPaneProps {
  passages: ReadingPassageDetail[]
  activeSection: ReadingSectionCode
  onChangeSection?: (code: ReadingSectionCode) => void
  answers: Record<number, string | null>
  onSelectAnswer: (questionId: number, label: string | null) => void
  readonly?: boolean
  /** 严格考试模式（模考专用）：禁用点击查词、禁用词性透视提示、禁用选项差异焦点词高亮 */
  examStrictMode?: boolean
  /** 自主练习模式下是否开启 Section A 词性透视辅助 */
  showPosHints?: boolean
  /** 自主练习模式下是否开启 Section C 选项差异焦点词高亮 */
  highlightOptionFocus?: boolean
  /** 复盘态传入各题批改明细 */
  resultItems?: ReadingResultItem[]
  /** 打标标记状态 */
  flaggedQuestions?: Record<number, boolean>
  onToggleFlag?: (questionId: number) => void
  onAskAiQuestion?: (passage: ReadingPassageDetail, question: ReadingQuestionDetail) => void
  onAskAiLongSentence?: (passage: ReadingPassageDetail, sentence: string) => void
  onAskAiCloze?: (passage: ReadingPassageDetail, question: ReadingQuestionDetail) => void
}

const SECTION_LABELS: Record<ReadingSectionCode, string> = {
  A: 'Section A 选词填空 (26–35)',
  B: 'Section B 长篇匹配 (36–45)',
  C1: 'Section C1 仔细阅读 1 (46–50)',
  C2: 'Section C2 仔细阅读 2 (51–55)'
}

const STOP_FOCUS_WORDS = new Set([
  'the', 'a', 'an', 'of', 'to', 'in', 'on', 'at', 'by', 'for', 'with', 'from', 'as', 'is', 'are',
  'was', 'were', 'be', 'been', 'being', 'have', 'has', 'had', 'do', 'does', 'did', 'will', 'would',
  'can', 'could', 'may', 'might', 'should', 'must', 'that', 'this', 'these', 'those', 'it', 'its',
  'they', 'them', 'their', 'he', 'she', 'we', 'you', 'and', 'or', 'but', 'not', 'more', 'most',
  'than', 'into', 'about', 'only', 'also', 'such', 'which', 'what', 'when', 'where', 'how', 'why'
])

function computeOptionFocus(options: OptionItem[]): {
  sharedWords: string[]
  focusByLabel: Record<string, string[]>
} {
  const tokenSets = options.map((opt) => {
    const words = opt.content.toLowerCase().match(/[a-z]{3,}/g) ?? []
    return new Set(words.filter((w) => !STOP_FOCUS_WORDS.has(w)))
  })
  const counts = new Map<string, number>()
  for (const s of tokenSets) {
    for (const w of s) {
      counts.set(w, (counts.get(w) ?? 0) + 1)
    }
  }
  const sharedWords = Array.from(counts.entries())
    .filter(([, c]) => c >= 3)
    .map(([w]) => w)
  const sharedSet = new Set(sharedWords)

  const focusByLabel: Record<string, string[]> = {}
  options.forEach((opt, idx) => {
    const set = tokenSets[idx] ?? new Set<string>()
    focusByLabel[opt.label] = Array.from(set).filter((w) => !sharedSet.has(w) && (counts.get(w) ?? 0) === 1)
  })

  return { sharedWords, focusByLabel }
}

const EMPTY_OPTION_FOCUS: {
  sharedWords: string[]
  focusByLabel: Record<string, string[]>
} = {
  sharedWords: [],
  focusByLabel: {}
}

export default function ReadingExamPane({
  passages,
  activeSection,
  onChangeSection,
  answers,
  onSelectAnswer,
  readonly = false,
  examStrictMode = false,
  showPosHints = false,
  highlightOptionFocus = true,
  resultItems,
  flaggedQuestions,
  onToggleFlag,
  onAskAiQuestion,
  onAskAiLongSentence,
  onAskAiCloze
}: ReadingExamPaneProps): React.JSX.Element {
  const currentPassage =
    passages.find((p) => p.sectionCode === activeSection) ?? passages[0] ?? null
  const currentPassageId = currentPassage?.id ?? null

  const [activeBlankQNo, setActiveBlankQNo] = useState<number>(26)
  const [focusedQuestionId, setFocusedQuestionId] = useState<number | null>(null)
  const [selectedSnippet, setSelectedSnippet] = useState<string>('')
  const [highlightedPara, setHighlightedPara] = useState<string | null>(null)
  const [expandedExplanations, setExpandedExplanations] = useState<Record<number, boolean>>({})
  const [paraHighlights, setParaHighlights] = useState<Record<string, boolean>>({})
  const leftPaneRef = useRef<HTMLDivElement | null>(null)
  const highlightTimerRef = useRef<number | null>(null)

  useEffect(() => {
    setSelectedSnippet('')
    setHighlightedPara(null)
    if (highlightTimerRef.current !== null) {
      window.clearTimeout(highlightTimerRef.current)
      highlightTimerRef.current = null
    }
  }, [activeSection, currentPassageId])

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current)
        highlightTimerRef.current = null
      }
    }
  }, [])

  const currentQuestions = useMemo(() => currentPassage?.questions ?? [], [currentPassage])
  const effectiveFocusedQId =
    focusedQuestionId && currentQuestions.some((q) => q.id === focusedQuestionId)
      ? focusedQuestionId
      : (currentQuestions[0]?.id ?? null)

  // 阅读双栏键盘流：J/K 切题，A-D 直接选答（Section C 仔细阅读）
  useEffect(() => {
    if (readonly || currentQuestions.length === 0 || !currentPassage) return

    const onKeyDown = (event: KeyboardEvent): void => {
      if (isImeComposing(event) || hasOpenModal() || hasOpenPopover()) return
      if (isTextInputTarget(event.target)) return
      if (event.metaKey || event.ctrlKey || event.altKey) return

      const key = event.key
      const upper = key.toUpperCase()

      if (upper === 'J' || upper === 'K' || key === 'ArrowDown' || key === 'ArrowUp') {
        if (currentPassage.passageType === 'banked_cloze') {
          const idx = currentQuestions.findIndex((q) => q.qNo === activeBlankQNo)
          const base = idx >= 0 ? idx : 0
          const delta = upper === 'J' || key === 'ArrowDown' ? 1 : -1
          const nextIdx = Math.max(0, Math.min(currentQuestions.length - 1, base + delta))
          const nextQ = currentQuestions[nextIdx]
          if (nextQ) {
            event.preventDefault()
            setActiveBlankQNo(nextQ.qNo)
          }
          return
        }

        const idx = currentQuestions.findIndex((q) => q.id === effectiveFocusedQId)
        const base = idx >= 0 ? idx : 0
        const delta = upper === 'J' || key === 'ArrowDown' ? 1 : -1
        const nextIdx = Math.max(0, Math.min(currentQuestions.length - 1, base + delta))
        const nextQ = currentQuestions[nextIdx]
        if (nextQ) {
          event.preventDefault()
          setFocusedQuestionId(nextQ.id)
          document
            .querySelector<HTMLElement>(`[data-reading-q-id="${nextQ.id}"]`)
            ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
        }
        return
      }

      if (
        currentPassage.passageType === 'careful' &&
        (upper === 'A' || upper === 'B' || upper === 'C' || upper === 'D')
      ) {
        const target =
          currentQuestions.find((q) => q.id === effectiveFocusedQId) ?? currentQuestions[0]
        if (!target) return
        if ((target.options ?? []).some((o) => o.label.toUpperCase() === upper)) {
          event.preventDefault()
          onSelectAnswer(target.id, answers[target.id] === upper ? null : upper)
        }
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [
    readonly,
    currentPassage,
    currentQuestions,
    activeBlankQNo,
    effectiveFocusedQId,
    answers,
    onSelectAnswer
  ])

  const resultMap = useMemo(() => {
    const m = new Map<number, ReadingResultItem>()
    for (const r of resultItems ?? []) m.set(r.questionId, r)
    return m
  }, [resultItems])

  // Section A 题号 <-> 题目映射 & 已选词反查
  const blankQByNo = useMemo(() => {
    const m = new Map<number, ReadingQuestionDetail>()
    if (currentPassage?.passageType === 'banked_cloze') {
      for (const q of currentPassage.questions) m.set(q.qNo, q)
    }
    return m
  }, [currentPassage])

  const wordByLabel = useMemo(() => {
    const m = new Map<string, string>()
    for (const w of currentPassage?.wordBank ?? []) m.set(w.label, w.word)
    return m
  }, [currentPassage])

  const usedBankLabels = useMemo(() => {
    const m = new Map<string, number[]>()
    if (currentPassage?.passageType !== 'banked_cloze') return m
    for (const q of currentPassage.questions) {
      const sel = answers[q.id]
      if (sel) {
        const list = m.get(sel) ?? []
        list.push(q.qNo)
        m.set(sel, list)
      }
    }
    return m
  }, [currentPassage, answers])

  // Section B 段落 -> 已关联题号反查
  const matchedQsByPara = useMemo(() => {
    const m = new Map<string, number[]>()
    if (currentPassage?.passageType !== 'matching') return m
    for (const q of currentPassage.questions) {
      const sel = answers[q.id]
      if (sel) {
        const list = m.get(sel) ?? []
        list.push(q.qNo)
        m.set(sel, list)
      }
    }
    return m
  }, [currentPassage, answers])

  const paraLabels = useMemo(() => {
    if (currentPassage?.passageType !== 'matching') return []
    return currentPassage.paragraphs.map((p) => p.label).filter((x): x is string => Boolean(x))
  }, [currentPassage])

  const optionFocusByQuestionId = useMemo(() => {
    const m = new Map<number, { sharedWords: string[]; focusByLabel: Record<string, string[]> }>()
    if (currentPassage?.passageType !== 'careful') return m
    for (const q of currentPassage.questions) {
      m.set(q.id, computeOptionFocus(q.options ?? []))
    }
    return m
  }, [currentPassage])

  const scrollToPara = (paraLabel: string): void => {
    setHighlightedPara(paraLabel)
    const target = leftPaneRef.current?.querySelector<HTMLElement>(
      `[data-para-label="${paraLabel}"]`
    )
    target?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    if (highlightTimerRef.current !== null) {
      window.clearTimeout(highlightTimerRef.current)
    }
    highlightTimerRef.current = window.setTimeout(() => {
      highlightTimerRef.current = null
      setHighlightedPara((curr) => (curr === paraLabel ? null : curr))
    }, 2200)
  }

  const handleLeftMouseUp = (): void => {
    if (examStrictMode || !onAskAiLongSentence) return
    const sel = window.getSelection()?.toString().trim() ?? ''
    if (sel.length >= 18 && sel.length <= 800 && /\s+/.test(sel)) {
      setSelectedSnippet(sel)
    }
  }

  if (!currentPassage) {
    return (
      <Surface elevation="flat" padding="md" className="text-center text-fine text-ink-3">
        暂无阅读篇章数据
      </Surface>
    )
  }

  const renderSectionA = (): React.JSX.Element => {
    const activeQ = blankQByNo.get(activeBlankQNo) ?? currentPassage.questions[0]

    return (
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* 左栏：带交互填空槽的文章 */}
        <div
          ref={leftPaneRef}
          onMouseUp={handleLeftMouseUp}
          className="lg:col-span-7 lg:max-h-[calc(100vh-14rem)] lg:overflow-y-auto"
        >
        <Surface
          elevation="raised"
          padding="md"
          className="space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2.5">
            <Badge tone="sectionA">{SECTION_LABELS.A}</Badge>
            <span className="text-caption text-ink-3">
              {readonly
                ? '点击空格可查看该题词性解析与标准答案'
                : '点击文中空格编号，再从右侧词池选词填入'}
            </span>
          </div>

          <div className="space-y-4 font-serif text-reading leading-[1.85] text-ink">
            {currentPassage.paragraphs.map((para, pIdx) => {
              const parts = para.textEn.split(/(\{\{\d{2}\}\})/g)
              return (
                <p key={pIdx}>
                  {parts.map((part, i) => {
                    const m = /^\{\{(\d{2})\}\}$/.exec(part)
                    if (!m) {
                      return (
                        <LookupableText
                          key={i}
                          text={part}
                          disabled={examStrictMode}
                          clickLookup={!examStrictMode}
                        />
                      )
                    }
                    const qNo = Number(m[1])
                    const q = blankQByNo.get(qNo)
                    const selectedLbl = q ? answers[q.id] ?? null : null
                    const selectedWord = selectedLbl ? wordByLabel.get(selectedLbl) : null
                    const res = q ? resultMap.get(q.id) : undefined
                    const isActive = activeQ?.qNo === qNo

                    return (
                      <button
                        key={i}
                        type="button"
                        onClick={() => setActiveBlankQNo(qNo)}
                        className={cn(
                          'mx-1 inline-flex items-center gap-1 rounded-ctl border px-2 py-0.5 font-mono text-[0.88em] align-baseline transition-colors',
                          res
                            ? res.isCorrect
                              ? 'border-ok bg-ok-soft text-ok'
                              : 'border-bad bg-bad-soft text-bad'
                            : isActive
                              ? 'border-accent bg-accent-soft font-semibold text-accent ring-1 ring-accent/40'
                              : selectedWord
                                ? 'border-line-strong bg-surface-sunken font-medium text-ink'
                                : 'border-dashed border-line-strong bg-canvas text-ink-3 hover:border-accent'
                        )}
                      >
                        <span className="text-[0.75em] opacity-75">{qNo}</span>
                        <span>
                          {selectedWord
                            ? `${selectedLbl}) ${selectedWord}`
                            : '______'}
                        </span>
                        {res && !res.isCorrect && (
                          <span className="ml-1 text-[0.78em] font-semibold text-ok">
                            → {res.answerLabel}) {wordByLabel.get(res.answerLabel)}
                          </span>
                        )}
                      </button>
                    )
                  })}
                </p>
              )
            })}
          </div>
        </Surface>
        </div>

        {/* 右栏：15 选 10 词池 + 当前题槽位控制 */}
        <div className="space-y-3 lg:col-span-5 lg:max-h-[calc(100vh-14rem)] lg:overflow-y-auto">
          <Surface elevation="raised" padding="md" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-body font-semibold text-ink">
                第 {activeQ?.qNo ?? activeBlankQNo} 空备选词池 (A–O)
              </span>
              {activeQ && !readonly && answers[activeQ.id] && (
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() => onSelectAnswer(activeQ.id, null)}
                >
                  清空当前空
                </Button>
              )}
            </div>

            {/* 26–35 快速题号条 */}
            <div className="flex flex-wrap gap-1">
              {currentPassage.questions.map((q) => {
                const sel = answers[q.id]
                const res = resultMap.get(q.id)
                const isCur = activeQ?.id === q.id
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => setActiveBlankQNo(q.qNo)}
                    className={cn(
                      'tnum min-h-7 min-w-8 rounded-sm border px-2 font-mono text-caption transition-colors',
                      res
                        ? res.isCorrect
                          ? 'border-ok bg-ok-soft text-ok'
                          : 'border-bad bg-bad-soft text-bad'
                        : isCur
                          ? 'border-accent bg-accent text-accent-ink font-semibold'
                          : sel
                            ? 'border-accent/40 bg-accent-soft text-accent'
                            : 'border-line bg-surface-sunken text-ink-3 hover:text-ink'
                    )}
                  >
                    {q.qNo}
                  </button>
                )
              })}
            </div>

            {/* A–O 15 个词卡 */}
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
              {(currentPassage.wordBank ?? []).map((item) => {
                const usedBy = usedBankLabels.get(item.label) ?? []
                const isUsedByActive = activeQ ? answers[activeQ.id] === item.label : false
                const isUsedElsewhere = usedBy.length > 0 && !isUsedByActive

                return (
                  <button
                    key={item.label}
                    type="button"
                    disabled={readonly}
                    onClick={() => {
                      if (!activeQ || readonly) return
                      onSelectAnswer(activeQ.id, isUsedByActive ? null : item.label)
                      if (!isUsedByActive) {
                        const nextQ = currentPassage.questions.find(
                          (q) => q.qNo > activeQ.qNo && !answers[q.id]
                        )
                        if (nextQ) setActiveBlankQNo(nextQ.qNo)
                      }
                    }}
                    className={cn(
                      'flex items-center justify-between gap-2 rounded-ctl border px-2.5 py-2 text-left transition-colors',
                      isUsedByActive
                        ? 'border-accent bg-accent-soft text-accent'
                        : isUsedElsewhere
                          ? 'border-line bg-surface-sunken/50 opacity-55 hover:opacity-90'
                          : 'border-line bg-surface hover:border-accent/50 hover:bg-surface-sunken/60'
                    )}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-fine font-bold text-ink-3">
                          {item.label})
                        </span>
                        <span
                          lang="en"
                          className="font-serif text-reading-option font-medium leading-snug break-words text-ink"
                        >
                          {item.word}
                        </span>
                        {showPosHints && !examStrictMode && item.posHint && (
                          <Badge tone="neutral" className="px-1 py-0 text-micro">
                            {item.posHint}
                          </Badge>
                        )}
                      </div>
                      {showPosHints && !examStrictMode && item.meaningHint && (
                        <p className="mt-0.5 truncate text-caption text-ink-3">{item.meaningHint}</p>
                      )}
                    </div>
                    {usedBy.length > 0 && (
                      <Badge tone={isUsedByActive ? 'brand' : 'neutral'} className="tnum shrink-0 text-micro">
                        #{usedBy.join(',')}
                      </Badge>
                    )}
                  </button>
                )
              })}
            </div>
          </Surface>

          {/* 复盘态：当前激活空格解析与 AI 选词填空语法诊断 */}
          {readonly && activeQ && (
            <Surface elevation="raised" padding="md" className="space-y-2.5">
              {(() => {
                const res = resultMap.get(activeQ.id)
                return (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-fine font-semibold text-ink">
                        第 {activeQ.qNo} 空答案：{res?.answerLabel}) {res ? wordByLabel.get(res.answerLabel) : ''}
                      </span>
                      {onAskAiCloze && (
                        <Button
                          size="xs"
                          variant="outline"
                          onClick={() => onAskAiCloze(currentPassage, activeQ)}
                        >
                          AI 语法槽位解析
                        </Button>
                      )}
                    </div>
                    {res?.explanation ? (
                      <div className="text-fine">
                        <MarkdownView text={res.explanation} />
                      </div>
                    ) : (
                      <p className="text-caption text-ink-3">
                        本题暂无本地精析，可点击上方「AI 语法槽位解析」获取逐词对比解析。
                      </p>
                    )}
                  </>
                )
              })()}
            </Surface>
          )}
        </div>
      </div>
    )
  }

  const renderSectionB = (): React.JSX.Element => (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      {/* 左栏：[A]–[P] 段落卡片 */}
      <div
        ref={leftPaneRef}
        onMouseUp={handleLeftMouseUp}
        className="space-y-3 lg:col-span-7 lg:max-h-[calc(100vh-14rem)] lg:overflow-y-auto lg:pr-1"
      >
        <Surface elevation="raised" padding="sm" className="px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Badge tone="sectionB">{SECTION_LABELS.B}</Badge>
            {currentPassage.title && (
              <h2 className="font-serif text-body font-semibold text-ink">
                {currentPassage.title}
              </h2>
            )}
          </div>
        </Surface>

        {currentPassage.paragraphs.map((para) => {
          const lbl = para.label ?? '?'
          const matchedNos = matchedQsByPara.get(lbl) ?? []
          const isTargetHighlight = highlightedPara === lbl
          const isMarked = !!paraHighlights[lbl]

          return (
            <div key={lbl} data-para-label={lbl}>
              <Surface
                elevation="raised"
                padding="md"
                className={cn(
                  'space-y-2 transition-all duration-200',
                  isTargetHighlight && 'border-accent ring-2 ring-accent/40 bg-accent-soft/20',
                  isMarked && !isTargetHighlight && 'border-warn/60 bg-warn-soft/15'
                )}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge tone={matchedNos.length > 0 ? 'brand' : 'neutral'}>
                      段落 {lbl}
                    </Badge>
                    {matchedNos.map((qNo) => (
                      <Badge key={qNo} tone="ok" className="tnum">
                        已配 #{qNo}
                      </Badge>
                    ))}
                  </div>
                  {!examStrictMode && (
                    <button
                      type="button"
                      onClick={() =>
                        setParaHighlights((prev) => ({ ...prev, [lbl]: !prev[lbl] }))
                      }
                      className="text-micro text-ink-3 hover:text-accent"
                    >
                      {isMarked ? '取消标记' : '标记重点'}
                    </button>
                  )}
                </div>

                <p className="font-serif text-reading leading-[1.78] text-ink">
                  <LookupableText
                    text={para.textEn}
                    disabled={examStrictMode}
                    clickLookup={!examStrictMode}
                  />
                </p>
              </Surface>
            </div>
          )
        })}
      </div>

      {/* 右栏：36–45 待匹配陈述句 */}
      <div className="space-y-3 lg:col-span-5 lg:max-h-[calc(100vh-14rem)] lg:overflow-y-auto lg:pr-1">
        {currentPassage.questions.map((q) => {
          const sel = answers[q.id] ?? null
          const res = resultMap.get(q.id)
          const isFlagged = !!flaggedQuestions?.[q.id]
          const isExpOpen = !!expandedExplanations[q.id]
          const isFocused = !readonly && q.id === effectiveFocusedQId

          return (
            <div
              key={q.id}
              data-reading-q-id={q.id}
              onClick={() => setFocusedQuestionId(q.id)}
            >
              <Surface
                elevation="raised"
                padding="md"
                className={cn('space-y-2.5', isFocused && 'ring-1 ring-accent/40')}
              >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="tnum font-mono text-fine font-bold text-accent">
                    Q{q.qNo}
                  </span>
                  {res && (
                    <Badge tone={res.isCorrect ? 'ok' : 'bad'}>
                      {res.isCorrect ? '正确' : `错 · 正解 ${res.answerLabel} 段`}
                    </Badge>
                  )}
                </div>
                <div className="flex items-center gap-1">
                  {res?.locatePara && (
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={() => scrollToPara(res.locatePara!)}
                    >
                      定位 {res.locatePara} 段
                    </Button>
                  )}
                  {onToggleFlag && !readonly && (
                    <button
                      type="button"
                      aria-label={`标记第 ${q.qNo} 题`}
                      onClick={() => onToggleFlag(q.id)}
                      className={cn(
                        'rounded-sm p-1 transition-colors',
                        isFlagged ? 'text-warn' : 'text-ink-4 hover:text-ink-2'
                      )}
                    >
                      <FlagIcon size="xs" filled={isFlagged} />
                    </button>
                  )}
                </div>
              </div>

              <p className="font-serif text-reading-stem leading-[1.68] text-ink">
                <LookupableText
                  text={q.stem}
                  questionId={q.id}
                  disabled={examStrictMode}
                  clickLookup={!examStrictMode}
                />
              </p>

              {/* 段落字母选择网格 */}
              <div className="flex flex-wrap gap-1 pt-1">
                {paraLabels.map((lbl) => {
                  const isPicked = sel === lbl
                  const isAnswer = res?.answerLabel === lbl
                  return (
                    <button
                      key={lbl}
                      type="button"
                      disabled={readonly}
                      onClick={() => onSelectAnswer(q.id, isPicked ? null : lbl)}
                      className={cn(
                        'min-h-8 min-w-8 rounded-sm border px-2 font-mono text-reading-option leading-none font-semibold transition-colors',
                        res
                          ? isAnswer
                            ? 'border-ok bg-ok text-ok-ink'
                            : isPicked
                              ? 'border-bad bg-bad text-bad-ink'
                              : 'border-line bg-surface-sunken text-ink-3'
                          : isPicked
                            ? 'border-accent bg-accent text-accent-ink'
                            : 'border-line bg-surface-sunken text-ink-2 hover:border-accent'
                      )}
                    >
                      {lbl}
                    </button>
                  )
                })}
              </div>

              {readonly && (
                <div className="flex flex-wrap items-center gap-2 border-t border-line pt-2">
                  {res?.explanation && (
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={() =>
                        setExpandedExplanations((prev) => ({ ...prev, [q.id]: !prev[q.id] }))
                      }
                    >
                      {isExpOpen ? '收起解析' : '查看同义替换解析'}
                    </Button>
                  )}
                  {onAskAiQuestion && (
                    <Button
                      size="xs"
                      variant="outline"
                      onClick={() => onAskAiQuestion(currentPassage, q)}
                    >
                      AI 深度定位分析
                    </Button>
                  )}
                </div>
              )}

              {readonly && res?.explanation && (
                <Collapsible open={isExpOpen} unmountOnClose>
                  <div className="rounded-ctl border border-line bg-surface-sunken/50 p-3 text-fine">
                    <MarkdownView text={res.explanation} />
                  </div>
                </Collapsible>
              )}
              </Surface>
            </div>
          )
        })}
      </div>
    </div>
  )

  const renderSectionC = (): React.JSX.Element => (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      {/* 左栏：文章正文 */}
      <div
        ref={leftPaneRef}
        onMouseUp={handleLeftMouseUp}
        className="lg:col-span-7 lg:max-h-[calc(100vh-14rem)] lg:overflow-y-auto"
      >
      <Surface
        elevation="raised"
        padding="md"
        className="space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2.5">
          <Badge tone="brand">{SECTION_LABELS[currentPassage.sectionCode]}</Badge>
          {!examStrictMode && selectedSnippet && onAskAiLongSentence && (
            <Button
              size="xs"
              variant="primary"
              onClick={() => onAskAiLongSentence(currentPassage, selectedSnippet)}
            >
              AI 拆解选中长难句
            </Button>
          )}
        </div>

        <div className="space-y-4 font-serif text-reading leading-[1.82] text-ink">
          {currentPassage.paragraphs.map((para, idx) => {
            const pLabel = para.label ?? `P${idx + 1}`
            return (
              <div
                key={idx}
                data-para-label={pLabel}
                className={cn(
                  'rounded-ctl transition-colors',
                  highlightedPara === pLabel && 'bg-accent-soft/45 p-2'
                )}
              >
                <p>
                  {para.label && (
                    <span className="mr-2 font-mono text-caption font-semibold text-ink-3">
                      [{para.label}]
                    </span>
                  )}
                  <LookupableText
                    text={para.textEn}
                    disabled={examStrictMode}
                    clickLookup={!examStrictMode}
                  />
                </p>
              </div>
            )
          })}
        </div>
      </Surface>
      </div>

      {/* 右栏：5 道选择题 */}
      <div className="space-y-3 lg:col-span-5 lg:max-h-[calc(100vh-14rem)] lg:overflow-y-auto lg:pr-1">
        {currentPassage.questions.map((q) => {
          const sel = answers[q.id] ?? null
          const res = resultMap.get(q.id)
          const opts = q.options ?? []
          const focus = optionFocusByQuestionId.get(q.id) ?? EMPTY_OPTION_FOCUS
          const isFlagged = !!flaggedQuestions?.[q.id]
          const isExpOpen = !!expandedExplanations[q.id]

          const isFocused = !readonly && q.id === effectiveFocusedQId
          return (
            <div
              key={q.id}
              data-reading-q-id={q.id}
              onClick={() => setFocusedQuestionId(q.id)}
            >
              <Surface
                elevation="raised"
                padding="md"
                className={cn('space-y-3', isFocused && 'ring-1 ring-accent/40')}
              >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="tnum font-mono text-fine font-bold text-accent">
                    Q{q.qNo}
                  </span>
                  {res && (
                    <Badge tone={res.isCorrect ? 'ok' : 'bad'}>
                      {res.isCorrect ? '正确' : `错 · 正解 ${res.answerLabel}`}
                    </Badge>
                  )}
                </div>
                {onToggleFlag && !readonly && (
                  <button
                    type="button"
                    aria-label={`标记第 ${q.qNo} 题`}
                    onClick={() => onToggleFlag(q.id)}
                    className={cn(
                      'rounded-sm p-1 transition-colors',
                      isFlagged ? 'text-warn' : 'text-ink-4 hover:text-ink-2'
                    )}
                  >
                    <FlagIcon size="xs" filled={isFlagged} />
                  </button>
                )}
              </div>

              <p className="font-serif text-reading-stem font-medium leading-[1.65] text-ink">
                <LookupableText
                  text={q.stem}
                  questionId={q.id}
                  disabled={examStrictMode}
                  clickLookup={!examStrictMode}
                />
              </p>
              {readonly && q.stemZh && <p className="text-fine leading-relaxed text-ink-3">{q.stemZh}</p>}

              <div className="space-y-1.5">
                {opts.map((opt) => {
                  const isPicked = sel === opt.label
                  const isAnswer = res?.answerLabel === opt.label
                  return (
                    <button
                      key={opt.label}
                      type="button"
                      disabled={readonly}
                      onClick={() => {
                        if (readonly || isRecentWordLookupInteraction()) return
                        onSelectAnswer(q.id, isPicked ? null : opt.label)
                      }}
                      className={cn(
                        'flex w-full items-start gap-2.5 rounded-ctl border px-3 py-2.5 text-left transition-colors',
                        res
                          ? isAnswer
                            ? 'border-ok bg-ok-soft text-ok'
                            : isPicked
                              ? 'border-bad bg-bad-soft text-bad'
                              : 'border-line bg-surface'
                          : isPicked
                            ? 'border-accent bg-accent-soft text-ink ring-1 ring-accent/30'
                            : 'border-line bg-surface-sunken/40 hover:border-accent/50'
                      )}
                    >
                      <span
                        className={cn(
                          'mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-sm font-mono text-fine font-semibold',
                          isPicked && !res
                            ? 'bg-accent text-accent-ink'
                            : 'bg-surface-sunken text-ink-2'
                        )}
                      >
                        {opt.label}
                      </span>
                      <span className="flex-1 font-serif text-reading-option leading-[1.65] text-ink">
                        <LookupableText
                          text={opt.content}
                          questionId={q.id}
                          disabled={examStrictMode}
                          clickLookup={!examStrictMode}
                          highlightFocus={!examStrictMode && highlightOptionFocus}
                          focusWords={focus.focusByLabel[opt.label]}
                          sharedWords={focus.sharedWords}
                        />
                      </span>
                    </button>
                  )
                })}
              </div>

              {readonly && (
                <div className="flex flex-wrap items-center gap-2 border-t border-line pt-2">
                  {res?.explanation && (
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={() =>
                        setExpandedExplanations((prev) => ({ ...prev, [q.id]: !prev[q.id] }))
                      }
                    >
                      {isExpOpen ? '收起解析' : '查看真题解析'}
                    </Button>
                  )}
                  {onAskAiQuestion && (
                    <Button
                      size="xs"
                      variant="outline"
                      onClick={() => onAskAiQuestion(currentPassage, q)}
                    >
                      AI 长难句与选项精析
                    </Button>
                  )}
                </div>
              )}

              {readonly && res?.explanation && (
                <Collapsible open={isExpOpen} unmountOnClose>
                  <div className="rounded-ctl border border-line bg-surface-sunken/50 p-3 text-fine">
                    <MarkdownView text={res.explanation} />
                  </div>
                </Collapsible>
              )}
              </Surface>
            </div>
          )
        })}
      </div>
    </div>
  )

  const currentAnsweredCount = currentQuestions.filter((q) => Boolean(answers[q.id])).length

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {passages.length > 1 && onChangeSection ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {passages.map((p) => {
              const answeredCount = p.questions.filter((q) => Boolean(answers[q.id])).length
              const isCur = p.sectionCode === currentPassage.sectionCode
              return (
                <button
                  key={p.sectionCode}
                  type="button"
                  onClick={() => onChangeSection(p.sectionCode)}
                  className={cn(
                    'inline-flex min-h-8 items-center gap-2 rounded-ctl border px-3 py-1 text-fine font-medium transition-colors',
                    isCur
                      ? 'border-accent bg-accent-soft text-accent'
                      : 'border-line bg-surface text-ink-2 hover:bg-surface-sunken'
                  )}
                >
                  <span>{SECTION_LABELS[p.sectionCode]}</span>
                  <span className="tnum font-mono text-caption opacity-80">
                    {answeredCount}/{p.questions.length}
                  </span>
                </button>
              )
            })}
          </div>
        ) : (
          <span className="tnum text-caption text-ink-3">
            本篇已答 {currentAnsweredCount}/{currentQuestions.length} 题
            {!readonly &&
              ` · J/K 切题${currentPassage.passageType === 'careful' ? ' · A–D 选答' : ''}`}
          </span>
        )}

        <ReadingTypographyPopover />
      </div>

      {currentPassage.passageType === 'banked_cloze' && renderSectionA()}
      {currentPassage.passageType === 'matching' && renderSectionB()}
      {currentPassage.passageType === 'careful' && renderSectionC()}
    </div>
  )
}
