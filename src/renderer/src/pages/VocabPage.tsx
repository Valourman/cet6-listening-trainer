import { useCallback, useEffect, useRef, useState } from 'react'
import type { VocabItem, VocabQuery } from '@shared/types/domain'
import { call } from '../lib/ipc'
import { Badge, Button, Card, EmptyState, SectionLabel, Spinner } from '../components/ui'
import { cn } from '../lib/cn'

interface VocabPageProps {
  onGoLibrary?: () => void
}

type FilterType = 'all' | 'due' | 'learning' | 'mastered'

const FILTER_TABS: { id: FilterType; label: string }[] = [
  { id: 'all', label: '全部生词' },
  { id: 'due', label: '今日待复习' },
  { id: 'learning', label: '记忆中' },
  { id: 'mastered', label: '已熟练' }
]

const SM2_RATINGS = [
  {
    rating: 0,
    label: '0分',
    desc: '完全遗忘',
    color: 'bg-bad-soft text-bad hover:bg-bad hover:text-white'
  },
  {
    rating: 1,
    label: '1分',
    desc: '严重记错',
    color: 'bg-bad-soft text-bad hover:bg-bad hover:text-white'
  },
  {
    rating: 2,
    label: '2分',
    desc: '勉强想起',
    color: 'bg-amber-100 text-amber-800 hover:bg-amber-500 hover:text-white'
  },
  { rating: 3, label: '3分', desc: '回忆费力', color: 'bg-surface-sunken text-ink hover:bg-line' },
  {
    rating: 4,
    label: '4分',
    desc: '略有迟疑',
    color: 'bg-brand-50 text-brand-600 hover:bg-brand-500 hover:text-white'
  },
  {
    rating: 5,
    label: '5分',
    desc: '完美秒答',
    color: 'bg-ok-soft text-ok hover:bg-ok hover:text-white'
  }
]

export default function VocabPage({ onGoLibrary }: VocabPageProps): React.JSX.Element {
  const [items, setItems] = useState<VocabItem[] | null>(null)
  const [dueItems, setDueItems] = useState<VocabItem[]>([])
  const [filter, setFilter] = useState<FilterType>('all')
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [loading, setLoading] = useState(true)

  /** 卡片复习模式状态 */
  const [reviewing, setReviewing] = useState(false)
  const [reviewQueue, setReviewQueue] = useState<VocabItem[]>([])
  const [reviewIndex, setReviewIndex] = useState(0)
  const [isFlipped, setIsFlipped] = useState(false)
  const [ratingSubmitting, setRatingSubmitting] = useState(false)

  const loadSeqRef = useRef(0)

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search), 200)
    return () => window.clearTimeout(timer)
  }, [search])

  const loadWords = useCallback(() => {
    const seq = ++loadSeqRef.current
    setLoading(true)
    const query: VocabQuery = {
      filter,
      search: debouncedSearch.trim() ? debouncedSearch.trim() : undefined
    }
    Promise.all([
      call(() => window.api.vocab.list(query)),
      call(() => window.api.vocab.list({ filter: 'due' }))
    ])
      .then(([listData, dueData]) => {
        if (seq !== loadSeqRef.current) return
        setItems(listData)
        setDueItems(dueData)
      })
      .catch((e) => {
        if (seq === loadSeqRef.current) console.error('加载生词失败', e)
      })
      .finally(() => {
        if (seq === loadSeqRef.current) setLoading(false)
      })
  }, [filter, debouncedSearch])

  useEffect(() => {
    loadWords()
  }, [loadWords])

  const handleDelete = async (id: number): Promise<void> => {
    if (!confirm('确定要从生词本中移除该单词吗？')) return
    try {
      await call(() => window.api.vocab.delete(id))
      loadWords()
    } catch (e) {
      alert(`移出生词本失败：${e instanceof Error ? e.message : String(e)}`)
    }
  }

  const handlePronounce = (word: string): void => {
    try {
      const u = new SpeechSynthesisUtterance(word)
      u.lang = 'en-US'
      window.speechSynthesis.speak(u)
    } catch {
      // 忽略语音不可用
    }
  }

  const startReview = (queue: VocabItem[]): void => {
    if (queue.length === 0) return
    setReviewQueue(queue)
    setReviewIndex(0)
    setIsFlipped(false)
    setRatingSubmitting(false)
    setReviewing(true)
  }

  const handleReviewRating = async (rating: number): Promise<void> => {
    if (ratingSubmitting) return
    const current = reviewQueue[reviewIndex]
    if (!current) return

    setRatingSubmitting(true)
    try {
      await call(() => window.api.vocab.review({ id: current.id, rating }))
      if (reviewIndex + 1 < reviewQueue.length) {
        setReviewIndex(reviewIndex + 1)
        setIsFlipped(false)
      } else {
        // 完成整轮复习
        setReviewIndex(reviewQueue.length)
      }
    } catch (e) {
      alert(`保存复习记录失败：${e instanceof Error ? e.message : String(e)}`)
    } finally {
      setRatingSubmitting(false)
    }
  }

  // --- 卡片复习模式界面 ---
  if (reviewing) {
    const isCompleted = reviewIndex >= reviewQueue.length
    const currentCard = reviewQueue[reviewIndex]

    return (
      <div className="mx-auto max-w-2xl py-6 animate-fade-in">
        <div className="flex items-center justify-between border-b border-line pb-4 mb-6">
          <div className="flex items-center gap-3">
            <Button
              variant="subtle"
              size="sm"
              onClick={() => {
                setReviewing(false)
                loadWords()
              }}
            >
              ← 退出复习
            </Button>
            <h2 className="text-[15px] font-medium text-ink">SuperMemo 记忆卡片模式</h2>
          </div>

          {!isCompleted && (
            <span className="text-[13px] font-mono text-ink-3">
              {reviewIndex + 1} / {reviewQueue.length}
            </span>
          )}
        </div>

        {isCompleted ? (
          <Card className="flex flex-col items-center py-12 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-ok-soft text-ok mb-4">
              <svg
                width="28"
                height="28"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
              >
                <path d="M20 6L9 17l-5-5" />
              </svg>
            </div>
            <h3 className="text-[18px] font-medium text-ink">本轮复习已圆满完成！</h3>
            <p className="mt-1 text-[13px] text-ink-3 max-w-sm">
              SM-2 算法已为您重新计算并更新了每个单词的复习周期，下次到期时将自动提醒。
            </p>
            <div className="mt-6 flex gap-3">
              <Button
                variant="primary"
                onClick={() => {
                  setReviewing(false)
                  loadWords()
                }}
              >
                返回生词列表
              </Button>
            </div>
          </Card>
        ) : (
          <Card className="flex flex-col items-center py-10 px-8 text-center min-h-[360px] justify-between">
            {/* 卡片正面 */}
            <div className="w-full">
              <div className="flex items-center justify-center gap-2">
                <span className="text-[32px] font-bold tracking-tight text-ink font-serif">
                  {currentCard.word}
                </span>
                <button
                  type="button"
                  onClick={() => handlePronounce(currentCard.word)}
                  className="text-ink-4 hover:text-brand-600 p-1 transition-colors"
                  title="发音"
                >
                  <svg
                    width="18"
                    height="18"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                  >
                    <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                    <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
                  </svg>
                </button>
              </div>

              {currentCard.phonetic && (
                <p className="mt-1 font-mono text-[14px] text-ink-3">{currentCard.phonetic}</p>
              )}

              <div className="mt-3 flex items-center justify-center gap-2">
                <Badge tone="neutral">已复习 {currentCard.srsReps} 轮</Badge>
                <Badge tone="neutral">当前间隔 {currentCard.srsIntervalDays} 天</Badge>
              </div>
            </div>

            {/* 卡片背面 */}
            {isFlipped ? (
              <div className="w-full my-6 p-5 rounded-card bg-surface-sunken border border-line text-left animate-fade-in">
                <p className="text-[11px] font-medium text-ink-4 uppercase tracking-wider mb-1">
                  中文释义
                </p>
                <p className="text-[15px] leading-relaxed text-ink font-medium whitespace-pre-wrap">
                  {currentCard.definition}
                </p>
              </div>
            ) : (
              <div className="my-8">
                <Button
                  variant="subtle"
                  size="md"
                  onClick={() => setIsFlipped(true)}
                  className="px-6 py-2.5 font-medium"
                >
                  点击翻面查看释义
                </Button>
              </div>
            )}

            {/* SM-2 评分操作栏 */}
            {isFlipped && (
              <div className="w-full border-t border-line pt-5 mt-auto">
                <p className="text-[12px] text-ink-4 mb-3">请根据您刚才的回忆难度进行评分：</p>
                <div className="grid grid-cols-6 gap-2">
                  {SM2_RATINGS.map((r) => (
                    <button
                      key={r.rating}
                      type="button"
                      disabled={ratingSubmitting}
                      onClick={() => handleReviewRating(r.rating)}
                      className={cn(
                        'flex flex-col items-center justify-center py-2 px-1 rounded-ctl border border-line/60 transition-colors disabled:opacity-50',
                        r.color
                      )}
                    >
                      <span className="text-[13px] font-bold">{r.label}</span>
                      <span className="text-[10px] opacity-80 mt-0.5">{r.desc}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </Card>
        )}
      </div>
    )
  }

  // --- 列表浏览模式 ---
  return (
    <div className="space-y-6">
      {/* 顶部操作区 */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <SectionLabel aside={items ? `${items.length} 词` : undefined}>我的生词本</SectionLabel>
          <p className="mt-0.5 text-[12px] text-ink-3">
            在真题听力原文中选中任意单词即可快速查词与加词，系统采用 SM-2 算法科学安排复习。
          </p>
        </div>

        <div className="flex items-center gap-2">
          {items && items.length > 0 && (
            <Button
              variant="primary"
              size="md"
              onClick={() => startReview(dueItems.length > 0 ? dueItems : items)}
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              >
                <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
                <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
              </svg>
              {dueItems.length > 0 ? `复习今日到期单词 (${dueItems.length})` : '开始全量单词复习'}
            </Button>
          )}
        </div>
      </div>

      {/* 筛选与搜索栏 */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3">
        <div className="flex items-center gap-1.5">
          {FILTER_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={cn(
                'rounded-ctl px-3 py-1.5 text-[12px] font-medium transition-colors',
                filter === tab.id
                  ? 'bg-ink text-surface'
                  : 'text-ink-3 hover:bg-surface-sunken hover:text-ink'
              )}
            >
              {tab.label}
              {tab.id === 'due' && dueItems.length > 0 && (
                <span className="ml-1.5 rounded-full bg-brand-500 px-1.5 py-0.2 text-[10px] text-white">
                  {dueItems.length}
                </span>
              )}
            </button>
          ))}
        </div>

        <div className="w-56">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="搜索单词或释义…"
            className="w-full rounded-ctl border border-line bg-surface px-3 py-1.5 text-[12px] text-ink placeholder:text-ink-4 focus:border-brand-500 focus:outline-none"
          />
        </div>
      </div>

      {/* 列表渲染 */}
      {loading && (
        <div className="flex items-center justify-center py-20 text-[13px] text-ink-3 gap-2">
          <Spinner />
          正在读取生词本…
        </div>
      )}

      {!loading && items !== null && items.length === 0 && (
        <EmptyState
          title="暂无相关单词"
          hint="在真题听力原文中选中任意单词，点击「一键加入生词本」，即可在这里管理与复习。"
          action={
            onGoLibrary ? (
              <Button variant="primary" onClick={onGoLibrary}>
                前往真题库练习
              </Button>
            ) : undefined
          }
        />
      )}

      {!loading && items !== null && items.length > 0 && (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {items.map((item) => {
            const isDue = item.srsDueAt && new Date(item.srsDueAt).getTime() <= Date.now()
            return (
              <Card key={item.id} className="flex flex-col justify-between p-4">
                <div>
                  <div className="flex items-baseline justify-between gap-2">
                    <div className="flex items-baseline gap-2">
                      <span className="text-[17px] font-bold text-ink tracking-tight font-serif">
                        {item.word}
                      </span>
                      {item.phonetic && (
                        <span className="text-[12px] text-ink-4 font-mono">{item.phonetic}</span>
                      )}
                      <button
                        type="button"
                        onClick={() => handlePronounce(item.word)}
                        className="text-ink-4 hover:text-brand-600 transition-colors p-0.5"
                        title="朗读发音"
                      >
                        <svg
                          width="13"
                          height="13"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                        >
                          <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                          <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
                        </svg>
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {isDue ? (
                        <Badge tone="bad">今日待复习</Badge>
                      ) : (
                        <Badge tone="neutral">间隔 {item.srsIntervalDays} 天</Badge>
                      )}
                    </div>
                  </div>

                  <p className="mt-2.5 text-[13px] leading-relaxed text-ink-2 whitespace-pre-wrap">
                    {item.definition}
                  </p>
                </div>

                <div className="mt-4 flex items-center justify-between border-t border-line/60 pt-2.5 text-[11px] text-ink-4">
                  <span>已完成 {item.srsReps} 轮复习</span>
                  <button
                    type="button"
                    onClick={() => handleDelete(item.id)}
                    className="text-ink-4 hover:text-bad transition-colors"
                  >
                    移出生词本
                  </button>
                </div>
              </Card>
            )
          })}
        </div>
      )}
    </div>
  )
}
