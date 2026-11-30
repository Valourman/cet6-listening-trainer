import { useEffect, useImperativeHandle, useMemo, useRef, useState, type Ref } from 'react'
import type { WtSetDetail, WtTaskType } from '@shared/types/domain'
import { cn } from '../../lib/cn'
import { useSettingsStore } from '../../stores/settings.store'
import LookupableText from '../vocab/LookupableText'
import {
  Badge,
  Button,
  CheckCircleIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  EyeIcon,
  SparklesIcon,
  Surface,
  Textarea
} from '../ui'

export interface WtGuidedEditorHandle {
  insertSnippet: (snippet: string) => void
}

interface WtGuidedEditorProps {
  setDetail: WtSetDetail
  taskType: WtTaskType
  draft: string
  syncRevision: number
  isCet4: boolean
  onDraftChange: (nextDraft: string) => void
  onAskAi: (question: string) => void
  ref?: Ref<WtGuidedEditorHandle>
}

function countWords(text: string): number {
  const t = text.trim()
  return t ? t.split(/\s+/).filter(Boolean).length : 0
}

function splitParagraphs(text: string): [string, string, string] {
  const trimmed = text.trim()
  if (!trimmed) return ['', '', '']
  const blocks = trimmed
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean)
  if (blocks.length >= 3) {
    return [blocks[0]!, blocks[1]!, blocks.slice(2).join('\n\n')]
  }
  if (blocks.length === 2) {
    return [blocks[0]!, blocks[1]!, '']
  }
  const lines = trimmed
    .split(/\n/)
    .map((l) => l.trim())
    .filter(Boolean)
  if (lines.length >= 3) {
    return [lines[0]!, lines[1]!, lines.slice(2).join('\n')]
  }
  return [blocks[0] ?? trimmed, '', '']
}

function splitTranslationSentences(text: string, targetCount: number): string[] {
  const out = Array.from({ length: targetCount }, () => '')
  const trimmed = text.trim()
  if (!trimmed || targetCount <= 0) return out
  const parts = trimmed
    .split(/(?<=[.!?])\s+(?=[A-Z"“])/)
    .map((s) => s.trim())
    .filter(Boolean)
  for (let i = 0; i < Math.min(parts.length, targetCount); i++) {
    out[i] = parts[i]!
  }
  if (parts.length > targetCount) {
    out[targetCount - 1] = [out[targetCount - 1], ...parts.slice(targetCount)].join(' ')
  }
  return out
}

const PARA_TITLES = [
  { label: '第 1 段 · 引入立论', cet4Hint: '建议 30–45 词', cet6Hint: '建议 40–55 词' },
  { label: '第 2 段 · 深度论证', cet4Hint: '建议 65–90 词', cet6Hint: '建议 80–110 词' },
  { label: '第 3 段 · 总结升华', cet4Hint: '建议 30–45 词', cet6Hint: '建议 40–55 词' }
] as const

export default function WtGuidedEditor({
  setDetail,
  taskType,
  draft,
  syncRevision,
  isCet4,
  onDraftChange,
  onAskAi,
  ref
}: WtGuidedEditorProps): React.JSX.Element {
  const clickWordLookup = useSettingsStore((s) => s.clickWordLookup)

  // ---- 写作：三段引导模式 ----
  const [paras, setParas] = useState<[string, string, string]>(() => splitParagraphs(draft))
  const [activeParaIdx, setActiveParaIdx] = useState<0 | 1 | 2>(0)
  const [openGuides, setOpenGuides] = useState<Record<number, boolean>>({ 0: true })

  // ---- 翻译：逐句精练模式 ----
  const units = setDetail.translation.units
  const unitsLen = units.length
  const [sentIdx, setSentIdx] = useState(0)
  const [sentDrafts, setSentDrafts] = useState<string[]>(() =>
    splitTranslationSentences(draft, unitsLen)
  )
  const [showSkeleton, setShowSkeleton] = useState(false)
  const [showGrammar, setShowGrammar] = useState(false)
  const [showRefEn, setShowRefEn] = useState(false)

  const draftRef = useRef(draft)
  draftRef.current = draft
  const taskTypeRef = useRef(taskType)
  taskTypeRef.current = taskType
  const onDraftChangeRef = useRef(onDraftChange)
  onDraftChangeRef.current = onDraftChange
  const parasRef = useRef<[string, string, string]>(paras)
  const activeParaIdxRef = useRef<0 | 1 | 2>(activeParaIdx)
  const sentIdxRef = useRef(sentIdx)
  const sentDraftsRef = useRef<string[]>(sentDrafts)

  // 切换套卷、题型或外部加载草稿时重新拆分初始化
  useEffect(() => {
    const nextParas = splitParagraphs(draftRef.current)
    const nextSentDrafts = splitTranslationSentences(draftRef.current, unitsLen)
    parasRef.current = nextParas
    sentDraftsRef.current = nextSentDrafts
    activeParaIdxRef.current = 0
    sentIdxRef.current = 0
    setParas(nextParas)
    setActiveParaIdx(0)
    setSentDrafts(nextSentDrafts)
    setSentIdx(0)
    setShowSkeleton(false)
    setShowGrammar(false)
    setShowRefEn(false)
  }, [setDetail.id, taskType, syncRevision, unitsLen])

  useImperativeHandle(
    ref,
    () => ({
      insertSnippet: (snippet: string) => {
        const appendSnippet = (prev: string): string => {
          if (!prev) return `${snippet} `
          const spacer = /[\s\n]$/.test(prev) ? '' : ' '
          return `${prev}${spacer}${snippet} `
        }
        if (taskTypeRef.current === 'writing') {
          const idx = activeParaIdxRef.current
          const next: [string, string, string] = [...parasRef.current] as [string, string, string]
          next[idx] = appendSnippet(next[idx])
          parasRef.current = next
          setParas(next)
          const assembled = next.map((p) => p.trim()).filter(Boolean).join('\n\n')
          onDraftChangeRef.current(assembled)
        } else {
          const idx = sentIdxRef.current
          const next = [...sentDraftsRef.current]
          if (idx >= 0 && idx < next.length) {
            next[idx] = appendSnippet(next[idx] ?? '')
            sentDraftsRef.current = next
            setSentDrafts(next)
            const assembled = next.map((s) => s.trim()).filter(Boolean).join(' ')
            onDraftChangeRef.current(assembled)
          }
        }
      }
    }),
    []
  )

  const activeUnit = units[sentIdx] ?? units[0]
  const filledSentencesCount = useMemo(
    () => sentDrafts.filter((s) => s.trim().length > 0).length,
    [sentDrafts]
  )

  const handleParaChange = (idx: 0 | 1 | 2, val: string): void => {
    const next: [string, string, string] = [...parasRef.current] as [string, string, string]
    next[idx] = val
    parasRef.current = next
    activeParaIdxRef.current = idx
    setParas(next)
    setActiveParaIdx(idx)
    const assembled = next.map((p) => p.trim()).filter(Boolean).join('\n\n')
    onDraftChange(assembled)
  }

  const handleInsertOpeningToPara1 = (): void => {
    const opening = setDetail.writing.openingSentence.trim()
    if (!opening) return
    const p1 = parasRef.current[0].trim()
    if (p1.startsWith(opening)) return
    const nextP1 = p1 ? `${opening} ${p1}` : `${opening} `
    handleParaChange(0, nextP1)
  }

  const handleSentenceChange = (idx: number, val: string): void => {
    const next = [...sentDraftsRef.current]
    next[idx] = val
    sentDraftsRef.current = next
    setSentDrafts(next)
    const assembled = next.map((s) => s.trim()).filter(Boolean).join(' ')
    onDraftChange(assembled)
  }

  const goSentence = (idx: number): void => {
    const clamped = Math.max(0, Math.min(units.length - 1, idx))
    sentIdxRef.current = clamped
    setSentIdx(clamped)
    setShowSkeleton(false)
    setShowGrammar(false)
    setShowRefEn(false)
  }

  if (taskType === 'writing') {
    const guides = setDetail.writing.paragraphGuides ?? []
    return (
      <div className="space-y-3">
        {PARA_TITLES.map((meta, idx) => {
          const i = idx as 0 | 1 | 2
          const text = paras[i]
          const wc = countWords(text)
          const guideText = guides[i]
          const guideOpen = Boolean(openGuides[i])
          const isActivePara = activeParaIdx === i

          return (
            <div
              key={meta.label}
              className={cn(
                'space-y-2 rounded-ctl border p-3 transition-colors',
                isActivePara
                  ? 'border-accent/45 bg-surface-sunken/85'
                  : 'border-line bg-surface-sunken/70'
              )}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-fine font-semibold text-ink">{meta.label}</span>
                  <Badge tone="neutral">{isCet4 ? meta.cet4Hint : meta.cet6Hint}</Badge>
                  <span className="tnum font-mono text-caption text-ink-3">{wc} 词</span>
                </div>
                <div className="flex items-center gap-1.5">
                  {i === 0 && setDetail.writing.openingSentence && (
                    <Button size="xs" variant="subtle" onClick={handleInsertOpeningToPara1}>
                      填入首句
                    </Button>
                  )}
                  {guideText && (
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={() =>
                        setOpenGuides((prev) => ({ ...prev, [i]: !prev[i] }))
                      }
                    >
                      {guideOpen ? '收起思路句架' : '看本段思路句架'}
                    </Button>
                  )}
                  {text.trim() && (
                    <Button
                      size="xs"
                      variant="ghost"
                      leftIcon={<SparklesIcon size="xs" />}
                      onClick={() =>
                        onAskAi(
                          `请帮我单独点评并润色【第 ${i + 1} 段】（要求符合${isCet4 ? 'CET-4' : 'CET-6'}评分标准）：\n${text.trim()}`
                        )
                      }
                    >
                      AI 点评本段
                    </Button>
                  )}
                </div>
              </div>

              {guideText && guideOpen && (
                <div className="selectable rounded-sm border border-accent/25 bg-accent-soft/45 px-2.5 py-2 text-caption leading-relaxed text-ink-2">
                  {guideText}
                </div>
              )}

              <Textarea
                aria-label={`${meta.label} 输入框`}
                value={text}
                onFocus={() => {
                  activeParaIdxRef.current = i
                  setActiveParaIdx(i)
                }}
                onChange={(e) => handleParaChange(i, e.target.value)}
                rows={i === 1 ? 5 : 3}
                placeholder={`在此撰写${meta.label}，写完会自动合并为完整作文…`}
                className="resize-y border-line bg-canvas p-3 font-sans text-reading leading-[1.65] text-ink focus:bg-surface"
              />
            </div>
          )
        })}
      </div>
    )
  }

  // ---- 翻译逐句精练视图 ----
  if (!activeUnit) {
    return (
      <Surface elevation="sunken" padding="md" className="text-center text-fine text-ink-3">
        当前套卷暂未拆出逐句精练单元，请切换回「整篇翻译」作答。
      </Surface>
    )
  }

  const currentSentenceDraft = sentDrafts[sentIdx] ?? ''
  const currentWords = countWords(currentSentenceDraft)

  return (
    <div className="space-y-3">
      {/* 句号快速导航条 */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-ctl border border-line bg-surface-sunken px-3 py-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {units.map((u, idx) => {
            const filled = (sentDrafts[idx] ?? '').trim().length > 0
            const active = idx === sentIdx
            return (
              <button
                key={u.seq}
                type="button"
                onClick={() => goSentence(idx)}
                className={cn(
                  'tnum inline-flex h-7 min-w-7 items-center justify-center gap-1 rounded-sm border px-2 font-mono text-caption font-medium transition-colors',
                  active
                    ? 'border-accent bg-accent text-accent-ink'
                    : filled
                      ? 'border-ok/40 bg-ok-soft text-ok hover:border-ok'
                      : 'border-line bg-surface text-ink-2 hover:border-line-strong hover:text-ink'
                )}
              >
                {filled && !active && <CheckCircleIcon size="xs" />}
                {idx + 1}
              </button>
            )
          })}
        </div>
        <span className="tnum font-mono text-caption text-ink-3">
          已完成 {filledSentencesCount}/{units.length} 句
        </span>
      </div>

      {/* 当前中文句 + 渐进提示 */}
      <div className="space-y-3 rounded-ctl border border-line bg-surface-sunken/70 p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Badge tone="sectionA" className="tnum">
            第 {sentIdx + 1} / {units.length} 句
          </Badge>
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              size="xs"
              variant={showSkeleton ? 'primary' : 'subtle'}
              onClick={() => setShowSkeleton((v) => !v)}
            >
              {showSkeleton ? '隐藏主干提示' : '定主干 / 降级提示'}
            </Button>
            <Button
              size="xs"
              variant={showGrammar ? 'primary' : 'subtle'}
              onClick={() => setShowGrammar((v) => !v)}
            >
              {showGrammar ? '隐藏语法点' : '语法避坑'}
            </Button>
            <Button
              size="xs"
              variant={showRefEn ? 'primary' : 'outline'}
              leftIcon={<EyeIcon size="xs" />}
              onClick={() => setShowRefEn((v) => !v)}
            >
              {showRefEn ? '隐藏参考译句' : '对照参考译句'}
            </Button>
          </div>
        </div>

        <p className="selectable text-body font-medium leading-relaxed text-ink">
          {activeUnit.sentenceCn}
        </p>

        {showSkeleton && (activeUnit.skeleton || activeUnit.subordination) && (
          <div className="space-y-1.5 rounded-sm border border-line bg-surface p-2.5 text-fine leading-relaxed text-ink-2">
            {activeUnit.skeleton && (
              <p className="selectable whitespace-pre-line">
                <span className="font-semibold text-ink">• 定主干：</span>
                {activeUnit.skeleton}
              </p>
            )}
            {activeUnit.subordination && (
              <p className="selectable whitespace-pre-line">
                <span className="font-semibold text-ink">• 做降级：</span>
                {activeUnit.subordination}
              </p>
            )}
          </div>
        )}

        {showGrammar && activeUnit.grammar && (
          <div className="selectable whitespace-pre-line rounded-sm border border-warn/30 bg-warn-soft/50 p-2.5 text-fine leading-relaxed text-ink-2">
            <span className="font-semibold text-ink">• 语法与搭配避坑：</span>
            {activeUnit.grammar}
          </div>
        )}

        {showRefEn && activeUnit.translationEn && (
          <div className="rounded-sm border border-accent/30 bg-accent-soft/50 p-2.5 font-mono text-fine text-accent">
            <p className="mb-1 font-sans text-caption font-medium text-ink-3">
              参考译句（点击单词可查词）：
            </p>
            <LookupableText text={activeUnit.translationEn} clickLookup={clickWordLookup} />
          </div>
        )}

        <Textarea
          aria-label={`第 ${sentIdx + 1} 句英文翻译输入框`}
          value={currentSentenceDraft}
          onChange={(e) => handleSentenceChange(sentIdx, e.target.value)}
          rows={4}
          placeholder={`请翻译第 ${sentIdx + 1} 句，完成后会自动拼入整篇译文…`}
          className="resize-y border-line bg-canvas p-3 font-sans text-reading leading-[1.65] text-ink focus:bg-surface"
        />

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Button
              size="xs"
              variant="subtle"
              disabled={sentIdx === 0}
              leftIcon={<ChevronLeftIcon size="xs" />}
              onClick={() => goSentence(sentIdx - 1)}
            >
              上一句
            </Button>
            <Button
              size="xs"
              variant="subtle"
              disabled={sentIdx >= units.length - 1}
              rightIcon={<ChevronRightIcon size="xs" />}
              onClick={() => goSentence(sentIdx + 1)}
            >
              下一句
            </Button>
            <span className="tnum ml-1 font-mono text-caption text-ink-3">
              本句 {currentWords} 词
            </span>
          </div>

          <Button
            size="xs"
            variant="outline"
            disabled={!currentSentenceDraft.trim()}
            leftIcon={<SparklesIcon size="xs" />}
            onClick={() =>
              onAskAi(
                `请逐词点评我翻译的第 ${sentIdx + 1} 句（指出主干、时态、介词/单复数及更地道改法）：\n中文原句：${activeUnit.sentenceCn}\n我的译文：${currentSentenceDraft.trim()}`
              )
            }
          >
            AI 点评此句
          </Button>
        </div>
      </div>
    </div>
  )
}
