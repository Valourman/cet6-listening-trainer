import { QUESTION_TYPE_TITLES, type StatsOverview } from '@shared/types/domain'

export interface StatsInsights {
  overview: string
  trend: string
  section: string
  type: string
  activity: string
  tag: string
}

const pct = (v: number): number => Math.round(v * 100)

export function buildOverviewInsight(data: StatsOverview): string {
  if (data.totalAttempts <= 0) {
    return '当前筛选窗口暂无已交卷记录，完成一套真题即可生成学习画像。'
  }
  const avgMin = Math.max(1, Math.round(data.totalStudyMs / data.totalAttempts / 60_000))
  if (data.streakDays >= 3) {
    return `累计提交 ${data.totalAttempts} 次、平均每次 ${avgMin} 分钟，已连续坚持 ${data.streakDays} 天。`
  }
  if (data.streakDays === 0) {
    return `累计提交 ${data.totalAttempts} 次、平均每次 ${avgMin} 分钟，今天完成 1 组练习即可开启连击。`
  }
  return `累计提交 ${data.totalAttempts} 次、平均每次 ${avgMin} 分钟，当前已连续学习 ${data.streakDays} 天。`
}

export function buildTrendInsight(data: StatsOverview): string {
  const pts = data.accuracyTrend
  if (pts.length === 0) {
    return '暂无每日趋势数据。'
  }
  if (pts.length === 1) {
    return `仅 ${pts[0].date.slice(5)} 有记录（正确率 ${pct(pts[0].accuracy)}%，共 ${pts[0].count} 题），再练一天即可形成趋势。`
  }
  const totalQuestions = pts.reduce((sum, p) => sum + p.count, 0)
  const weightedSum = pts.reduce((sum, p) => sum + p.accuracy * p.count, 0)
  const avgPct =
    totalQuestions > 0
      ? Math.round((weightedSum / totalQuestions) * 100)
      : Math.round((pts.reduce((sum, p) => sum + p.accuracy, 0) / pts.length) * 100)
  const firstPct = pct(pts[0].accuracy)
  const lastPct = pct(pts[pts.length - 1].accuracy)
  const deltaPp = lastPct - firstPct

  if (deltaPp >= 3) {
    return `阶段正确率呈上升趋势，从 ${firstPct}% 提升至 ${lastPct}%（+${deltaPp} 个百分点），均值 ${avgPct}%。`
  }
  if (deltaPp <= -3) {
    return `阶段正确率较期初回调 ${Math.abs(deltaPp)} 个百分点（均值 ${avgPct}%），建议针对错题集中复盘。`
  }
  return `阶段正确率表现稳定，维持在 ${avgPct}% 左右（波动 ${deltaPp >= 0 ? '+' : ''}${deltaPp} 个百分点）。`
}

export function buildSectionInsight(data: StatsOverview): string {
  const rows = data.sectionAccuracy.filter((s) => s.total > 0)
  if (rows.length === 0) {
    return '暂无分 Section 作答样本。'
  }
  if (rows.length === 1) {
    return `当前仅作答 Section ${rows[0].code}（${pct(rows[0].accuracy)}%，共 ${rows[0].total} 题）。`
  }
  const sorted = [...rows].sort((a, b) => a.accuracy - b.accuracy)
  const minRow = sorted[0]
  const maxRow = sorted[sorted.length - 1]
  const minPct = pct(minRow.accuracy)
  const maxPct = pct(maxRow.accuracy)
  const gap = maxPct - minPct

  if (gap < 5) {
    return `各 Section 表现均衡（差距仅 ${gap} 个百分点，最高 Section ${maxRow.code} ${maxPct}%）。`
  }
  return `Section ${minRow.code} 相对薄弱（${minPct}%），较 Section ${maxRow.code}（${maxPct}%）低 ${gap} 个百分点。`
}

export function buildTypeInsight(data: StatsOverview): string {
  const rows = data.typeAccuracy.filter((t) => t.total > 0)
  if (rows.length === 0) {
    return '暂无分题型作答样本。'
  }
  if (rows.length === 1) {
    const title = QUESTION_TYPE_TITLES[rows[0].type]
    return `当前仅作答「${title}」（${pct(rows[0].accuracy)}%，共 ${rows[0].total} 题）。`
  }
  const sorted = [...rows].sort((a, b) => a.accuracy - b.accuracy)
  const minType = sorted[0]
  const maxType = sorted[sorted.length - 1]
  const minPct = pct(minType.accuracy)
  const maxPct = pct(maxType.accuracy)
  const gap = maxPct - minPct
  const minTitle = QUESTION_TYPE_TITLES[minType.type]

  if (gap < 5) {
    return `各题型正确率相近（维持在 ${minPct}%–${maxPct}%），整体发挥稳定。`
  }
  return `「${minTitle}」正确率最低（${minPct}%，作答 ${minType.total} 题），建议优先安排专项突破。`
}

export function buildActivityInsight(data: StatsOverview): string {
  const pts = data.accuracyTrend
  const totalQ = pts.reduce((sum, d) => sum + d.count, 0)
  const activeDays = pts.filter((d) => d.count > 0).length
  if (totalQ === 0 || activeDays === 0) {
    return '暂无每日作答题量记录。'
  }
  let peak = pts[0]
  for (const pt of pts) {
    if (pt.count > peak.count) peak = pt
  }
  return `共在 ${activeDays} 个活跃日完成 ${totalQ} 题（日均 ${Math.round(totalQ / activeDays)} 题），单日峰值 ${peak.count} 题（${peak.date.slice(5)}）。`
}

export function buildTagInsight(data: StatsOverview): string {
  const totalTagged = data.wrongByTag.reduce((sum, t) => sum + t.count, 0)
  if (totalTagged === 0 || data.wrongByTag.length === 0) {
    return '暂无错题标签数据，在错题本勾选错因标签后自动统计。'
  }
  const top = [...data.wrongByTag].sort((a, b) => b.count - a.count)[0]
  const share = Math.round((top.count / totalTagged) * 100)
  return `首要错因集中在「${top.tag}」（${top.count} 题，占标注错题总频次的 ${share}%）。`
}

export function buildStatsInsights(data: StatsOverview): StatsInsights {
  return {
    overview: buildOverviewInsight(data),
    trend: buildTrendInsight(data),
    section: buildSectionInsight(data),
    type: buildTypeInsight(data),
    activity: buildActivityInsight(data),
    tag: buildTagInsight(data)
  }
}
