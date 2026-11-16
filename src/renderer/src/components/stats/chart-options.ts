import * as echarts from 'echarts'
import type { EChartsOption } from 'echarts'
import type { QuestionType, SectionCode, StatsOverview } from '@shared/types/domain'
import { axisBase, type ChartPalette } from './chart-theme'

const SECTION_LABEL: Record<SectionCode, string> = {
  A: 'Section A',
  B: 'Section B',
  C: 'Section C'
}

const TYPE_LABEL: Record<QuestionType, string> = {
  news: '新闻报道',
  long_conversation: '长对话',
  passage: '听力篇章',
  lecture: '讲座讲话'
}

/** 所有 accuracy 是 0–1 小数，统一转百分比整数。 */
const pct = (v: number): number => Math.round(v * 100)

/** 准确率趋势：平滑折线 + 面积渐变；单点时放大 symbol 让点可见。 */
export function trendOption(data: StatsOverview, p: ChartPalette): EChartsOption {
  const single = data.accuracyTrend.length === 1
  const option: EChartsOption = {
    backgroundColor: 'transparent',
    textStyle: { color: p.ink2, fontSize: 12 },
    grid: { left: 40, right: 14, top: 16, bottom: 26 },
    tooltip: { trigger: 'axis' },
    xAxis: {
      type: 'category',
      data: data.accuracyTrend.map((d) => d.date.slice(5)),
      boundaryGap: single ? true : false,
      ...axisBase(p)
    },
    yAxis: {
      type: 'value',
      min: 0,
      max: 100,
      ...axisBase(p),
      axisLabel: { color: p.ink3, fontSize: 11, formatter: '{value}%' }
    },
    series: [
      {
        name: '准确率',
        type: 'line',
        smooth: true,
        showSymbol: true,
        symbolSize: single ? 11 : 5,
        data: data.accuracyTrend.map((d) => pct(d.accuracy)),
        lineStyle: { color: p.brand500, width: 2 },
        itemStyle: { color: p.brand500 },
        areaStyle: {
          color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
            { offset: 0, color: p.brand500 },
            { offset: 1, color: p.surface }
          ]),
          opacity: 0.28
        }
      }
    ]
  }
  return option
}

/** Section 正确率：横向柱状，三段同色不同透明度。 */
export function sectionOption(data: StatsOverview, p: ChartPalette): EChartsOption {
  const rows = data.sectionAccuracy.filter((s) => s.total > 0)
  const opacities = [1, 0.66, 0.4]
  const option: EChartsOption = {
    backgroundColor: 'transparent',
    textStyle: { color: p.ink2, fontSize: 12 },
    grid: { left: 78, right: 42, top: 10, bottom: 10 },
    tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
    xAxis: { type: 'value', min: 0, max: 100, ...axisBase(p) },
    yAxis: {
      type: 'category',
      data: rows.map((s) => SECTION_LABEL[s.code]),
      ...axisBase(p)
    },
    series: [
      {
        type: 'bar',
        barWidth: 14,
        itemStyle: { color: p.brand500, borderRadius: [0, 4, 4, 0] },
        data: rows.map((s, i) => ({
          value: pct(s.accuracy),
          itemStyle: { opacity: opacities[i] ?? 1 }
        })),
        label: {
          show: true,
          position: 'right',
          color: p.ink2,
          fontSize: 11,
          formatter: '{c}%'
        }
      }
    ]
  }
  return option
}

/** 题型正确率：竖向柱状（少维度也稳定，不用雷达）。 */
export function typeOption(data: StatsOverview, p: ChartPalette): EChartsOption {
  const rows = data.typeAccuracy.filter((t) => t.total > 0)
  const option: EChartsOption = {
    backgroundColor: 'transparent',
    textStyle: { color: p.ink2, fontSize: 12 },
    grid: { left: 40, right: 14, top: 16, bottom: 26 },
    tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
    xAxis: {
      type: 'category',
      data: rows.map((t) => TYPE_LABEL[t.type]),
      ...axisBase(p)
    },
    yAxis: {
      type: 'value',
      min: 0,
      max: 100,
      ...axisBase(p),
      axisLabel: { color: p.ink3, fontSize: 11, formatter: '{value}%' }
    },
    series: [
      {
        type: 'bar',
        barWidth: 26,
        data: rows.map((t) => pct(t.accuracy)),
        itemStyle: { color: p.brand500, borderRadius: [4, 4, 0, 0] },
        label: {
          show: true,
          position: 'top',
          color: p.ink2,
          fontSize: 11,
          formatter: '{c}%'
        }
      }
    ]
  }
  return option
}

/** 学习活跃度：按日柱状，用 count（题数）作代理，brand-200 → brand-500 渐变。 */
export function activityOption(data: StatsOverview, p: ChartPalette): EChartsOption {
  const counts = data.accuracyTrend.map((d) => d.count)
  const maxCount = Math.max(1, ...counts)
  const option: EChartsOption = {
    backgroundColor: 'transparent',
    textStyle: { color: p.ink2, fontSize: 12 },
    grid: { left: 34, right: 14, top: 16, bottom: 26 },
    tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
    visualMap: {
      type: 'continuous',
      show: false,
      min: 0,
      max: maxCount,
      inRange: { color: [p.brand200, p.brand500] }
    },
    xAxis: {
      type: 'category',
      data: data.accuracyTrend.map((d) => d.date.slice(5)),
      ...axisBase(p)
    },
    yAxis: { type: 'value', minInterval: 1, ...axisBase(p) },
    series: [
      {
        type: 'bar',
        barWidth: '60%',
        data: counts,
        itemStyle: { borderRadius: [4, 4, 0, 0] }
      }
    ]
  }
  return option
}
