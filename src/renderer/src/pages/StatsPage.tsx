import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { EChartsOption } from 'echarts'
import type { StatsOverview, StatsRange } from '@shared/types/domain'
import { call, IpcError, toIpcError } from '../lib/ipc'
import { Button, Card, EmptyState, Spinner } from '../components/ui'
import { Segmented, type SegmentedOption } from '../components/wrongbook'
import {
  Chart,
  chartPalette,
  trendOption,
  sectionOption,
  typeOption,
  activityOption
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

function StatCard({
  label,
  value,
  suffix
}: {
  label: string
  value: string | number
  suffix?: string
}): React.JSX.Element {
  return (
    <Card className="p-5">
      <div className="tnum text-[32px] leading-none font-medium text-ink">
        {value}
        {suffix && <span className="ml-1 text-[15px] font-normal text-ink-3">{suffix}</span>}
      </div>
      <div className="mt-2 text-[11px] text-ink-3">{label}</div>
    </Card>
  )
}

function ChartCard({
  title,
  empty,
  option
}: {
  title: string
  empty: boolean
  option: EChartsOption | null
}): React.JSX.Element {
  return (
    <Card className="p-5">
      <h3 className="mb-3 text-[13px] font-medium text-ink">{title}</h3>
      {empty || !option ? (
        <div className="flex h-[220px] items-center justify-center text-[12px] text-ink-3">
          暂无足够数据
        </div>
      ) : (
        <Chart option={option} className="h-[220px]" />
      )}
    </Card>
  )
}

export default function StatsPage({ onGoLibrary }: StatsPageProps): React.JSX.Element {
  const [range, setRange] = useState<StatsRange>('7d')
  const [modeFilter, setModeFilter] = useState<ModeFilter>('all')
  const [data, setData] = useState<StatsOverview | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<IpcError | null>(null)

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

  const palette = useMemo(() => chartPalette(), [])
  const options = useMemo(
    () =>
      data
        ? {
            trend: trendOption(data, palette),
            section: sectionOption(data, palette),
            type: typeOption(data, palette),
            activity: activityOption(data, palette)
          }
        : null,
    [data, palette]
  )

  const trendEmpty = data ? data.accuracyTrend.length === 0 : true
  const sectionEmpty = data ? data.sectionAccuracy.every((s) => s.total === 0) : true
  const typeEmpty = data ? data.typeAccuracy.every((t) => t.total === 0) : true
  const tagEmpty = data ? data.wrongByTag.length === 0 : true
  const hasAny =
    data !== null &&
    (data.accuracyTrend.length > 0 ||
      data.sectionAccuracy.some((s) => s.total > 0) ||
      data.typeAccuracy.some((t) => t.total > 0) ||
      data.wrongByTag.length > 0)

  const maxTag = data ? Math.max(1, ...data.wrongByTag.map((t) => t.count)) : 1

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 py-24 text-[13px] text-ink-3">
        <Spinner />
        正在读取统计数据…
      </div>
    )
  }

  return (
    <div>
      <div className="mb-5 flex items-center justify-between gap-3">
        <div>
          <h2 className="text-[15px] font-medium text-ink">学习统计</h2>
          <p className="mt-0.5 text-[11px] text-ink-3">作答与正确率概览</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {refreshing && <Spinner />}
          <Segmented options={MODE_OPTIONS} value={modeFilter} onChange={setModeFilter} />
          <Segmented options={RANGE_OPTIONS} value={range} onChange={setRange} />
        </div>
      </div>

      {error && (
        <div className="mb-4 flex items-center gap-3 rounded-ctl bg-bad-soft px-3 py-2 text-[12px] text-bad">
          <span className="flex-1">加载失败：{error.message}</span>
          <Button size="sm" variant="ghost" onClick={() => void load(range, modeFilter)}>
            重试
          </Button>
        </div>
      )}

      {data && (
        <div className="grid grid-cols-3 gap-3">
          <StatCard label="总作答次数" value={data.totalAttempts} />
          <StatCard label="总学习时长" value={studyTime(data.totalStudyMs)} />
          <StatCard label="连续学习天数" value={data.streakDays} suffix="天" />
        </div>
      )}

      {data && !hasAny && (
        <div className="mt-4">
          <EmptyState
            title="还没有足够的作答数据"
            hint="完成几套真题后，这里会呈现准确率趋势、分项正确率与学习活跃度。"
            action={
              <Button variant="primary" onClick={onGoLibrary}>
                去做一套题
              </Button>
            }
          />
        </div>
      )}

      {hasAny && options && (
        <>
          <div className="mt-4 grid grid-cols-1 gap-3 lg:grid-cols-2">
            <ChartCard title="准确率趋势" empty={trendEmpty} option={options.trend} />
            <ChartCard title="Section 正确率" empty={sectionEmpty} option={options.section} />
            <ChartCard title="题型正确率" empty={typeEmpty} option={options.type} />
            <ChartCard
              title="学习活跃度（按日题数）"
              empty={trendEmpty}
              option={options.activity}
            />
          </div>

          <Card className="mt-4 p-5">
            <h3 className="mb-3 text-[13px] font-medium text-ink">错题标签分布</h3>
            {tagEmpty ? (
              <p className="text-[12px] text-ink-3">
                暂无标签数据，给错题打上标签后这里会显示分布。
              </p>
            ) : (
              <div className="space-y-2">
                {data!.wrongByTag.map((t) => (
                  <div key={t.tag} className="flex items-center gap-3">
                    <span className="w-20 shrink-0 truncate text-[12px] text-ink-2">{t.tag}</span>
                    <div className="h-2 flex-1 overflow-hidden rounded-full bg-surface-sunken">
                      <div
                        className="h-full rounded-full bg-brand-500"
                        style={{ width: `${(t.count / maxTag) * 100}%` }}
                      />
                    </div>
                    <span className="tnum w-8 text-right text-[12px] text-ink-3">{t.count}</span>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </>
      )}
    </div>
  )
}
