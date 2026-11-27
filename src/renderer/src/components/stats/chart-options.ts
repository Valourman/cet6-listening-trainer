import * as echarts from 'echarts'
import type { EChartsOption } from 'echarts'
import type { QuestionType, SectionCode, StatsOverview } from '@shared/types/domain'
import { axisBase, tooltipBase, type ChartPalette } from './chart-theme'

const SECTION_LABEL: Record<SectionCode, string> = {
  A: '01 · Section A',
  B: '02 · Section B',
  C: '03 · Section C'
}

const TYPE_LABEL: Record<QuestionType, string> = {
  news: '新闻报道',
  long_conversation: '长对话',
  passage: '听力篇章',
  lecture: '讲座讲话'
}

/** 所有 accuracy 是 0–1 小数，统一转百分比整数。 */
const pct = (v: number): number => Math.round(v * 100)

function createWeakDecal(p: ChartPalette) {
  return {
    symbol: 'rect',
    dashArrayX: [1, 0],
    dashArrayY: [4, 3],
    rotation: Math.PI / 4,
    color: p.surface
  }
}

/** 准确率趋势：平滑折线 + 面积渐变 + 加权均值虚线 markLine + 末端点数值标注。 */
export function trendOption(
  data: StatsOverview,
  p: ChartPalette,
  reduceMotion = false
): EChartsOption {
  const pts = data.accuracyTrend
  const single = pts.length === 1
  const lastIdx = pts.length - 1
  const totalQ = pts.reduce((sum, pt) => sum + pt.count, 0)
  const weightedAvgPct =
    pts.length === 0
      ? 0
      : totalQ > 0
        ? Math.round((pts.reduce((sum, pt) => sum + pt.accuracy * pt.count, 0) / totalQ) * 100)
        : Math.round((pts.reduce((sum, pt) => sum + pt.accuracy, 0) / pts.length) * 100)
  const firstPct = pts.length > 0 ? pct(pts[0].accuracy) : 0
  const lastPct = pts.length > 0 ? pct(pts[lastIdx].accuracy) : 0
  const placeAtEnd = firstPct > lastPct && firstPct >= weightedAvgPct
  const markLabelPos =
    weightedAvgPct >= 92
      ? placeAtEnd
        ? 'insideEndBottom'
        : 'insideStartBottom'
      : placeAtEnd
        ? 'insideEndTop'
        : 'insideStartTop'

  return {
    animation: !reduceMotion,
    animationDuration: reduceMotion ? 0 : 360,
    backgroundColor: 'transparent',
    textStyle: { color: p.ink2, fontSize: 12, fontFamily: p.fontSans },
    grid: { left: 44, right: 20, top: 28, bottom: 26 },
    tooltip: {
      trigger: 'axis',
      ...tooltipBase(p),
      valueFormatter: (v) => `${v ?? 0}%`
    },
    xAxis: {
      type: 'category',
      data: pts.map((d) => d.date.slice(5)),
      boundaryGap: single,
      ...axisBase(p)
    },
    yAxis: {
      type: 'value',
      min: 0,
      max: 100,
      ...axisBase(p),
      axisLabel: { color: p.ink3, fontSize: 11, fontFamily: p.fontMono, formatter: '{value}%' }
    },
    series: [
      {
        name: '准确率',
        type: 'line',
        smooth: true,
        symbol: 'circle',
        showSymbol: true,
        symbolSize: single ? 11 : 6,
        data: pts.map((d, idx) => ({
          value: pct(d.accuracy),
          label:
            idx === lastIdx
              ? {
                  show: true,
                  position: 'top',
                  color: p.ink,
                  fontSize: 11,
                  fontWeight: 600,
                  fontFamily: p.fontMono,
                  formatter: '{c}%'
                }
              : { show: false }
        })),
        lineStyle: { color: p.accent, width: 2.25 },
        itemStyle: { color: p.accent, borderColor: p.surface, borderWidth: 1.5 },
        areaStyle: {
          color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
            { offset: 0, color: p.accentMid },
            { offset: 1, color: p.surface }
          ]),
          opacity: 0.55
        },
        markLine:
          pts.length >= 2
            ? {
                silent: true,
                symbol: 'none',
                lineStyle: { type: 'dashed', color: p.ink3, width: 1.25 },
                label: {
                  position: markLabelPos,
                  formatter: `均值 ${weightedAvgPct}%`,
                  color: p.ink2,
                  fontSize: 11,
                  fontFamily: p.fontMono,
                  backgroundColor: p.surface,
                  padding: [2, 6],
                  borderRadius: 4
                },
                data: [{ yAxis: weightedAvgPct, name: '均值' }]
              }
            : undefined
      }
    ]
  }
}

/** Section 正确率：横向柱状，带编号 + 直接数值与题数标注 + 贴花区分薄弱项（WCAG 1.4.1）。 */
export function sectionOption(
  data: StatsOverview,
  p: ChartPalette,
  reduceMotion = false
): EChartsOption {
  const rows = data.sectionAccuracy.filter((s) => s.total > 0)
  const values = rows.map((s) => pct(s.accuracy))
  const minVal = values.length > 0 ? Math.min(...values) : 0
  const maxVal = values.length > 0 ? Math.max(...values) : 0
  const hasWeak = rows.length >= 2 && maxVal - minVal >= 5

  return {
    animation: !reduceMotion,
    animationDuration: reduceMotion ? 0 : 360,
    backgroundColor: 'transparent',
    textStyle: { color: p.ink2, fontSize: 12, fontFamily: p.fontSans },
    grid: { left: 108, right: 86, top: 14, bottom: 16 },
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      ...tooltipBase(p),
      valueFormatter: (v) => `${v ?? 0}%`
    },
    xAxis: {
      type: 'value',
      min: 0,
      max: 100,
      ...axisBase(p),
      axisLabel: { color: p.ink3, fontSize: 11, fontFamily: p.fontMono, formatter: '{value}%' }
    },
    yAxis: {
      type: 'category',
      data: rows.map((s) => SECTION_LABEL[s.code]),
      ...axisBase(p),
      axisLabel: { color: p.ink2, fontSize: 11, fontFamily: p.fontMono }
    },
    series: [
      {
        name: '正确率',
        type: 'bar',
        barWidth: 16,
        data: rows.map((s) => {
          const val = pct(s.accuracy)
          const isWeak = hasWeak && val === minVal
          return {
            value: val,
            totalCount: s.total,
            itemStyle: {
              color: isWeak ? p.warn : p.accent,
              borderRadius: [0, 4, 4, 0],
              decal: isWeak ? createWeakDecal(p) : undefined
            }
          }
        }),
        label: {
          show: true,
          position: 'right',
          color: p.ink2,
          fontSize: 11,
          fontFamily: p.fontMono,
          formatter: (params) => {
            const datum = params.data as { value?: number; totalCount?: number } | undefined
            const v = datum?.value ?? params.value
            const total = datum?.totalCount ?? 0
            return `${String(v)}% · ${total}题`
          }
        }
      }
    ]
  }
}

/** 题型正确率：竖向柱状，柱顶数值 + 最低薄弱项显式文字与斜线贴花标记。 */
export function typeOption(
  data: StatsOverview,
  p: ChartPalette,
  reduceMotion = false
): EChartsOption {
  const rows = data.typeAccuracy.filter((t) => t.total > 0)
  const values = rows.map((t) => pct(t.accuracy))
  const minVal = values.length > 0 ? Math.min(...values) : 0
  const maxVal = values.length > 0 ? Math.max(...values) : 0
  const hasWeak = rows.length >= 2 && maxVal - minVal >= 5

  return {
    animation: !reduceMotion,
    animationDuration: reduceMotion ? 0 : 360,
    backgroundColor: 'transparent',
    textStyle: { color: p.ink2, fontSize: 12, fontFamily: p.fontSans },
    grid: { left: 44, right: 16, top: 34, bottom: 28 },
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      ...tooltipBase(p),
      valueFormatter: (v) => `${v ?? 0}%`
    },
    xAxis: {
      type: 'category',
      data: rows.map((t) => TYPE_LABEL[t.type]),
      ...axisBase(p),
      axisLabel: { color: p.ink2, fontSize: 11, fontFamily: p.fontSans }
    },
    yAxis: {
      type: 'value',
      min: 0,
      max: 100,
      ...axisBase(p),
      axisLabel: { color: p.ink3, fontSize: 11, fontFamily: p.fontMono, formatter: '{value}%' }
    },
    series: [
      {
        name: '正确率',
        type: 'bar',
        barWidth: 28,
        data: rows.map((t) => {
          const val = pct(t.accuracy)
          const isWeak = hasWeak && val === minVal
          return {
            value: val,
            isWeak,
            itemStyle: {
              color: isWeak ? p.warn : p.accent,
              borderRadius: [4, 4, 0, 0],
              decal: isWeak ? createWeakDecal(p) : undefined
            },
            label: {
              show: true,
              position: 'top',
              color: isWeak ? p.warn : p.ink2,
              fontWeight: isWeak ? 600 : 400,
              fontSize: 11,
              fontFamily: p.fontMono,
              formatter: isWeak ? '▼ 薄弱\n{c}%' : '{c}%'
            }
          }
        })
      }
    ]
  }
}

/** 学习活跃度：按日题数柱状，柱顶直接数值 + 日均虚线 markLine（不只靠色阶区分）。 */
export function activityOption(
  data: StatsOverview,
  p: ChartPalette,
  reduceMotion = false
): EChartsOption {
  const counts = data.accuracyTrend.map((d) => d.count)
  const maxCount = counts.length > 0 ? Math.max(...counts) : 0
  const activeDays = data.accuracyTrend.filter((d) => d.count > 0)
  const totalQ = activeDays.reduce((sum, d) => sum + d.count, 0)
  const avgDaily = activeDays.length > 0 ? Math.round(totalQ / activeDays.length) : 0

  return {
    animation: !reduceMotion,
    animationDuration: reduceMotion ? 0 : 360,
    backgroundColor: 'transparent',
    textStyle: { color: p.ink2, fontSize: 12, fontFamily: p.fontSans },
    grid: { left: 38, right: 16, top: 28, bottom: 26 },
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      ...tooltipBase(p),
      valueFormatter: (v) => `${v ?? 0} 题`
    },
    xAxis: {
      type: 'category',
      data: data.accuracyTrend.map((d) => d.date.slice(5)),
      ...axisBase(p)
    },
    yAxis: {
      type: 'value',
      minInterval: 1,
      ...axisBase(p)
    },
    series: [
      {
        name: '作答题数',
        type: 'bar',
        barWidth: '58%',
        data: counts.map((count) => ({
          value: count,
          itemStyle: {
            color: count > 0 && count === maxCount ? p.accent : p.accentMid,
            borderColor: p.accent,
            borderWidth: count > 0 ? 1 : 0,
            borderRadius: [4, 4, 0, 0]
          }
        })),
        label: {
          show: true,
          position: 'top',
          color: p.ink2,
          fontSize: 11,
          fontFamily: p.fontMono,
          formatter: (params) => (Number(params.value) > 0 ? `${String(params.value)}` : '')
        },
        markLine:
          counts.length >= 2 && activeDays.length > 0
            ? {
                silent: true,
                symbol: 'none',
                lineStyle: { type: 'dashed', color: p.ink3, width: 1.25 },
                label: {
                  position: 'insideEndTop',
                  formatter: `日均 ${avgDaily}题`,
                  color: p.ink2,
                  fontSize: 11,
                  fontFamily: p.fontMono,
                  backgroundColor: p.surface,
                  padding: [2, 6],
                  borderRadius: 4
                },
                data: [{ yAxis: avgDaily, name: '日均' }]
              }
            : undefined
      }
    ]
  }
}
