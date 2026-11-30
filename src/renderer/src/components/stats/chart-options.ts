import { echarts, type EChartsOption } from '../../lib/echarts-setup'
import type {
  MockExamStatsSummary,
  OverallStatsSummary,
  QuestionType,
  ReadingSectionCode,
  ReadingStatsSummary,
  SectionCode,
  StatsOverview,
  VocabStatsSummary,
  WtStatsSummary
} from '@shared/types/domain'
import { axisBase, subjectColorMap, tooltipBase, type ChartPalette } from './chart-theme'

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

const READING_SECTION_LABEL: Record<ReadingSectionCode, string> = {
  A: 'Sec A · 选词填空',
  B: 'Sec B · 长篇匹配',
  C1: 'Sec C1 · 仔细阅读1',
  C2: 'Sec C2 · 仔细阅读2'
}

/** 所有 accuracy / scoreRate 是 0–1 小数，统一转百分比整数。 */
const pct = (v: number): number => Math.round(v * 100)

function formatDurationShort(ms: number): string {
  const totalMin = Math.round(Math.max(0, ms) / 60_000)
  if (totalMin < 60) return `${totalMin}m`
  const h = Math.floor(totalMin / 60)
  const m = totalMin % 60
  return m > 0 ? `${h}h ${m}m` : `${h}h`
}

function createWeakDecal(p: ChartPalette) {
  return {
    symbol: 'rect',
    dashArrayX: [1, 0],
    dashArrayY: [4, 3],
    rotation: Math.PI / 4,
    color: p.surface
  }
}

/* ============================================================================
 * 一、既有听力 4 图（保持签名与行为 100% 兼容）
 * ============================================================================ */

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

/** 学习活跃度：按日题数柱状，柱顶直接数值 + 日均虚线 markLine。 */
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

/* ============================================================================
 * 二、全科总览 4 图
 * ============================================================================ */

/** 01 四科能力雷达图（听/读/写/译 0–100% 得分率 + 60% 及格参考圈） */
export function radarOption(
  overall: OverallStatsSummary,
  p: ChartPalette,
  reduceMotion = false
): EChartsOption {
  const dims = overall.radar
  const values = dims.map((d) => (d.scoreRate !== null ? pct(d.scoreRate) : 0))

  return {
    animation: !reduceMotion,
    animationDuration: reduceMotion ? 0 : 400,
    backgroundColor: 'transparent',
    textStyle: { color: p.ink2, fontSize: 12, fontFamily: p.fontSans },
    tooltip: {
      trigger: 'item',
      ...tooltipBase(p),
      formatter: () =>
        dims
          .map((d) => {
            if (d.scoreRate === null || d.avgScore === null) {
              return `<div style="display:flex;justify-content:space-between;gap:14px;"><span>${d.label}</span><span style="color:${p.ink3}">待测</span></div>`
            }
            return `<div style="display:flex;justify-content:space-between;gap:14px;"><span>${d.label}</span><span style="font-family:${p.fontMono};font-weight:600">${pct(d.scoreRate)}%（${d.avgScore.toFixed(1)}/${d.maxScore}）</span></div>`
          })
          .join('')
    },
    radar: {
      radius: '64%',
      center: ['50%', '52%'],
      splitNumber: 4,
      axisName: {
        color: p.ink2,
        fontSize: 11,
        fontFamily: p.fontSans,
        formatter: (name?: string) => {
          const item = dims.find((d) => d.label === name)
          if (!item) return name ?? ''
          return item.scoreRate !== null ? `${item.label}\n${pct(item.scoreRate)}%` : `${item.label}\n待测`
        }
      },
      axisLine: { lineStyle: { color: p.lineStrong } },
      splitLine: { lineStyle: { color: p.line } },
      splitArea: { areaStyle: { color: ['transparent', p.surfaceSunken] } },
      indicator: dims.map((d) => ({ name: d.label, max: 100 }))
    },
    series: [
      {
        name: '60% 及格参考线',
        type: 'radar',
        silent: true,
        tooltip: { show: false },
        data: [
          {
            name: '60% 及格参考线',
            value: [60, 60, 60, 60],
            symbol: 'none',
            lineStyle: { color: p.ink3, width: 1.2, type: 'dashed' },
            itemStyle: { color: p.ink3 },
            areaStyle: { opacity: 0 }
          }
        ]
      },
      {
        name: '四科能力',
        type: 'radar',
        data: [
          {
            name: '当前水平',
            value: values,
            symbol: 'circle',
            symbolSize: 6,
            lineStyle: { color: p.accent, width: 2.25 },
            itemStyle: { color: p.accent, borderColor: p.surface, borderWidth: 1.5 },
            areaStyle: { color: p.accentMid, opacity: 0.45 }
          }
        ]
      }
    ]
  }
}

/** 02 全科每日活跃堆叠柱状图（支持「学习时长(分)」与「分科活跃量」切换） */
export function overallDailyActivityOption(
  overall: OverallStatsSummary,
  metric: 'count' | 'minutes',
  p: ChartPalette,
  reduceMotion = false
): EChartsOption {
  const days = overall.dailyActivity
  const colors = subjectColorMap(p)
  const labels = days.map((d) => d.date.slice(5))

  if (metric === 'minutes') {
    const mins = days.map((d) => Math.max(0, Math.round(d.studyMs / 60_000)))
    const active = mins.filter((m) => m > 0)
    const avgMin = active.length > 0 ? Math.round(active.reduce((a, b) => a + b, 0) / active.length) : 0
    const maxMin = mins.length > 0 ? Math.max(...mins) : 0

    return {
      animation: !reduceMotion,
      animationDuration: reduceMotion ? 0 : 360,
      backgroundColor: 'transparent',
      textStyle: { color: p.ink2, fontSize: 12, fontFamily: p.fontSans },
      grid: { left: 42, right: 16, top: 28, bottom: 26 },
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        ...tooltipBase(p),
        valueFormatter: (v) => `${v ?? 0} 分钟`
      },
      xAxis: { type: 'category', data: labels, ...axisBase(p) },
      yAxis: {
        type: 'value',
        minInterval: 1,
        ...axisBase(p),
        axisLabel: { color: p.ink3, fontSize: 11, fontFamily: p.fontMono, formatter: '{value}m' }
      },
      series: [
        {
          name: '学习时长',
          type: 'bar',
          barWidth: '58%',
          data: mins.map((m) => ({
            value: m,
            itemStyle: {
              color: m > 0 && m === maxMin ? p.accent : p.accentMid,
              borderColor: p.accent,
              borderWidth: m > 0 ? 1 : 0,
              borderRadius: [4, 4, 0, 0]
            }
          })),
          label: {
            show: true,
            position: 'top',
            color: p.ink2,
            fontSize: 11,
            fontFamily: p.fontMono,
            formatter: (params) => (Number(params.value) > 0 ? `${String(params.value)}m` : '')
          },
          markLine:
            mins.length >= 2 && avgMin > 0
              ? {
                  silent: true,
                  symbol: 'none',
                  lineStyle: { type: 'dashed', color: p.ink3, width: 1.25 },
                  label: {
                    position: 'insideEndTop',
                    formatter: `日均 ${avgMin}m`,
                    color: p.ink2,
                    fontSize: 11,
                    fontFamily: p.fontMono,
                    backgroundColor: p.surface,
                    padding: [2, 6],
                    borderRadius: 4
                  },
                  data: [{ yAxis: avgMin, name: '日均' }]
                }
              : undefined
        }
      ]
    }
  }

  return {
    animation: !reduceMotion,
    animationDuration: reduceMotion ? 0 : 360,
    backgroundColor: 'transparent',
    textStyle: { color: p.ink2, fontSize: 12, fontFamily: p.fontSans },
    legend: {
      top: 0,
      right: 0,
      itemWidth: 10,
      itemHeight: 10,
      textStyle: { color: p.ink3, fontSize: 11, fontFamily: p.fontSans }
    },
    grid: { left: 40, right: 16, top: 32, bottom: 26 },
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      ...tooltipBase(p)
    },
    xAxis: { type: 'category', data: labels, ...axisBase(p) },
    yAxis: { type: 'value', minInterval: 1, ...axisBase(p) },
    series: [
      {
        name: '听力题',
        type: 'bar',
        stack: 'activity',
        barWidth: '58%',
        itemStyle: { color: colors.listening },
        data: days.map((d) => d.listeningCount)
      },
      {
        name: '阅读题',
        type: 'bar',
        stack: 'activity',
        barWidth: '58%',
        itemStyle: { color: colors.reading },
        data: days.map((d) => d.readingCount)
      },
      {
        name: '写译篇',
        type: 'bar',
        stack: 'activity',
        barWidth: '58%',
        itemStyle: { color: colors.writing_translation },
        data: days.map((d) => d.wtCount)
      },
      {
        name: '词汇次',
        type: 'bar',
        stack: 'activity',
        barWidth: '58%',
        itemStyle: { color: colors.vocab, borderRadius: [3, 3, 0, 0] },
        data: days.map((d) => d.vocabCount)
      }
    ]
  }
}

/** 03 各科学习时长分布环形图 */
export function subjectDistributionOption(
  overall: OverallStatsSummary,
  p: ChartPalette,
  reduceMotion = false
): EChartsOption {
  const colors = subjectColorMap(p)
  const items = overall.subjectBreakdown.filter((s) => s.studyMs > 0)

  return {
    animation: !reduceMotion,
    animationDuration: reduceMotion ? 0 : 400,
    backgroundColor: 'transparent',
    textStyle: { color: p.ink2, fontSize: 12, fontFamily: p.fontSans },
    tooltip: {
      trigger: 'item',
      ...tooltipBase(p),
      formatter: (params) => {
        const d = (params as { data?: { rawMs?: number; count?: number; unit?: string }; name?: string; percent?: number })
        const rawMs = d.data?.rawMs ?? 0
        const count = d.data?.count ?? 0
        const unit = d.data?.unit ?? ''
        return `${d.name ?? ''}<br/>时长：<b>${formatDurationShort(rawMs)}</b>（${d.percent ?? 0}%）<br/>产出：${count} ${unit}`
      }
    },
    legend: {
      bottom: 0,
      left: 'center',
      itemWidth: 10,
      itemHeight: 10,
      textStyle: { color: p.ink2, fontSize: 11, fontFamily: p.fontSans }
    },
    title: {
      text: formatDurationShort(overall.totalStudyMs),
      subtext: '全科总时长',
      left: 'center',
      top: '36%',
      textStyle: {
        color: p.ink,
        fontSize: 18,
        fontWeight: 700,
        fontFamily: p.fontMono
      },
      subtextStyle: {
        color: p.ink3,
        fontSize: 11,
        fontFamily: p.fontSans
      }
    },
    series: [
      {
        name: '时长占比',
        type: 'pie',
        radius: ['52%', '74%'],
        center: ['50%', '44%'],
        avoidLabelOverlap: true,
        itemStyle: { borderColor: p.surface, borderWidth: 2, borderRadius: 4 },
        label: {
          show: true,
          color: p.ink2,
          fontSize: 11,
          fontFamily: p.fontMono,
          formatter: '{b} {d}%'
        },
        labelLine: { length: 10, length2: 8, lineStyle: { color: p.lineStrong } },
        data: items.map((s) => ({
          name: s.label,
          value: Math.max(1, Math.round(s.studyMs / 60_000)),
          rawMs: s.studyMs,
          count: s.count,
          unit: s.unit,
          itemStyle: { color: colors[s.subject] }
        }))
      }
    ]
  }
}

/** 04 710 分全真模考总分走势折线（带 425 及格线 + 550 高分线） */
export function mockScoreTrendOption(
  mockExam: MockExamStatsSummary,
  p: ChartPalette,
  reduceMotion = false
): EChartsOption {
  const pts = mockExam.scoreTrend.filter((s) => s.totalScore !== null)
  const single = pts.length === 1
  const lastIdx = pts.length - 1

  return {
    animation: !reduceMotion,
    animationDuration: reduceMotion ? 0 : 380,
    backgroundColor: 'transparent',
    textStyle: { color: p.ink2, fontSize: 12, fontFamily: p.fontSans },
    grid: { left: 46, right: 20, top: 28, bottom: 26 },
    tooltip: {
      trigger: 'axis',
      ...tooltipBase(p),
      formatter: (params) => {
        const arr = Array.isArray(params) ? params : [params]
        const idx = (arr[0] as { dataIndex?: number } | undefined)?.dataIndex ?? 0
        const item = pts[idx]
        if (!item) return ''
        const l = item.listeningScore !== null ? item.listeningScore.toFixed(1) : '—'
        const r = item.readingScore !== null ? item.readingScore.toFixed(1) : '—'
        const w = item.writingScore !== null ? item.writingScore.toFixed(1) : '—'
        const t = item.translationScore !== null ? item.translationScore.toFixed(1) : '—'
        const esc = (s: string): string =>
          s.replace(/[&<>"']/g, (ch) =>
            ch === '&'
              ? '&amp;'
              : ch === '<'
                ? '&lt;'
                : ch === '>'
                  ? '&gt;'
                  : ch === '"'
                    ? '&quot;'
                    : '&#39;'
          )
        return [
          `<b>${esc(item.title)}</b> (${esc(item.date)})`,
          `总分：<b style="font-family:${p.fontMono}">${item.totalScore?.toFixed(1) ?? '—'}</b> / 710`,
          `听 ${l} · 读 ${r} · 写 ${w} · 译 ${t}`
        ].join('<br/>')
      }
    },
    xAxis: {
      type: 'category',
      data: pts.map((d) => d.date.slice(5)),
      boundaryGap: single,
      ...axisBase(p)
    },
    yAxis: {
      type: 'value',
      min: 200,
      max: 710,
      ...axisBase(p),
      axisLabel: { color: p.ink3, fontSize: 11, fontFamily: p.fontMono }
    },
    series: [
      {
        name: '710 总分',
        type: 'line',
        smooth: true,
        symbol: 'circle',
        showSymbol: true,
        symbolSize: single ? 10 : 7,
        data: pts.map((d, idx) => ({
          value: d.totalScore ?? 0,
          label:
            idx === lastIdx || single
              ? {
                  show: true,
                  position: 'top',
                  color: p.ink,
                  fontSize: 11,
                  fontWeight: 600,
                  fontFamily: p.fontMono,
                  formatter: '{c}'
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
          opacity: 0.45
        },
        markLine: {
          silent: true,
          symbol: 'none',
          data: [
            {
              yAxis: 425,
              name: '及格线',
              lineStyle: { type: 'dashed', color: p.warn, width: 1.25 },
              label: {
                position: 'insideStartTop',
                formatter: '425 过线',
                color: p.warn,
                fontSize: 10,
                fontFamily: p.fontMono,
                backgroundColor: p.surface,
                padding: [1, 5],
                borderRadius: 3
              }
            },
            {
              yAxis: 550,
              name: '高分线',
              lineStyle: { type: 'dotted', color: p.ok, width: 1.25 },
              label: {
                position: 'insideEndTop',
                formatter: '550 高分',
                color: p.ok,
                fontSize: 10,
                fontFamily: p.fontMono,
                backgroundColor: p.surface,
                padding: [1, 5],
                borderRadius: 3
              }
            }
          ]
        }
      }
    ]
  }
}

/* ============================================================================
 * 三、阅读理解 2 图
 * ============================================================================ */

/** 阅读按日正确率与估算分趋势 */
export function readingTrendOption(
  reading: ReadingStatsSummary,
  p: ChartPalette,
  reduceMotion = false
): EChartsOption {
  const pts = reading.accuracyTrend
  const single = pts.length === 1
  const lastIdx = pts.length - 1
  const totalQ = pts.reduce((s, d) => s + d.count, 0)
  const avgPct =
    pts.length === 0
      ? 0
      : totalQ > 0
        ? Math.round((pts.reduce((s, d) => s + d.accuracy * d.count, 0) / totalQ) * 100)
        : Math.round((pts.reduce((s, d) => s + d.accuracy, 0) / pts.length) * 100)

  return {
    animation: !reduceMotion,
    animationDuration: reduceMotion ? 0 : 360,
    backgroundColor: 'transparent',
    textStyle: { color: p.ink2, fontSize: 12, fontFamily: p.fontSans },
    grid: { left: 44, right: 20, top: 28, bottom: 26 },
    tooltip: {
      trigger: 'axis',
      ...tooltipBase(p),
      formatter: (params) => {
        const arr = Array.isArray(params) ? params : [params]
        const idx = (arr[0] as { dataIndex?: number } | undefined)?.dataIndex ?? 0
        const item = pts[idx]
        if (!item) return ''
        const scoreStr =
          item.avgScaledScore !== null ? `<br/>估算均分：<b>${item.avgScaledScore.toFixed(1)}</b> / 248.5` : ''
        return `${item.date}<br/>正确率：<b>${pct(item.accuracy)}%</b>（${item.count} 题）${scoreStr}`
      }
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
        name: '阅读正确率',
        type: 'line',
        smooth: true,
        symbol: 'circle',
        showSymbol: true,
        symbolSize: single ? 10 : 6,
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
        lineStyle: { color: p.ok, width: 2.25 },
        itemStyle: { color: p.ok, borderColor: p.surface, borderWidth: 1.5 },
        areaStyle: {
          color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
            { offset: 0, color: p.okMid },
            { offset: 1, color: p.surface }
          ]),
          opacity: 0.6
        },
        markLine:
          pts.length >= 2
            ? {
                silent: true,
                symbol: 'none',
                lineStyle: { type: 'dashed', color: p.ink3, width: 1.25 },
                label: {
                  position: 'insideEndTop',
                  formatter: `均值 ${avgPct}%`,
                  color: p.ink2,
                  fontSize: 11,
                  fontFamily: p.fontMono,
                  backgroundColor: p.surface,
                  padding: [2, 6],
                  borderRadius: 4
                },
                data: [{ yAxis: avgPct, name: '均值' }]
              }
            : undefined
      }
    ]
  }
}

/** 阅读 Section A / B / C1 / C2 正确率横向柱状（含薄弱项贴花） */
export function readingSectionOption(
  reading: ReadingStatsSummary,
  p: ChartPalette,
  reduceMotion = false
): EChartsOption {
  const rows = reading.sectionAccuracy.filter((s) => s.total > 0)
  const vals = rows.map((s) => pct(s.accuracy))
  const minVal = vals.length > 0 ? Math.min(...vals) : 0
  const maxVal = vals.length > 0 ? Math.max(...vals) : 0
  const hasWeak = rows.length >= 2 && maxVal - minVal >= 5

  return {
    animation: !reduceMotion,
    animationDuration: reduceMotion ? 0 : 360,
    backgroundColor: 'transparent',
    textStyle: { color: p.ink2, fontSize: 12, fontFamily: p.fontSans },
    grid: { left: 124, right: 86, top: 14, bottom: 16 },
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
      data: rows.map((s) => READING_SECTION_LABEL[s.code]),
      ...axisBase(p),
      axisLabel: { color: p.ink2, fontSize: 11, fontFamily: p.fontSans }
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
              color: isWeak ? p.warn : p.ok,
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
            return `${String(datum?.value ?? params.value)}% · ${datum?.totalCount ?? 0}题`
          }
        }
      }
    ]
  }
}

/* ============================================================================
 * 四、写作翻译 2 图
 * ============================================================================ */

/** 写作 vs 翻译 AI 评分走势双折线（0–106.5，含 63.9 及格参考线） */
export function wtScoreTrendOption(
  wt: WtStatsSummary,
  p: ChartPalette,
  reduceMotion = false
): EChartsOption {
  const pts = wt.scoreTrend
  const labels = pts.map((pt, i) => `${pt.date.slice(5)} #${i + 1}`)
  const writingSeries = pts.map((pt) => (pt.taskType === 'writing' ? pt.score : null))
  const translationSeries = pts.map((pt) => (pt.taskType === 'translation' ? pt.score : null))

  return {
    animation: !reduceMotion,
    animationDuration: reduceMotion ? 0 : 360,
    backgroundColor: 'transparent',
    textStyle: { color: p.ink2, fontSize: 12, fontFamily: p.fontSans },
    legend: {
      top: 0,
      right: 0,
      itemWidth: 10,
      itemHeight: 10,
      textStyle: { color: p.ink3, fontSize: 11, fontFamily: p.fontSans }
    },
    grid: { left: 46, right: 20, top: 32, bottom: 26 },
    tooltip: {
      trigger: 'axis',
      ...tooltipBase(p),
      formatter: (params) => {
        const arr = Array.isArray(params) ? params : [params]
        const idx = (arr[0] as { dataIndex?: number } | undefined)?.dataIndex ?? 0
        const item = pts[idx]
        if (!item) return ''
        const taskLabel = item.taskType === 'writing' ? 'Part I 写作' : 'Part IV 翻译'
        return `${item.date} · ${taskLabel}<br/>得分：<b>${item.score.toFixed(1)}</b> / 106.5<br/>词数：${item.wordCount} 词`
      }
    },
    xAxis: { type: 'category', data: labels, ...axisBase(p) },
    yAxis: {
      type: 'value',
      min: 0,
      max: 106.5,
      ...axisBase(p),
      axisLabel: { color: p.ink3, fontSize: 11, fontFamily: p.fontMono }
    },
    series: [
      {
        name: '写作',
        type: 'line',
        smooth: true,
        connectNulls: true,
        symbol: 'circle',
        symbolSize: 7,
        lineStyle: { color: p.accent, width: 2.25 },
        itemStyle: { color: p.accent, borderColor: p.surface, borderWidth: 1.5 },
        data: writingSeries,
        markLine: {
          silent: true,
          symbol: 'none',
          lineStyle: { type: 'dashed', color: p.ink3, width: 1.2 },
          label: {
            position: 'insideStartTop',
            formatter: '63.9 及格线',
            color: p.ink2,
            fontSize: 10,
            fontFamily: p.fontMono,
            backgroundColor: p.surface,
            padding: [1, 5],
            borderRadius: 3
          },
          data: [{ yAxis: 63.9, name: '及格线' }]
        }
      },
      {
        name: '翻译',
        type: 'line',
        smooth: true,
        connectNulls: true,
        symbol: 'diamond',
        symbolSize: 8,
        lineStyle: { color: p.warn, width: 2.25 },
        itemStyle: { color: p.warn, borderColor: p.surface, borderWidth: 1.5 },
        data: translationSeries
      }
    ]
  }
}

/** 写译历次词数对比柱状图（带 150 词考纲参考线） */
export function wtWordsOption(
  wt: WtStatsSummary,
  p: ChartPalette,
  reduceMotion = false
): EChartsOption {
  const pts = wt.scoreTrend.filter((pt) => pt.wordCount > 0)
  const labels = pts.map((pt, i) => `${pt.date.slice(5)} #${i + 1}`)

  return {
    animation: !reduceMotion,
    animationDuration: reduceMotion ? 0 : 360,
    backgroundColor: 'transparent',
    textStyle: { color: p.ink2, fontSize: 12, fontFamily: p.fontSans },
    grid: { left: 42, right: 18, top: 28, bottom: 26 },
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      ...tooltipBase(p),
      formatter: (params) => {
        const arr = Array.isArray(params) ? params : [params]
        const idx = (arr[0] as { dataIndex?: number } | undefined)?.dataIndex ?? 0
        const item = pts[idx]
        if (!item) return ''
        const taskLabel = item.taskType === 'writing' ? '写作' : '翻译'
        return `${item.date} · ${taskLabel}<br/>词数：<b>${item.wordCount} 词</b> · 得分 ${item.score.toFixed(1)}`
      }
    },
    xAxis: { type: 'category', data: labels, ...axisBase(p) },
    yAxis: {
      type: 'value',
      minInterval: 20,
      ...axisBase(p),
      axisLabel: { color: p.ink3, fontSize: 11, fontFamily: p.fontMono }
    },
    series: [
      {
        name: '词数',
        type: 'bar',
        barWidth: '52%',
        data: pts.map((pt) => ({
          value: pt.wordCount,
          itemStyle: {
            color: pt.taskType === 'writing' ? p.accent : p.warn,
            borderRadius: [4, 4, 0, 0]
          }
        })),
        label: {
          show: true,
          position: 'top',
          color: p.ink2,
          fontSize: 11,
          fontFamily: p.fontMono,
          formatter: '{c}'
        },
        markLine: {
          silent: true,
          symbol: 'none',
          lineStyle: { type: 'dashed', color: p.ink3, width: 1.2 },
          label: {
            position: 'insideEndTop',
            formatter: '参考 150词',
            color: p.ink2,
            fontSize: 10,
            fontFamily: p.fontMono,
            backgroundColor: p.surface,
            padding: [1, 5],
            borderRadius: 3
          },
          data: [{ yAxis: 150, name: '参考词数' }]
        }
      }
    ]
  }
}

/* ============================================================================
 * 五、词汇中心图 & 全真模考四维对比图
 * ============================================================================ */

/** 每日词汇复习活跃柱状图 */
export function vocabDailyOption(
  vocab: VocabStatsSummary,
  p: ChartPalette,
  reduceMotion = false
): EChartsOption {
  const pts = vocab.dailyTrend
  const counts = pts.map((d) => d.reviews)
  const maxVal = counts.length > 0 ? Math.max(...counts) : 0
  const avgVal = pts.length > 0 ? Math.round(counts.reduce((a, b) => a + b, 0) / pts.length) : 0

  return {
    animation: !reduceMotion,
    animationDuration: reduceMotion ? 0 : 360,
    backgroundColor: 'transparent',
    textStyle: { color: p.ink2, fontSize: 12, fontFamily: p.fontSans },
    grid: { left: 42, right: 16, top: 28, bottom: 26 },
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      ...tooltipBase(p),
      formatter: (params) => {
        const arr = Array.isArray(params) ? params : [params]
        const idx = (arr[0] as { dataIndex?: number } | undefined)?.dataIndex ?? 0
        const item = pts[idx]
        if (!item) return ''
        return `${item.date}<br/>复习词次：<b>${item.reviews} 次</b><br/>学习用时：${formatDurationShort(item.studyMs)}`
      }
    },
    xAxis: { type: 'category', data: pts.map((d) => d.date.slice(5)), ...axisBase(p) },
    yAxis: { type: 'value', minInterval: 1, ...axisBase(p) },
    series: [
      {
        name: '复习词次',
        type: 'bar',
        barWidth: '58%',
        data: counts.map((cnt) => ({
          value: cnt,
          itemStyle: {
            color: cnt > 0 && cnt === maxVal ? p.ok : p.okMid,
            borderColor: p.ok,
            borderWidth: cnt > 0 ? 1 : 0,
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
          pts.length >= 2 && avgVal > 0
            ? {
                silent: true,
                symbol: 'none',
                lineStyle: { type: 'dashed', color: p.ink3, width: 1.25 },
                label: {
                  position: 'insideEndTop',
                  formatter: `日均 ${avgVal}词`,
                  color: p.ink2,
                  fontSize: 11,
                  fontFamily: p.fontMono,
                  backgroundColor: p.surface,
                  padding: [2, 6],
                  borderRadius: 4
                },
                data: [{ yAxis: avgVal, name: '日均' }]
              }
            : undefined
      }
    ]
  }
}

/** 全真模考四科分项均分得分率对比柱状图 */
export function mockDimensionCompareOption(
  mockExam: MockExamStatsSummary,
  p: ChartPalette,
  reduceMotion = false
): EChartsOption {
  const rows = [
    { label: '听力 (248.5)', avg: mockExam.avgListeningScore, max: 248.5, color: p.accent },
    { label: '阅读 (248.5)', avg: mockExam.avgReadingScore, max: 248.5, color: p.ok },
    { label: '写作 (106.5)', avg: mockExam.avgWritingScore, max: 106.5, color: p.warn },
    { label: '翻译 (106.5)', avg: mockExam.avgTranslationScore, max: 106.5, color: p.ink2 }
  ].filter((r) => r.avg !== null)

  const rates = rows.map((r) => pct((r.avg ?? 0) / r.max))
  const minRate = rates.length > 0 ? Math.min(...rates) : 0
  const maxRate = rates.length > 0 ? Math.max(...rates) : 0
  const hasWeak = rows.length >= 2 && maxRate - minRate >= 5

  return {
    animation: !reduceMotion,
    animationDuration: reduceMotion ? 0 : 360,
    backgroundColor: 'transparent',
    textStyle: { color: p.ink2, fontSize: 12, fontFamily: p.fontSans },
    grid: { left: 98, right: 98, top: 18, bottom: 20 },
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      ...tooltipBase(p),
      formatter: (params) => {
        const arr = Array.isArray(params) ? params : [params]
        const idx = (arr[0] as { dataIndex?: number } | undefined)?.dataIndex ?? 0
        const item = rows[idx]
        if (!item || item.avg === null) return ''
        return `${item.label}<br/>模考均分：<b>${item.avg.toFixed(1)}</b> / ${item.max}（${pct(item.avg / item.max)}%）`
      }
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
      data: rows.map((r) => r.label),
      ...axisBase(p),
      axisLabel: { color: p.ink2, fontSize: 11, fontFamily: p.fontMono }
    },
    series: [
      {
        name: '得分率',
        type: 'bar',
        barWidth: 18,
        data: rows.map((r) => {
          const val = pct((r.avg ?? 0) / r.max)
          const isWeak = hasWeak && val === minRate
          return {
            value: val,
            rawAvg: r.avg ?? 0,
            itemStyle: {
              color: isWeak ? p.warn : r.color,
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
            const datum = params.data as { value?: number; rawAvg?: number } | undefined
            return `${datum?.rawAvg?.toFixed(1) ?? '0'}分 (${String(datum?.value ?? params.value)}%)`
          }
        },
        markLine: {
          silent: true,
          symbol: 'none',
          lineStyle: { type: 'dashed', color: p.ink3, width: 1.2 },
          label: { show: false },
          data: [{ xAxis: 60 }]
        }
      }
    ]
  }
}
