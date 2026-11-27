import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import type { EChartsOption } from 'echarts'
import type { StatsOverview, StatsRange } from '@shared/types/domain'
import { call, IpcError, toIpcError } from '../lib/ipc'
import { useThemeScopeVersion } from '../lib/css-color'
import { PageHeader, PageLoadingState } from '../components/layout'
import {
  Button,
  EmptyState,
  InfoIcon,
  InlineAlert,
  SectionLabel,
  Segmented,
  Spinner,
  Surface,
  type SegmentedOption
} from '../components/ui'
import {
  Chart,
  activityOption,
  buildStatsInsights,
  chartPalette,
  sectionOption,
  trendOption,
  typeOption
} from '../components/stats'

interface StatsPageProps {
  onGoLibrary: () => void
}

type ModeFilter = 'all' | 'mock' | 'practice'

const MODE_OPTIONS: SegmentedOption<ModeFilter>[] = [
  { label: '全部', value: 'all' },
  { label: '模考', value: 'mock' },
  { label: '练习', value: 'practice' }
]

const RANGE_OPTIONS: SegmentedOption<StatsRange>[] = [
  { label: '近 7 天', value: '7d' },
  { label: '近 30 天', value: '30d' },
  { label: '近 90 天', value: '90d' },
  { label: '全部', value: 'all' }
]

function studyTime(ms: number): string {
  const totalMin = Math.floor(Math.max(0, ms) / 60_000)
  return `${Math.floor(totalMin / 60)}h ${totalMin % 60}m`
}

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() =>
    typeof window !== 'undefined' &&
    Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
  )

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    const onChange = (): void => setReduced(mq.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  return reduced
}

function StatCard({
  index,
  label,
  value,
  suffix,
  staggerIndex = 0
}: {
  index: string
  label: string
  value: string | number
  suffix?: string
  staggerIndex?: number
}): React.JSX.Element {
  return (
    <div className="rise-stagger" style={{ '--stagger-i': staggerIndex } as CSSProperties}>
      <Surface elevation="raised" padding="md">
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono text-micro tracking-wider text-ink-3 uppercase">
            {index} · {label}
          </span>
        </div>
        <div className="tnum mt-2 font-display text-display leading-none text-ink">
          {value}
          {suffix && <span className="ml-1.5 font-sans text-title font-normal text-ink-3">{suffix}</span>}
        </div>
      </Surface>
    </div>
  )
}

function ChartCard({
  index,
  title,
  insight,
  empty,
  option,
  staggerIndex = 0
}: {
  index: string
  title: string
  insight: string
  empty: boolean
  option: EChartsOption | null
  staggerIndex?: number
}): React.JSX.Element {
  return (
    <div className="rise-stagger flex" style={{ '--stagger-i': staggerIndex } as CSSProperties}>
      <Surface elevation="raised" padding="md" className="flex w-full flex-col">
        <SectionLabel index={index} ruled className="mb-2">
          {title}
        </SectionLabel>
        {empty || !option ? (
          <div className="flex h-72 min-h-72 items-center justify-center text-fine text-ink-3">
            暂无足够数据
          </div>
        ) : (
          <Chart option={option} className="h-72 min-h-72" />
        )}
        <p className="mt-3 border-t border-line pt-2.5 text-fine leading-relaxed text-ink-2">
          {insight}
        </p>
      </Surface>
    </div>
  )
}

export default function StatsPage({ onGoLibrary }: StatsPageProps): React.JSX.Element {
  const [range, setRange] = useState<StatsRange>('7d')
  const [modeFilter, setModeFilter] = useState<ModeFilter>('all')
  const [data, setData] = useState<StatsOverview | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<IpcError | null>(null)

  const reduceMotion = useReducedMotion()

  /** 快速切换 range 或 mode 时，只接受最新一次请求的响应 */
  const loadSeq = useRef(0)

  const load = useCallback((r: StatsRange, m: ModeFilter) => {
    const seq = ++loadSeq.current
    setRefreshing(true)
    const modeParam = m === 'all' ? undefined : m
    return call(() => window.api.stats.overview(r, modeParam))
      .then((d) => {
        if (seq !== loadSeq.current) return
        setData(d)
        setError(null)
      })
      .catch((e: unknown) => {
        if (seq === loadSeq.current) setError(toIpcError(e))
      })
      .finally(() => {
        if (seq === loadSeq.current) {
          setLoading(false)
          setRefreshing(false)
        }
      })
  }, [])

  useEffect(() => {
    void load(range, modeFilter)
  }, [range, modeFilter, load])

  const themeVersion = useThemeScopeVersion()
  const palette = useMemo(() => chartPalette(), [themeVersion])

  const options = useMemo(
    () =>
      data
        ? {
            trend: trendOption(data, palette, reduceMotion),
            section: sectionOption(data, palette, reduceMotion),
            type: typeOption(data, palette, reduceMotion),
            activity: activityOption(data, palette, reduceMotion)
          }
        : null,
    [data, palette, reduceMotion]
  )

  const insights = useMemo(() => (data ? buildStatsInsights(data) : null), [data])

  const trendEmpty = data ? data.accuracyTrend.length === 0 : true
  const sectionEmpty = data ? data.sectionAccuracy.every((s) => s.total === 0) : true
  const typeEmpty = data ? data.typeAccuracy.every((t) => t.total === 0) : true
  const tagEmpty = data ? data.wrongByTag.length === 0 : true
  const wtStats = data?.writingTranslation
  const readingStats = data?.reading
  const mockStats = data?.mockExam
  const hasListeningData =
    data !== null &&
    (data.accuracyTrend.length > 0 ||
      data.sectionAccuracy.some((s) => s.total > 0) ||
      data.typeAccuracy.some((t) => t.total > 0) ||
      data.wrongByTag.length > 0)
  const hasAny =
    hasListeningData ||
    Boolean(wtStats && wtStats.totalSubmissions > 0) ||
    Boolean(readingStats && readingStats.totalAttempts > 0) ||
    Boolean(mockStats && mockStats.totalSessions > 0)

  const maxTag = data ? Math.max(1, ...data.wrongByTag.map((t) => t.count)) : 1
  const totalTagFreq = data ? data.wrongByTag.reduce((sum, t) => sum + t.count, 0) : 0

  if (loading) {
    return <PageLoadingState title="正在读取统计数据…" />
  }

  return (
    <div>
      <PageHeader
        eyebrow="Analytics"
        title="学习统计"
        description="正确率、练习量与错题分布"
        actions={
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {refreshing && <Spinner size="sm" />}
            <Segmented
              aria-label="练习模式筛选"
              options={MODE_OPTIONS}
              value={modeFilter}
              onChange={setModeFilter}
            />
            <Segmented
              aria-label="时间范围筛选"
              options={RANGE_OPTIONS}
              value={range}
              onChange={setRange}
            />
          </div>
        }
      />

      <div className="space-y-6">
        {error && (
          <InlineAlert
            tone="bad"
            action={
              <Button size="sm" variant="ghost" onClick={() => void load(range, modeFilter)}>
                重试
              </Button>
            }
          >
            加载失败：{error.message}
          </InlineAlert>
        )}

        {data && insights && (
          <div className="space-y-3">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <StatCard index="01" label="总作答次数" value={data.totalAttempts} suffix="次" staggerIndex={0} />
              <StatCard index="02" label="总学习时长" value={studyTime(data.totalStudyMs)} staggerIndex={1} />
              <StatCard index="03" label="连续学习天数" value={data.streakDays} suffix="天" staggerIndex={2} />
            </div>

            <div className="flex items-start gap-2.5 rounded-ctl border border-line bg-surface px-4 py-3 text-fine leading-relaxed text-ink-2">
              <InfoIcon size="sm" className="mt-0.5 shrink-0 text-accent" />
              <p className="tnum">{insights.overview}</p>
            </div>
          </div>
        )}

        {data && !hasAny && (
          <EmptyState
            title="还没有足够的作答数据"
            hint="完成几套真题后，这里会呈现准确率趋势、分项正确率与学习活跃度。"
            action={
              <Button variant="primary" onClick={onGoLibrary}>
                去做一套题
              </Button>
            }
          />
        )}

        {hasListeningData && options && insights && (
          <>
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <ChartCard
                index="01"
                title="准确率趋势"
                insight={insights.trend}
                empty={trendEmpty}
                option={options.trend}
                staggerIndex={2}
              />
              <ChartCard
                index="02"
                title="Section 正确率"
                insight={insights.section}
                empty={sectionEmpty}
                option={options.section}
                staggerIndex={3}
              />
              <ChartCard
                index="03"
                title="题型正确率"
                insight={insights.type}
                empty={typeEmpty}
                option={options.type}
                staggerIndex={4}
              />
              <ChartCard
                index="04"
                title="学习活跃度（按日题数）"
                insight={insights.activity}
                empty={trendEmpty}
                option={options.activity}
                staggerIndex={5}
              />
            </div>

            <Surface elevation="raised" padding="md">
              <SectionLabel index="05" ruled>
                错题标签分布
              </SectionLabel>
              {tagEmpty ? (
                <p className="text-fine text-ink-3">{insights.tag}</p>
              ) : (
                <>
                  <div className="space-y-2.5">
                    {data!.wrongByTag.map((t, idx) => {
                      const sharePct =
                        totalTagFreq > 0 ? Math.round((t.count / totalTagFreq) * 100) : 0
                      return (
                        <div key={t.tag} className="flex items-center gap-3">
                          <span className="w-24 shrink-0 truncate text-fine font-medium text-ink-2">
                            {t.tag}
                          </span>
                          <div className="h-2 flex-1 overflow-hidden rounded-pill bg-surface-sunken">
                            <div
                              className="ui-progress-fill h-full rounded-pill bg-accent"
                              style={{
                                width: `${(t.count / maxTag) * 100}%`,
                                animationDelay: reduceMotion ? undefined : `${idx * 55}ms`
                              }}
                            />
                          </div>
                          <span className="tnum w-20 shrink-0 text-right font-mono text-caption text-ink-3">
                            {t.count} 题 ({sharePct}%)
                          </span>
                        </div>
                      )
                    })}
                  </div>
                  <p className="mt-3 border-t border-line pt-2.5 text-fine leading-relaxed text-ink-2">
                    {insights.tag}
                  </p>
                </>
              )}
            </Surface>
          </>
        )}

        {wtStats && wtStats.totalSubmissions > 0 && (
          <Surface elevation="raised" padding="md" className="space-y-4">
            <SectionLabel index="06" ruled>
              写作与翻译训练统计
            </SectionLabel>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <div className="rounded-ctl border border-line bg-surface-sunken/50 px-3.5 py-2.5">
                <div className="text-caption text-ink-3">累计写译草稿</div>
                <div className="tnum mt-1 font-display text-heading leading-none text-ink">
                  {wtStats.totalSubmissions}
                  <span className="ml-1 font-sans text-caption font-normal text-ink-3">篇</span>
                </div>
              </div>
              <div className="rounded-ctl border border-line bg-surface-sunken/50 px-3.5 py-2.5">
                <div className="text-caption text-ink-3">Part I 写作</div>
                <div className="tnum mt-1 font-display text-heading leading-none text-ink">
                  {wtStats.writingCount}
                  <span className="ml-1.5 font-mono text-caption font-normal text-accent">
                    {wtStats.avgWritingScore !== null
                      ? `均分 ${wtStats.avgWritingScore.toFixed(1)}/106.5`
                      : '待批改'}
                  </span>
                </div>
              </div>
              <div className="rounded-ctl border border-line bg-surface-sunken/50 px-3.5 py-2.5">
                <div className="text-caption text-ink-3">Part IV 翻译</div>
                <div className="tnum mt-1 font-display text-heading leading-none text-ink">
                  {wtStats.translationCount}
                  <span className="ml-1.5 font-mono text-caption font-normal text-accent">
                    {wtStats.avgTranslationScore !== null
                      ? `均分 ${wtStats.avgTranslationScore.toFixed(1)}/106.5`
                      : '待批改'}
                  </span>
                </div>
              </div>
              <div className="rounded-ctl border border-line bg-surface-sunken/50 px-3.5 py-2.5">
                <div className="text-caption text-ink-3">写译专练用时</div>
                <div className="tnum mt-1 font-display text-heading leading-none text-ink">
                  {studyTime(wtStats.totalStudyMs)}
                </div>
              </div>
            </div>
          </Surface>
        )}
        {readingStats && readingStats.totalAttempts > 0 && (
          <Surface elevation="raised" padding="md" className="space-y-4">
            <SectionLabel index="07" ruled>
              阅读理解训练统计
            </SectionLabel>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <div className="rounded-ctl border border-line bg-surface-sunken/50 px-3.5 py-2.5">
                <div className="text-caption text-ink-3">阅读交卷次数</div>
                <div className="tnum mt-1 font-display text-heading leading-none text-ink">
                  {readingStats.totalAttempts}
                  <span className="ml-1 font-sans text-caption font-normal text-ink-3">次</span>
                </div>
              </div>
              <div className="rounded-ctl border border-line bg-surface-sunken/50 px-3.5 py-2.5">
                <div className="text-caption text-ink-3">平均估算分</div>
                <div className="tnum mt-1 font-display text-heading leading-none text-accent">
                  {readingStats.avgScaledScore !== null
                    ? readingStats.avgScaledScore.toFixed(1)
                    : '—'}
                  <span className="ml-1 font-mono text-caption font-normal text-ink-3">/248.5</span>
                </div>
              </div>
              <div className="rounded-ctl border border-line bg-surface-sunken/50 px-3.5 py-2.5">
                <div className="text-caption text-ink-3">最高估算分</div>
                <div className="tnum mt-1 font-display text-heading leading-none text-ok">
                  {readingStats.bestScaledScore !== null
                    ? readingStats.bestScaledScore.toFixed(1)
                    : '—'}
                </div>
              </div>
              <div className="rounded-ctl border border-line bg-surface-sunken/50 px-3.5 py-2.5">
                <div className="text-caption text-ink-3">阅读累计用时</div>
                <div className="tnum mt-1 font-display text-heading leading-none text-ink">
                  {studyTime(readingStats.totalStudyMs)}
                </div>
              </div>
            </div>
            {readingStats.sectionAccuracy.length > 0 && (
              <div className="flex flex-wrap gap-2 border-t border-line pt-3 text-caption">
                {readingStats.sectionAccuracy.map((sec) => (
                  <div
                    key={sec.code}
                    className="rounded-ctl border border-line bg-surface px-3 py-1.5"
                  >
                    <span className="font-semibold text-ink">Section {sec.code}：</span>
                    <span className="tnum font-mono text-accent">
                      {Math.round(sec.accuracy * 100)}%
                    </span>
                    <span className="ml-1 text-ink-3">({sec.total} 题)</span>
                  </div>
                ))}
              </div>
            )}
          </Surface>
        )}

        {mockStats && mockStats.totalSessions > 0 && (
          <Surface elevation="raised" padding="md" className="space-y-4">
            <SectionLabel index="08" ruled>
              710 分全真整卷模考战绩
            </SectionLabel>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <div className="rounded-ctl border border-line bg-surface-sunken/50 px-3.5 py-2.5">
                <div className="text-caption text-ink-3">完赛整卷数</div>
                <div className="tnum mt-1 font-display text-heading leading-none text-ink">
                  {mockStats.totalSessions}
                  <span className="ml-1 font-sans text-caption font-normal text-ink-3">场</span>
                </div>
              </div>
              <div className="rounded-ctl border border-line bg-surface-sunken/50 px-3.5 py-2.5">
                <div className="text-caption text-ink-3">最高 710 总分</div>
                <div className="tnum mt-1 font-display text-heading leading-none text-ok">
                  {mockStats.bestTotalScore !== null
                    ? mockStats.bestTotalScore.toFixed(1)
                    : '待合分'}
                </div>
              </div>
              <div className="rounded-ctl border border-line bg-surface-sunken/50 px-3.5 py-2.5">
                <div className="text-caption text-ink-3">整卷均分</div>
                <div className="tnum mt-1 font-display text-heading leading-none text-accent">
                  {mockStats.avgTotalScore !== null
                    ? mockStats.avgTotalScore.toFixed(1)
                    : '—'}
                </div>
              </div>
              <div className="rounded-ctl border border-line bg-surface-sunken/50 px-3.5 py-2.5">
                <div className="text-caption text-ink-3">听 / 读模考均分</div>
                <div className="tnum mt-1 font-mono text-body font-semibold text-ink">
                  {mockStats.avgListeningScore !== null
                    ? mockStats.avgListeningScore.toFixed(1)
                    : '—'}{' '}
                  /{' '}
                  {mockStats.avgReadingScore !== null
                    ? mockStats.avgReadingScore.toFixed(1)
                    : '—'}
                </div>
              </div>
            </div>
          </Surface>
        )}
      </div>
    </div>
  )
}
