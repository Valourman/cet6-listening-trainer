import { useCallback, useEffect, useMemo, useState } from 'react'
import type {
  MasteredLevel,
  SectionCode,
  WrongBookItem,
  WrongBookQuery
} from '@shared/types/domain'
import { call, IpcError, toIpcError } from '../lib/ipc'
import { cn } from '../lib/cn'
import { Button, EmptyState, Spinner } from '../components/ui'
import { FilterBar, ReviewMode, WrongItemCard, type WrongBookPatch } from '../components/wrongbook'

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
  const [mode, setMode] = useState<'list' | 'review'>('list')
  const [reviewQs, setReviewQs] = useState<WrongBookItem[]>([])

  const query = useMemo<WrongBookQuery>(
    () => ({
      ...(mastered !== 'all' ? { mastered: Number(mastered) as MasteredLevel } : {}),
      ...(section !== 'all' ? { section: section as SectionCode } : {}),
      ...(tag ? { tag } : {})
    }),
    [mastered, section, tag]
  )

  const load = useCallback((q: WrongBookQuery) => {
    setRefreshing(true)
    return call(() => window.api.wrongbook.list(q))
      .then((data) => {
        setItems(data)
        setLoadError(null)
      })
      .catch((e: unknown) => setLoadError(toIpcError(e)))
      .finally(() => {
        setLoading(false)
        setRefreshing(false)
      })
  }, [])

  useEffect(() => {
    void load(query)
  }, [query, load])

  /** 所有编辑：成功就地更新本地 state，不整页重拉；失败显式提示。 */
  const updateItem = useCallback((questionId: number, patch: WrongBookPatch) => {
    call(() => window.api.wrongbook.update(questionId, patch))
      .then(() => {
        setEditError(null)
        setItems((prev) =>
          prev.map((it) =>
            it.questionId === questionId
              ? {
                  ...it,
                  ...(patch.mastered !== undefined ? { mastered: patch.mastered } : {}),
                  ...(patch.note !== undefined ? { note: patch.note } : {}),
                  ...(patch.tags !== undefined ? { tags: patch.tags } : {})
                }
              : it
          )
        )
      })
      .catch((e: unknown) => setEditError(toIpcError(e).message))
  }, [])

  const toggleExpand = useCallback((id: number) => {
    setExpandedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  const startReview = (): void => {
    setReviewQs(items.slice())
    setMode('review')
  }

  if (mode === 'review') {
    return (
      <ReviewMode
        questions={reviewQs}
        onExit={() => setMode('list')}
        onUpdate={updateItem}
      />
    )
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
          <Button variant="primary" onClick={startReview} disabled={items.length === 0}>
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
            hint="去做一套真题，答错的题目会自动收进这里，方便集中回顾。"
            action={
              <Button variant="primary" onClick={onGoLibrary}>
                去做一套题
              </Button>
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
    </div>
  )
}
