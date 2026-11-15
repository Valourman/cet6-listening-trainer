import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type {
  MasteredLevel,
  SectionCode,
  WrongBookItem,
  WrongBookQuery
} from '@shared/types/domain'
import { call, IpcError, toIpcError } from '../lib/ipc'
import { cn } from '../lib/cn'
import { Button, EmptyState, Spinner } from '../components/ui'
import {
  DrillConfigModal,
  FilterBar,
  ReviewMode,
  WrongItemCard,
  type WrongBookPatchInput
} from '../components/wrongbook'
import DrillPage from './DrillPage'
import type { DrillComposeResult, DrillFilter } from '@shared/types/domain'

interface WrongBookPageProps {
  onGoLibrary: () => void
}

export default function WrongBookPage({ onGoLibrary }: WrongBookPageProps): React.JSX.Element {
  const [mastered, setMastered] = useState<string>('all')
  const [section, setSection] = useState<string>('all')
  const [tag, setTag] = useState<string | null>(null)

  const [items, setItems] = useState<WrongBookItem[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [loadError, setLoadError] = useState<IpcError | null>(null)
  const [editError, setEditError] = useState<string | null>(null)

  const [showAll, setShowAll] = useState(false)
  const [expandedIds, setExpandedIds] = useState<Set<number>>(() => new Set())
  const [mode, setMode] = useState<'list' | 'review' | 'drill'>('list')
  const [reviewQs, setReviewQs] = useState<WrongBookItem[]>([])
  const [isDrillModalOpen, setIsDrillModalOpen] = useState(false)
  const [drillResult, setDrillResult] = useState<DrillComposeResult | null>(null)
  const [lastDrillFilter, setLastDrillFilter] = useState<DrillFilter | null>(null)
  const [allTags, setAllTags] = useState<string[]>([])

  // 聚合全量错题标签（不受当前列表筛选条件限制）
  useEffect(() => {
    call(() => window.api.wrongbook.list({}))
      .then((data) => {
        const set = new Set<string>()
        for (const item of data) {
          for (const t of item.tags) {
            if (t) set.add(t)
          }
        }
        setAllTags(Array.from(set).sort())
      })
      .catch(() => {})
  }, [items])

  /** items 的同步镜像：编辑要在「上一次乐观更新之后」的基础上算 patch，不能只靠 props */
  const itemsRef = useRef<WrongBookItem[]>([])
  /** 只接受最新一次 list 的响应，避免快速切筛选时旧请求后到覆盖新结果 */
  const loadSeqRef = useRef(0)
  /** 同一题的写入串行化，防止后发先至让旧 patch 覆盖新 patch */
  const writeQueues = useRef(new Map<number, Promise<void>>())

  const query = useMemo<WrongBookQuery>(
    () => ({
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
   * 所有编辑的单一入口。
   *
   * 两件事必须同时做，缺一个都还会丢标签：
   * 1. patch 用函数形式从 itemsRef 的**最新乐观状态**算出（连点两个标签时第二个包含第一个）
   * 2. 同一题的 IPC 写入排队，保证后算出的 patch 后到达
   *
   * 成功后就地更新本地 state，不整页重拉；失败显式提示（不回滚乐观更新，用户可重试）。
   */
  const updateItem = useCallback((questionId: number, input: WrongBookPatchInput): void => {
    const current = itemsRef.current.find((it) => it.questionId === questionId)
    if (!current) return

    const patch = typeof input === 'function' ? input(current) : input
    // 空 patch 会被后端的「至少改一个字段」校验拒绝，别发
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

  const handleStartDrill = useCallback(async (filter: DrillFilter): Promise<boolean> => {
    const res = await call(() => window.api.drill.compose(filter))
    if (!res.items || res.items.length === 0) {
      return false
    }
    setLastDrillFilter(filter)
    setDrillResult(res)
    setIsDrillModalOpen(false)
    setMode('drill')
    return true
  }, [])

  const startReview = (): void => {
    setReviewQs(items.slice())
    setMode('review')
  }

  if (mode === 'drill' && drillResult) {
    return (
      <DrillPage
        key={drillResult.sessionId}
        initialDrill={drillResult}
        onExit={() => {
          setMode('list')
          setDrillResult(null)
          void load(query)
        }}
        onRestart={() => {
          if (lastDrillFilter) {
            void handleStartDrill(lastDrillFilter)
          } else {
            setIsDrillModalOpen(true)
          }
        }}
      />
    )
  }

  if (mode === 'review') {
    return <ReviewMode questions={reviewQs} onExit={() => setMode('list')} onUpdate={updateItem} />
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 py-24 text-[13px] text-ink-3">
        <Spinner />
        正在读取错题本…
      </div>
    )
  }

  return (
    <div>
      <div className="mb-4 flex items-center justify-between gap-3">
        <div>
          <h2 className="text-[15px] font-medium text-ink">错题本</h2>
          <p className="mt-0.5 text-[11px] text-ink-3">
            按掌握度、Section 与标签回顾，重做只更新掌握度
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => setShowAll((v) => !v)}
            aria-pressed={showAll}
            className={cn(
              'rounded-ctl px-2.5 py-1.5 text-[12px] transition-colors',
              showAll ? 'bg-brand-50 font-medium text-brand-600' : 'bg-surface-sunken text-ink-3'
            )}
          >
            显示全部
          </button>
          <Button
            variant="primary"
            onClick={() => setIsDrillModalOpen(true)}
            className="shadow-sm"
          >
            自适应组卷
          </Button>
          <Button variant="subtle" onClick={startReview} disabled={items.length === 0}>
            快速复习
          </Button>
        </div>
      </div>

      <FilterBar
        mastered={mastered}
        section={section}
        tag={tag}
        count={items.length}
        refreshing={refreshing}
        onMastered={setMastered}
        onSection={setSection}
        onTag={setTag}
      />

      {loadError && (
        <div className="mt-3 flex items-center gap-3 rounded-ctl bg-bad-soft px-3 py-2 text-[12px] text-bad">
          <span className="flex-1">加载失败：{loadError.message}</span>
          <Button size="sm" variant="ghost" onClick={() => void load(query)}>
            重试
          </Button>
        </div>
      )}

      {editError && (
        <div className="mt-3 flex items-center gap-3 rounded-ctl bg-bad-soft px-3 py-2 text-[12px] text-bad">
          <span className="flex-1">保存失败：{editError}</span>
          <button
            type="button"
            onClick={() => setEditError(null)}
            aria-label="关闭"
            className="text-bad hover:opacity-70"
          >
            ×
          </button>
        </div>
      )}

      {!loadError && items.length === 0 && (
        <div className="mt-4">
          <EmptyState
            title="错题本还是空的"
            hint="去做一套真题，答错的题目会自动收进这里；您也可以直接点击自适应组卷设置重练范围。"
            action={
              <div className="flex items-center gap-2">
                <Button variant="primary" onClick={onGoLibrary}>
                  去做一套题
                </Button>
                <Button variant="subtle" onClick={() => setIsDrillModalOpen(true)}>
                  自适应组卷
                </Button>
              </div>
            }
          />
        </div>
      )}

      <div className="mt-4 space-y-3">
        {items.map((item) => (
          <WrongItemCard
            key={item.questionId}
            item={item}
            expanded={showAll || item.mastered !== 2 || expandedIds.has(item.questionId)}
            collapsible={!showAll && item.mastered === 2}
            onToggle={() => toggleExpand(item.questionId)}
            onUpdate={updateItem}
          />
        ))}
      </div>

      <DrillConfigModal
        isOpen={isDrillModalOpen}
        onClose={() => setIsDrillModalOpen(false)}
        availableTags={allTags.length > 0 ? allTags : availableTags}
        onStartDrill={handleStartDrill}
      />
    </div>
  )
}
