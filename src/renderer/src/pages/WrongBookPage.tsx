import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type {
  DrillComposeResult,
  DrillFilter,
  MasteredLevel,
  QuestionType,
  SectionCode,
  WrongBookItem,
  WrongBookQuery
} from '@shared/types/domain'
import { call, IpcError, toIpcError } from '../lib/ipc'
import { runViewTransition } from '../lib/view-transition'
import { PageHeader, PageLoadingState } from '../components/layout'
import {
  Button,
  CheckIcon,
  EmptyState,
  InlineAlert,
  PlayIcon,
  Spinner,
  toast
} from '../components/ui'
import {
  DrillConfigModal,
  FilterBar,
  ReviewMode,
  WrongItemCard,
  deriveWrongItemMeta,
  extractYearFromTitle,
  type WrongBookPatchInput
} from '../components/wrongbook'
import DrillPage from './DrillPage'

interface WrongBookPageProps {
  onGoLibrary: () => void
  onOpenSettings?: () => void
}

export default function WrongBookPage({
  onGoLibrary,
  onOpenSettings
}: WrongBookPageProps): React.JSX.Element {
  const [mastered, setMastered] = useState<string>('all')
  const [section, setSection] = useState<string>('all')
  const [year, setYear] = useState<string>('all')
  const [questionType, setQuestionType] = useState<string>('all')
  const [tag, setTag] = useState<string | null>(null)

  const [items, setItems] = useState<WrongBookItem[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [loadError, setLoadError] = useState<IpcError | null>(null)
  const [editError, setEditError] = useState<string | null>(null)

  const [showAll, setShowAll] = useState(false)
  const [expandedIds, setExpandedIds] = useState<Set<number>>(() => new Set())
  const [selectedIds, setSelectedIds] = useState<Set<number>>(() => new Set())
  const [mode, setMode] = useState<'list' | 'review' | 'drill'>('list')
  const [reviewQs, setReviewQs] = useState<WrongBookItem[]>([])
  const [isDrillModalOpen, setIsDrillModalOpen] = useState(false)
  const [quickDrilling, setQuickDrilling] = useState(false)
  const [drillResult, setDrillResult] = useState<DrillComposeResult | null>(null)
  const [lastDrillFilter, setLastDrillFilter] = useState<DrillFilter | null>(null)

  /** items 的同步镜像：编辑要在「上一次乐观更新之后」的基础上算 patch，不能只靠 props */
  const itemsRef = useRef<WrongBookItem[]>([])
  /** 只接受最新一次 list 的响应，避免快速切筛选时旧请求后到覆盖新结果 */
  const loadSeqRef = useRef(0)
  /** 同一题的写入串行化，防止后发先至让旧 patch 覆盖新 patch */
  const writeQueues = useRef(new Map<number, Promise<void>>())

  const query = useMemo<WrongBookQuery>(
    () => ({
      limit: 200,
      ...(mastered !== 'all' ? { mastered: Number(mastered) as MasteredLevel } : {}),
      ...(section !== 'all' ? { section: section as SectionCode } : {}),
      ...(tag ? { tag } : {})
    }),
    [mastered, section, tag]
  )

  const load = useCallback((q: WrongBookQuery) => {
    const seq = ++loadSeqRef.current
    setRefreshing(true)
    return call(() => window.api.wrongbook.list(q))
      .then((data) => {
        if (seq !== loadSeqRef.current) return
        itemsRef.current = data
        setItems(data)
        setLoadError(null)
      })
      .catch((e: unknown) => {
        if (seq === loadSeqRef.current) setLoadError(toIpcError(e))
      })
      .finally(() => {
        // 过期请求不能关掉 loading，否则新请求还在飞时界面会闪一下
        if (seq === loadSeqRef.current) {
          setLoading(false)
          setRefreshing(false)
        }
      })
  }, [])

  useEffect(() => {
    void load(query)
  }, [query, load])

  /**
   * 所有编辑的单一入口：函数式乐观更新 + 同题写入串行排队。
   */
  const updateItem = useCallback((questionId: number, input: WrongBookPatchInput): void => {
    const current = itemsRef.current.find((it) => it.questionId === questionId)
    if (!current) return

    const patch = typeof input === 'function' ? input(current) : input
    if (patch.mastered === undefined && patch.note === undefined && patch.tags === undefined) {
      return
    }
    const next: WrongBookItem = {
      ...current,
      ...(patch.mastered !== undefined ? { mastered: patch.mastered } : {}),
      ...(patch.note !== undefined ? { note: patch.note } : {}),
      ...(patch.tags !== undefined ? { tags: patch.tags } : {})
    }
    itemsRef.current = itemsRef.current.map((it) => (it.questionId === questionId ? next : it))
    setItems(itemsRef.current)

    const prev = writeQueues.current.get(questionId) ?? Promise.resolve()
    const task = prev
      .catch(() => undefined)
      .then(() => call(() => window.api.wrongbook.update(questionId, patch)))
      .then(() => setEditError(null))
      .catch((e: unknown) => setEditError(toIpcError(e).message))
    writeQueues.current.set(questionId, task)
  }, [])

  const toggleExpand = useCallback((id: number) => {
    setExpandedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  const availableTags = useMemo(() => {
    const set = new Set<string>()
    for (const item of items) {
      for (const t of item.tags) {
        if (t) set.add(t)
      }
    }
    return Array.from(set).sort()
  }, [items])

  const availableYears = useMemo(() => {
    const set = new Set<string>()
    for (const item of items) {
      const y = extractYearFromTitle(item.paperTitle)
      if (y) set.add(y)
    }
    return Array.from(set).sort((a, b) => Number(b) - Number(a))
  }, [items])

  const filteredItems = useMemo(() => {
    if (year === 'all' && questionType === 'all') return items
    return items.filter((item) => {
      const meta = deriveWrongItemMeta(item)
      if (year !== 'all' && meta.year !== year) return false
      if (questionType !== 'all' && meta.questionType !== questionType) return false
      return true
    })
  }, [items, year, questionType])

  // 列表过滤变化时剔除不再可见的选中项
  useEffect(() => {
    const visibleIds = new Set(filteredItems.map((it) => it.questionId))
    setSelectedIds((prev) => {
      let changed = false
      const next = new Set<number>()
      for (const id of prev) {
        if (visibleIds.has(id)) next.add(id)
        else changed = true
      }
      return changed ? next : prev
    })
  }, [filteredItems])

  const toggleSelect = useCallback((questionId: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(questionId)) next.delete(questionId)
      else next.add(questionId)
      return next
    })
  }, [])

  const allSelected =
    filteredItems.length > 0 && filteredItems.every((it) => selectedIds.has(it.questionId))

  const toggleSelectAll = (): void => {
    if (allSelected) {
      setSelectedIds(new Set())
    } else {
      setSelectedIds(new Set(filteredItems.map((it) => it.questionId)))
    }
  }

  const handleBatchMastered = (): void => {
    if (selectedIds.size === 0) return
    const targetIds = Array.from(selectedIds)
    for (const qId of targetIds) {
      updateItem(qId, { mastered: 2 })
    }
    setSelectedIds(new Set())
    toast.success(`已将 ${targetIds.length} 道错题标为已掌握`)
  }

  const handleReviewSelected = (): void => {
    const picked = filteredItems.filter((it) => selectedIds.has(it.questionId))
    if (picked.length === 0) return
    runViewTransition({
      kind: 'push',
      update: () => {
        setReviewQs(picked)
        setMode('review')
      }
    })
  }

  const handleStartDrill = useCallback(async (filter: DrillFilter): Promise<boolean> => {
    const res = await call(() => window.api.drill.compose(filter))
    if (!res.items || res.items.length === 0) {
      return false
    }
    runViewTransition({
      kind: 'push',
      skipIfModalOpen: false,
      update: () => {
        setLastDrillFilter(filter)
        setDrillResult(res)
        setIsDrillModalOpen(false)
        setMode('drill')
      }
    })
    return true
  }, [])

  const handleQuickDrill = async (): Promise<void> => {
    setQuickDrilling(true)
    setEditError(null)
    try {
      const filter: DrillFilter = {
        count: 10,
        ...(section !== 'all' ? { sections: [section as SectionCode] } : {}),
        ...(questionType !== 'all' ? { types: [questionType as QuestionType] } : {}),
        ...(tag ? { tags: [tag] } : {}),
        ...(mastered !== 'all' ? { mastered: [Number(mastered) as MasteredLevel] } : {})
      }
      const ok = await handleStartDrill(filter)
      if (!ok) {
        toast.info('当前筛选条件下暂无可组卷的错题，请调整筛选或使用自定义组卷')
      }
    } catch (e: unknown) {
      setEditError(`一键组卷失败：${toIpcError(e).message}`)
    } finally {
      setQuickDrilling(false)
    }
  }

  const startReview = (): void => {
    const nextQs = filteredItems.slice()
    runViewTransition({
      kind: 'push',
      update: () => {
        setReviewQs(nextQs)
        setMode('review')
      }
    })
  }

  const resetAllFilters = (): void => {
    setMastered('all')
    setSection('all')
    setYear('all')
    setQuestionType('all')
    setTag(null)
  }

  if (mode === 'drill' && drillResult) {
    return (
      <DrillPage
        key={drillResult.sessionId}
        initialDrill={drillResult}
        onOpenSettings={onOpenSettings}
        onExit={() => {
          runViewTransition({
            kind: 'pop',
            update: () => {
              setMode('list')
              setDrillResult(null)
            }
          })
          void load(query)
        }}
        onRestart={() => {
          if (!lastDrillFilter) {
            setMode('list')
            setDrillResult(null)
            setIsDrillModalOpen(true)
            void load(query)
            return
          }
          void handleStartDrill(lastDrillFilter)
            .then((ok) => {
              if (!ok) {
                setMode('list')
                setDrillResult(null)
                setEditError('当前筛选条件下暂无可练的错题，请重新调整组卷条件。')
                setIsDrillModalOpen(true)
                void load(query)
              }
            })
            .catch((e: unknown) => {
              setMode('list')
              setDrillResult(null)
              setEditError(`重新组卷失败：${toIpcError(e).message}`)
              void load(query)
            })
        }}
      />
    )
  }

  if (mode === 'review') {
    return (
      <ReviewMode
        questions={reviewQs}
        onExit={() =>
          runViewTransition({
            kind: 'pop',
            update: () => setMode('list')
          })
        }
        onUpdate={updateItem}
        onOpenSettings={onOpenSettings}
      />
    )
  }

  if (loading) {
    return <PageLoadingState title="正在读取错题本…" />
  }

  const hasClientFilter = year !== 'all' || questionType !== 'all'

  return (
    <div>
      <PageHeader
        eyebrow="Wrong Book"
        title="错题本"
        description="按掌握度、Section、年份、题型与标签回顾，重做更新掌握度"
        actions={
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Button
              variant={showAll ? 'outline' : 'ghost'}
              size="sm"
              aria-pressed={showAll}
              onClick={() => setShowAll((v) => !v)}
            >
              {showAll ? '收起已掌握' : '展开全部'}
            </Button>
            <Button
              variant="subtle"
              size="sm"
              onClick={() => setIsDrillModalOpen(true)}
              disabled={items.length === 0}
            >
              自适应组卷
            </Button>
            <Button
              variant="outline"
              size="sm"
              leftIcon={<PlayIcon size="xs" />}
              onClick={() => void handleQuickDrill()}
              loading={quickDrilling}
              disabled={filteredItems.length === 0}
            >
              一键组卷重练
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={startReview}
              disabled={filteredItems.length === 0}
            >
              快速复习
            </Button>
          </div>
        }
      />

      <div className="space-y-5">
        <div className="sticky top-0 z-20 -mx-2 border-b border-line bg-canvas px-2 py-2.5">
          <FilterBar
            mastered={mastered}
            section={section}
            year={year}
            questionType={questionType}
            tag={tag}
            availableYears={availableYears}
            availableTags={availableTags}
            filteredCount={filteredItems.length}
            totalCount={items.length}
            refreshing={refreshing}
            onMastered={setMastered}
            onSection={setSection}
            onYear={setYear}
            onQuestionType={setQuestionType}
            onTag={setTag}
          />
        </div>

        {loadError && (
          <InlineAlert
            tone="bad"
            action={
              <Button size="sm" variant="ghost" onClick={() => void load(query)}>
                重试
              </Button>
            }
          >
            加载失败：{loadError.message}
          </InlineAlert>
        )}

        {editError && (
          <InlineAlert tone="bad" onDismiss={() => setEditError(null)}>
            操作失败：{editError}
          </InlineAlert>
        )}

        {!loadError && items.length === 0 && (
          <EmptyState
            title="错题本还是空的"
            hint="去做一套真题，答错的题目会自动收进这里，方便集中回顾。"
            action={
              <Button variant="primary" onClick={onGoLibrary}>
                去做一套题
              </Button>
            }
          />
        )}

        {!loadError && items.length > 0 && filteredItems.length === 0 && hasClientFilter && (
          <EmptyState
            compact
            title="当前年份或题型筛选下暂无错题"
            hint="可以清空年份与题型筛选以查看全部错题。"
            action={
              <Button variant="outline" onClick={resetAllFilters}>
                重置筛选条件
              </Button>
            }
          />
        )}

        {filteredItems.length > 0 && (
          <>
            {/* 轻量批量操作栏 */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-ctl border border-line bg-surface px-4 py-2.5">
              <div className="flex items-center gap-3">
                <label className="inline-flex min-h-6 cursor-pointer items-center gap-2 text-fine text-ink-2">
                  <input
                    type="checkbox"
                    checked={allSelected}
                    onChange={toggleSelectAll}
                    className="h-4 w-4 rounded-xs border-line-strong accent-accent"
                  />
                  <span>全选当前列表</span>
                </label>
                <span className="tnum font-mono text-caption text-ink-3">
                  已选 {selectedIds.size} / {filteredItems.length} 题
                </span>
                {refreshing && <Spinner size="sm" />}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="xs"
                  variant="outline"
                  leftIcon={<CheckIcon size="xs" />}
                  disabled={selectedIds.size === 0}
                  onClick={handleBatchMastered}
                >
                  批量标为已掌握
                </Button>
                <Button
                  size="xs"
                  variant="subtle"
                  disabled={selectedIds.size === 0}
                  onClick={handleReviewSelected}
                >
                  重练选中题目
                </Button>
              </div>
            </div>

            <div className="space-y-3">
              {filteredItems.map((item) => (
                <WrongItemCard
                  key={item.questionId}
                  item={item}
                  expanded={showAll || item.mastered !== 2 || expandedIds.has(item.questionId)}
                  collapsible={!showAll && item.mastered === 2}
                  selected={selectedIds.has(item.questionId)}
                  onToggleSelect={() => toggleSelect(item.questionId)}
                  onToggle={() => toggleExpand(item.questionId)}
                  onUpdate={updateItem}
                  onOpenSettings={onOpenSettings}
                />
              ))}
            </div>
          </>
        )}
      </div>

      <DrillConfigModal
        isOpen={isDrillModalOpen}
        onClose={() => setIsDrillModalOpen(false)}
        availableTags={availableTags}
        onStartDrill={handleStartDrill}
      />
    </div>
  )
}
