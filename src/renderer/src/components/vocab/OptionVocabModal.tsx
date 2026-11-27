import { useEffect, useMemo, useState } from 'react'
import type {
  OptionScanWord,
  PaperOptionScanResult,
  SectionCode,
  VocabLevel
} from '@shared/types/domain'
import { call } from '../../lib/ipc'
import { cn } from '../../lib/cn'
import {
  Badge,
  BookOpenIcon,
  Button,
  CheckCircleIcon,
  Dialog,
  EmptyState,
  IconButton,
  InlineAlert,
  Segmented,
  Spinner,
  VolumeIcon,
  toast
} from '../ui'

interface OptionVocabModalProps {
  open: boolean
  onClose: () => void
  paperTitle: string
  scanData: PaperOptionScanResult | null
  loading: boolean
  error: string | null
  onReload: () => void
  onAdded?: () => void
}

type SectionFilter = 'all' | SectionCode
type LevelFilter = 'focus' | 'cet4up' | 'all'

const LEVEL_BADGE: Record<VocabLevel, { text: string; tone: 'neutral' | 'brand' | 'warn' | 'ok' }> = {
  basic: { text: '基础', tone: 'neutral' },
  cet4: { text: 'CET-4', tone: 'ok' },
  cet6: { text: 'CET-6', tone: 'brand' },
  advanced: { text: '进阶', tone: 'warn' },
  phrase: { text: '短语', tone: 'brand' }
}

export default function OptionVocabModal({
  open,
  onClose,
  paperTitle,
  scanData,
  loading,
  error,
  onReload,
  onAdded
}: OptionVocabModalProps): React.JSX.Element {
  const [sectionFilter, setSectionFilter] = useState<SectionFilter>('all')
  const [levelFilter, setLevelFilter] = useState<LevelFilter>('focus')
  const [hideKnown, setHideKnown] = useState(true)
  const [selectedWords, setSelectedWords] = useState<Set<string>>(() => new Set())
  const [adding, setAdding] = useState(false)

  const filteredWords = useMemo<OptionScanWord[]>(() => {
    if (!scanData) return []
    return scanData.words.filter((item) => {
      if (sectionFilter !== 'all' && item.firstSection !== sectionFilter) {
        return false
      }
      if (levelFilter === 'focus') {
        if (item.level === 'basic' || item.level === 'cet4') return false
      } else if (levelFilter === 'cet4up') {
        if (item.level === 'basic') return false
      }
      if (hideKnown && (item.inVocab || item.mastered)) {
        return false
      }
      return true
    })
  }, [scanData, sectionFilter, levelFilter, hideKnown])

  // 默认勾选未收录的重点词，方便一键入库
  useEffect(() => {
    if (!open) return
    const next = new Set<string>()
    for (const item of filteredWords) {
      if (!item.inVocab) next.add(item.word)
    }
    setSelectedWords(next)
  }, [open, sectionFilter, levelFilter, hideKnown, filteredWords])

  const addableFiltered = useMemo(
    () => filteredWords.filter((w) => !w.inVocab),
    [filteredWords]
  )

  const allAddableSelected =
    addableFiltered.length > 0 && addableFiltered.every((w) => selectedWords.has(w.word))

  const toggleWord = (word: string): void => {
    setSelectedWords((prev) => {
      const next = new Set(prev)
      if (next.has(word)) next.delete(word)
      else next.add(word)
      return next
    })
  }

  const toggleSelectAll = (): void => {
    if (allAddableSelected) {
      setSelectedWords(new Set())
    } else {
      setSelectedWords(new Set(addableFiltered.map((w) => w.word)))
    }
  }

  const handlePronounce = (word: string): void => {
    try {
      const u = new SpeechSynthesisUtterance(word)
      u.lang = 'en-US'
      window.speechSynthesis.speak(u)
    } catch {
      // ignore
    }
  }

  const handleBatchAdd = async (): Promise<void> => {
    const targets = filteredWords.filter((w) => !w.inVocab && selectedWords.has(w.word))
    if (targets.length === 0 || adding) return
    setAdding(true)
    try {
      const res = await call(() =>
        window.api.vocab.addBatch(
          targets.map((w) => ({
            word: w.word,
            phonetic: w.phonetic,
            definition: w.definition,
            sourceQuestionId: w.firstQuestionId,
            sourceContext: w.sampleOption
          }))
        )
      )
      toast.success(`已将 ${res.added} 个选项生词加入生词本${res.skipped > 0 ? `（跳过 ${res.skipped} 个已存在）` : ''}`)
      onReload()
      onAdded?.()
    } catch (err) {
      toast.error(`批量加入失败：${err instanceof Error ? err.message : String(err)}`)
    } finally {
      setAdding(false)
    }
  }

  const selectedCount = addableFiltered.filter((w) => selectedWords.has(w.word)).length

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      title="听前选项生词扫盲卡"
      description={`${paperTitle} · 纯离线毫秒扫描选项词汇与短语，先扫盲再开听`}
      bodyClassName="max-h-[68vh] py-4"
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-3">
          <span className="tnum font-mono text-caption text-ink-3">
            当前展示 {filteredWords.length} 词 · 可新收录 {addableFiltered.length} 词
          </span>
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" onClick={onClose}>
              关闭
            </Button>
            <Button
              variant="primary"
              size="sm"
              loading={adding}
              disabled={selectedCount === 0 || adding}
              onClick={() => void handleBatchAdd()}
            >
              一键加入生词本（{selectedCount}）
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-line pb-3">
          <Segmented
            size="sm"
            aria-label="按 Section 筛选"
            value={sectionFilter}
            onChange={setSectionFilter}
            options={[
              { label: '全卷', value: 'all' },
              { label: 'Section A', value: 'A' },
              { label: 'Section B', value: 'B' },
              { label: 'Section C', value: 'C' }
            ]}
          />

          <Segmented
            size="sm"
            aria-label="词汇难度筛选"
            value={levelFilter}
            onChange={setLevelFilter}
            options={[
              { label: '重点 (CET6+进阶+短语)', value: 'focus' },
              { label: '含 CET-4', value: 'cet4up' },
              { label: '全部实词', value: 'all' }
            ]}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-caption">
          <div className="flex items-center gap-3">
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-ink-2">
              <input
                type="checkbox"
                checked={hideKnown}
                onChange={(e) => setHideKnown(e.target.checked)}
                className="h-3.5 w-3.5 rounded-xs accent-accent"
              />
              <span>隐藏生词本已有 / 已熟练</span>
            </label>
          </div>

          {addableFiltered.length > 0 && (
            <Button size="xs" variant="ghost" onClick={toggleSelectAll}>
              {allAddableSelected ? '取消全选' : `全选本页 (${addableFiltered.length})`}
            </Button>
          )}
        </div>

        {loading && (
          <div className="flex items-center justify-center gap-2 py-12 text-fine text-ink-3">
            <Spinner />
            正在离线扫描本卷选项生词…
          </div>
        )}

        {error && (
          <InlineAlert
            tone="bad"
            action={
              <Button size="xs" variant="subtle" onClick={onReload}>
                重试
              </Button>
            }
          >
            扫描失败：{error}
          </InlineAlert>
        )}

        {!loading && !error && filteredWords.length === 0 && (
          <EmptyState
            compact
            icon={<BookOpenIcon size="md" />}
            title="当前筛选下没有待扫盲生词"
            hint="你可以切换为「含 CET-4 / 全部实词」或取消勾选「隐藏生词本已有」。"
          />
        )}

        {!loading && !error && filteredWords.length > 0 && (
          <ul className="divide-y divide-line rounded-ctl border border-line bg-surface-sunken/40">
            {filteredWords.map((item) => {
              const badge = LEVEL_BADGE[item.level] ?? LEVEL_BADGE.cet6
              const checked = selectedWords.has(item.word)
              return (
                <li
                  key={item.word}
                  className={cn(
                    'flex items-start gap-3 px-3.5 py-2.5 transition-colors',
                    item.inVocab ? 'opacity-70' : 'hover:bg-surface-sunken'
                  )}
                >
                  <label className="mt-1 inline-flex cursor-pointer items-center">
                    <input
                      type="checkbox"
                      disabled={item.inVocab}
                      checked={item.inVocab ? true : checked}
                      onChange={() => toggleWord(item.word)}
                      aria-label={`选择生词 ${item.word}`}
                      className="h-4 w-4 rounded-xs accent-accent disabled:opacity-50"
                    />
                  </label>

                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span lang="en" className="selectable font-serif text-body font-semibold text-ink">
                        {item.word}
                      </span>
                      {item.phonetic && (
                        <span className="selectable font-mono text-caption text-ink-3">
                          {item.phonetic}
                        </span>
                      )}
                      <IconButton
                        label={`朗读 ${item.word}`}
                        size="sm"
                        onClick={() => handlePronounce(item.word)}
                      >
                        <VolumeIcon size="xs" />
                      </IconButton>
                      <Badge tone={badge.tone} className="text-micro">
                        {badge.text}
                      </Badge>
                      <span className="tnum font-mono text-micro text-ink-3">
                        {item.qNos.map((n) => `Q${String(n).padStart(2, '0')}`).join(' · ')}
                      </span>
                      {item.inVocab && (
                        <Badge tone={item.mastered ? 'ok' : 'neutral'} className="ml-auto gap-1 text-micro">
                          <CheckCircleIcon size="xs" />
                          {item.mastered ? '已熟练' : '已在生词本'}
                        </Badge>
                      )}
                    </div>

                    <p className="selectable text-fine leading-relaxed text-ink-2">
                      {item.definition}
                    </p>
                    <p lang="en" className="selectable truncate text-caption text-ink-3">
                      原选项：{item.sampleOption}
                    </p>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </Dialog>
  )
}
