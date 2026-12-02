import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType, type CSSProperties } from 'react'
import { TOPIC_CODES, TOPIC_TITLES, type TopicCode } from '@shared/topics'
import type { DrillComposeResult, TopicStat } from '@shared/types/domain'
import { call, toIpcError } from '../lib/ipc'
import { cn } from '../lib/cn'
import { runViewTransition } from '../lib/view-transition'
import { PageHeader, PageLoadingState, PageErrorState } from '../components/layout'
import {
  AtomIcon,
  Badge,
  BrainIcon,
  BriefcaseIcon,
  BuildingIcon,
  Button,
  CpuIcon,
  EmptyState,
  GraduationCapIcon,
  HeartPulseIcon,
  InlineAlert,
  LandmarkIcon,
  LeafIcon,
  PlayIcon,
  RefreshIcon,
  Segmented,
  Surface,
  TrendingUpIcon,
  type IconProps,
  type SegmentedOption
} from '../components/ui'
import DrillPage from './DrillPage'

interface TopicDrillPageProps {
  onOpenSettings?: () => void
  initialDrill?: DrillComposeResult | null
  onConsumeInitialDrill?: () => void
}

const COUNT_OPTIONS: SegmentedOption<number>[] = [
  { value: 10, label: '10 题' },
  { value: 15, label: '15 题' },
  { value: 20, label: '20 题' }
]

const TOPIC_META: Record<
  TopicCode,
  { index: string; codeLabel: string; Icon: ComponentType<IconProps> }
> = {
  campus: { index: '01', codeLabel: 'CAMPUS', Icon: GraduationCapIcon },
  workplace: { index: '02', codeLabel: 'CAREER', Icon: BriefcaseIcon },
  tech: { index: '03', codeLabel: 'TECH', Icon: CpuIcon },
  environment: { index: '04', codeLabel: 'ECOLOGY', Icon: LeafIcon },
  health: { index: '05', codeLabel: 'HEALTH', Icon: HeartPulseIcon },
  psychology: { index: '06', codeLabel: 'MIND', Icon: BrainIcon },
  business: { index: '07', codeLabel: 'ECONOMY', Icon: TrendingUpIcon },
  culture: { index: '08', codeLabel: 'CULTURE', Icon: LandmarkIcon },
  science: { index: '09', codeLabel: 'SCIENCE', Icon: AtomIcon },
  society: { index: '10', codeLabel: 'SOCIETY', Icon: BuildingIcon }
}

interface ActiveTopicConfig {
  topic: TopicCode
  count: number
}

export default function TopicDrillPage({
  onOpenSettings,
  initialDrill = null,
  onConsumeInitialDrill
}: TopicDrillPageProps): React.JSX.Element {
  const [stats, setStats] = useState<TopicStat[] | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  const [selectedTopic, setSelectedTopic] = useState<TopicCode | null>(null)
  const [count, setCount] = useState<number>(10)
  const [composing, setComposing] = useState(false)

  const [drillResult, setDrillResult] = useState<DrillComposeResult | null>(null)
  const [lastConfig, setLastConfig] = useState<ActiveTopicConfig | null>(null)

  const loadSeqRef = useRef(0)

  const loadTopics = useCallback((): void => {
    const seq = ++loadSeqRef.current
    setLoading(true)
    setLoadError(null)
    call(() => window.api.drill.topics())
      .then((rows) => {
        if (seq !== loadSeqRef.current) return
        setStats(rows)
        const firstAvailable = rows.find((r) => r.total > 0)?.topic ?? null
        setSelectedTopic((prev) => {
          if (prev && rows.some((r) => r.topic === prev && r.total > 0)) return prev
          return firstAvailable
        })
      })
      .catch((e: unknown) => {
        if (seq !== loadSeqRef.current) return
        setLoadError(toIpcError(e).message)
      })
      .finally(() => {
        if (seq === loadSeqRef.current) {
          setLoading(false)
        }
      })
  }, [])

  useEffect(() => {
    loadTopics()
  }, [loadTopics])

  useEffect(() => {
    if (initialDrill && initialDrill.items.length > 0) {
      setDrillResult(initialDrill)
      onConsumeInitialDrill?.()
    }
  }, [initialDrill, onConsumeInitialDrill])

  const topicCards = useMemo<TopicStat[]>(() => {
    const map = new Map<TopicCode, TopicStat>()
    for (const row of stats ?? []) {
      map.set(row.topic, row)
    }
    return TOPIC_CODES.map(
      (topic) =>
        map.get(topic) ?? {
          topic,
          total: 0,
          practiced: 0,
          accuracy: null
        }
    )
  }, [stats])

  const totalTagged = useMemo(
    () => topicCards.reduce((sum, item) => sum + item.total, 0),
    [topicCards]
  )

  const startCompose = useCallback(async (config: ActiveTopicConfig): Promise<void> => {
    setComposing(true)
    setActionError(null)
    try {
      const res = await call(() =>
        window.api.drill.compose({
          source: 'bank',
          topic: config.topic,
          count: config.count
        })
      )
      if (!res.items || res.items.length === 0) {
        setDrillResult(null)
        setActionError('该主题暂无可用题目')
        return
      }
      runViewTransition({
        kind: 'push',
        update: () => {
          setLastConfig(config)
          setDrillResult(res)
        }
      })
    } catch (e: unknown) {
      setDrillResult(null)
      setActionError(toIpcError(e).message)
    } finally {
      setComposing(false)
    }
  }, [])

  if (drillResult) {
    return (
      <DrillPage
        key={drillResult.sessionId}
        initialDrill={drillResult}
        onOpenSettings={onOpenSettings}
        onExit={() => {
          runViewTransition({
            kind: 'pop',
            update: () => {
              setDrillResult(null)
            }
          })
          loadTopics()
        }}
        onRestart={() => {
          if (!lastConfig) {
            setDrillResult(null)
            loadTopics()
            return
          }
          void startCompose(lastConfig)
        }}
      />
    )
  }

  const pageHeader = (
    <PageHeader
      eyebrow="02 · TOPIC DRILL"
      title="听力专项"
      description="从全题库按主题智能抽题，优先推送未练及薄弱题目，答错自动收入错题本"
      aside={totalTagged > 0 ? `共 ${totalTagged} 道已归类题目` : undefined}
    />
  )

  if (loading && stats === null) {
    return (
      <div>
        {pageHeader}
        <PageLoadingState title="正在读取十大考场主题分布…" />
      </div>
    )
  }

  if (loadError) {
    return (
      <div>
        {pageHeader}
        <PageErrorState
          title="加载主题统计失败"
          message={loadError}
          onRetry={loadTopics}
        />
      </div>
    )
  }

  if (totalTagged === 0) {
    return (
      <div>
        {pageHeader}
        <EmptyState
          title="尚未生成主题标签"
          hint="当前题库尚未完成主题归类标注，请在终端执行 npm run tag:topics 后刷新状态。"
          action={
            <Button
              variant="subtle"
              size="sm"
              leftIcon={<RefreshIcon size="sm" />}
              onClick={loadTopics}
            >
              刷新状态
            </Button>
          }
        />
      </div>
    )
  }

  const selectedStat = selectedTopic
    ? topicCards.find((card) => card.topic === selectedTopic) ?? null
    : null

  return (
    <div>
      {pageHeader}

      <div className="@container space-y-6">
        {actionError && (
          <InlineAlert tone="bad" onDismiss={() => setActionError(null)}>
            {actionError}
          </InlineAlert>
        )}

        <div className="grid grid-cols-1 gap-3 @[640px]:grid-cols-2 @[960px]:grid-cols-3 @[1240px]:grid-cols-4">
          {topicCards.map((card, idx) => {
            const meta = TOPIC_META[card.topic]
            const TopicIcon = meta.Icon
            const disabled = card.total === 0
            const selected = selectedTopic === card.topic
            const accuracyPct = card.accuracy !== null ? Math.round(card.accuracy * 100) : null

            return (
              <button
                key={card.topic}
                type="button"
                aria-pressed={selected}
                disabled={disabled || composing}
                title={disabled ? '该主题暂无已归类题目' : undefined}
                style={{ '--stagger-i': idx } as CSSProperties}
                onClick={() => {
                  setSelectedTopic(card.topic)
                  setActionError(null)
                }}
                className={cn(
                  'rise-stagger group flex min-h-28 flex-col justify-between rounded-card border p-4 text-left transition-colors duration-150',
                  'motion-safe:transition-[transform,border-color,box-shadow] motion-safe:active:scale-[0.99]',
                  disabled
                    ? 'cursor-not-allowed border-line bg-surface-sunken opacity-50'
                    : selected
                      ? 'border-accent bg-accent-soft/75 ring-1 ring-accent/35 shadow-card'
                      : 'border-line bg-surface shadow-card motion-safe:hover:-translate-y-0.5 hover:border-accent/60 hover:shadow-md'
                )}
              >
                <div className="flex w-full items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className={cn(
                        'inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-ctl border transition-colors',
                        selected
                          ? 'border-accent/40 bg-surface text-accent'
                          : 'border-line bg-surface-sunken text-ink-3 group-hover:border-accent/30 group-hover:text-accent'
                      )}
                    >
                      <TopicIcon size="sm" />
                    </span>
                    <div className="min-w-0">
                      <span className="block font-mono text-micro leading-none tracking-wider text-ink-3">
                        {meta.index} · {meta.codeLabel}
                      </span>
                    </div>
                  </div>
                  {selected && (
                    <Badge tone="brand" className="shrink-0">
                      已选
                    </Badge>
                  )}
                </div>

                <div className="mt-3">
                  <h2
                    className={cn(
                      'truncate text-title font-semibold leading-snug',
                      selected ? 'text-accent' : 'text-ink'
                    )}
                  >
                    {TOPIC_TITLES[card.topic]}
                  </h2>

                  <div className="mt-1.5 flex items-baseline gap-1.5 text-fine text-ink-3">
                    <span className="tnum font-mono font-medium text-ink">{card.total} 题</span>
                    <span aria-hidden="true">·</span>
                    <span
                      className={cn(
                        'tnum font-mono',
                        accuracyPct !== null ? 'font-medium text-accent' : 'text-ink-3'
                      )}
                    >
                      {accuracyPct !== null ? `正确率 ${accuracyPct}%` : '未练'}
                    </span>
                  </div>
                </div>
              </button>
            )
          })}
        </div>
      </div>

      <Surface
        elevation="raised"
        padding="sm"
        as="div"
        className="sticky bottom-3 z-20 mt-6 flex flex-wrap items-center justify-between gap-4 border-line-strong/60 px-5 py-3.5 shadow-md"
      >
        <div className="min-w-0 text-body text-ink-2">
          <span className="text-fine text-ink-3">当前主题：</span>
          <span className="font-semibold text-ink">
            {selectedStat ? TOPIC_TITLES[selectedStat.topic] : '请选择主题'}
          </span>
          {selectedStat && (
            <span className="tnum ml-2 font-mono text-fine text-ink-3">
              （可用 {selectedStat.total} 题 · 已练 {selectedStat.practiced} 题）
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <span className="text-fine text-ink-3">抽取题量：</span>
            <Segmented
              aria-label="抽取题量"
              options={COUNT_OPTIONS}
              value={count}
              onChange={setCount}
              disabled={composing}
            />
          </div>

          <Button
            variant="primary"
            size="md"
            loading={composing}
            leftIcon={<PlayIcon size="xs" />}
            disabled={!selectedStat || selectedStat.total === 0 || composing}
            title={
              !selectedStat
                ? '请先选择一个可用主题'
                : selectedStat.total === 0
                  ? '该主题暂无已归类题目'
                  : composing
                    ? '正在组卷中'
                    : undefined
            }
            onClick={() => {
              if (!selectedStat) return
              void startCompose({ topic: selectedStat.topic, count })
            }}
          >
            {composing ? '正在组卷…' : '开始专项训练'}
          </Button>
        </div>
      </Surface>
    </div>
  )
}
