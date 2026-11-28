import {
  QUESTION_TYPE_TITLES,
  type MockExamStatsSummary,
  type OverallStatsSummary,
  type ReadingSectionCode,
  type ReadingStatsSummary,
  type StatsOverview,
  type VocabStatsSummary,
  type WtStatsSummary
} from '@shared/types/domain'

export interface StatsInsights {
  overview: string
  trend: string
  section: string
  type: string
  activity: string
  tag: string
}

const pct = (v: number): number => Math.round(v * 100)

const READING_SEC_TITLES: Record<ReadingSectionCode, string> = {
  A: 'Section A 选词填空',
  B: 'Section B 长篇匹配',
  C1: 'Section C1 仔细阅读',
  C2: 'Section C2 仔细阅读'
}

function fmtMinutes(ms: number): string {
  const totalMin = Math.round(Math.max(0, ms) / 60_000)
  if (totalMin < 60) return `${totalMin} 分钟`
  const h = Math.floor(totalMin / 60)
  const m = totalMin % 60
  return m > 0 ? `${h} 小时 ${m} 分钟` : `${h} 小时`
}

export function buildOverviewInsight(data: StatsOverview): string {
  const overall = data.overall
  if (overall) {
    const hasActivity = overall.totalSessions > 0 || overall.totalStudyMs > 0
    if (!hasActivity) {
      return '当前筛选窗口暂无全科训练记录，完成任意一科练习或背诵即可生成四维学习画像。'
    }
    const parts: string[] = []
    parts.push(`区间累计投入 ${fmtMinutes(overall.totalStudyMs)}（活跃 ${overall.activeDays} 天）`)
    if (overall.streakDays >= 3) {
      parts.push(`已连续坚持 ${overall.streakDays} 天`)
    } else if (overall.streakDays > 0) {
      parts.push(`当前连击 ${overall.streakDays} 天`)
    } else {
      parts.push('今日完成 1 组任意科目即可开启连击')
    }

    const measured = overall.radar.filter((d) => d.scoreRate !== null)
    if (measured.length >= 2) {
      const sorted = [...measured].sort((a, b) => (a.scoreRate ?? 0) - (b.scoreRate ?? 0))
      const weakest = sorted[0]
      const strongest = sorted[sorted.length - 1]
      const gap = pct((strongest.scoreRate ?? 0) - (weakest.scoreRate ?? 0))
      if (gap >= 8) {
        parts.push(
          `当前「${weakest.label}」相对偏弱（得分率 ${pct(weakest.scoreRate ?? 0)}%，低于「${strongest.label}」${gap} 个百分点）`
        )
      } else {
        parts.push(`已测 ${measured.length} 科表现均衡`)
      }
    }
    if (overall.estimatedTotalScore !== null) {
      parts.push(
        overall.estimatedTotalScore >= 425
          ? `综合推算约 ${overall.estimatedTotalScore.toFixed(1)} / 710（已达过线水平）`
          : `综合推算约 ${overall.estimatedTotalScore.toFixed(1)} / 710，距 425 过线尚差 ${(425 - overall.estimatedTotalScore).toFixed(1)} 分`
      )
    }
    return `${parts.join('，')}。`
  }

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
    return '暂无每日听力趋势数据。'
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
    return '暂无每日听力作答题量记录。'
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

/* ============================================================================
 * 全科 & 分科新增洞察函数
 * ============================================================================ */

export function buildRadarInsight(overall: OverallStatsSummary): string {
  const measured = overall.radar.filter((d) => d.scoreRate !== null)
  if (measured.length === 0) {
    return '尚无可用于能力评估的四科样本，完成听力、阅读或已评分写译后自动生成四维雷达。'
  }
  if (measured.length === 1) {
    const only = measured[0]
    return `当前仅采集到「${only.label}」维度（得分率 ${pct(only.scoreRate ?? 0)}%），补齐其他科目可解锁全科 710 分估算。`
  }
  const sorted = [...measured].sort((a, b) => (a.scoreRate ?? 0) - (b.scoreRate ?? 0))
  const low = sorted[0]
  const high = sorted[sorted.length - 1]
  const missing = overall.radar.filter((d) => d.scoreRate === null).map((d) => d.label)
  const missingHint = missing.length > 0 ? `；${missing.join('、')}暂缺评分样本` : ''
  return `最强项为「${high.label}」（${pct(high.scoreRate ?? 0)}%），最短板为「${low.label}」（${pct(low.scoreRate ?? 0)}%）${missingHint}。`
}

export function buildOverallActivityInsight(overall: OverallStatsSummary): string {
  const days = overall.dailyActivity
  if (days.length === 0) {
    return '当前区间尚无全科学习活跃记录。'
  }
  const totalQ = days.reduce((s, d) => s + d.listeningCount + d.readingCount, 0)
  const totalWt = days.reduce((s, d) => s + d.wtCount, 0)
  const totalVocab = days.reduce((s, d) => s + d.vocabCount, 0)
  const avgMin = Math.round(overall.totalStudyMs / days.length / 60_000)
  return `区间内共活跃 ${days.length} 天（日均约 ${avgMin} 分钟），累计产出客观题 ${totalQ} 道、写译 ${totalWt} 篇、词汇复习 ${totalVocab} 词次。`
}

export function buildSubjectDistInsight(overall: OverallStatsSummary): string {
  const active = overall.subjectBreakdown.filter((s) => s.studyMs > 0)
  if (active.length === 0) {
    return '各科学习时长均为 0，开始任意科目训练后将展示时间分配结构。'
  }
  const top = [...active].sort((a, b) => b.studyMs - a.studyMs)[0]
  const sharePct = Math.round(top.share * 100)
  if (active.length === 1) {
    return `当前全部时长均投入在「${top.label}」（${fmtMinutes(top.studyMs)}），建议穿插其他题型均衡备考。`
  }
  return `时间投入最多的是「${top.label}」（${fmtMinutes(top.studyMs)}，占比 ${sharePct}%），覆盖 ${active.length} 个训练模块。`
}

export function buildReadingTrendInsight(reading: ReadingStatsSummary): string {
  const pts = reading.accuracyTrend
  if (pts.length === 0) return '暂无阅读每日趋势数据。'
  if (pts.length === 1) {
    return `仅 ${pts[0].date.slice(5)} 有阅读作答（正确率 ${pct(pts[0].accuracy)}%，共 ${pts[0].count} 题）。`
  }
  const first = pct(pts[0].accuracy)
  const last = pct(pts[pts.length - 1].accuracy)
  const delta = last - first
  const overallPct = pct(reading.overallAccuracy)
  if (delta >= 3) {
    return `阅读正确率呈上升态势（${first}% → ${last}%，+${delta} 个百分点），区间综合正确率 ${overallPct}%。`
  }
  if (delta <= -3) {
    return `近期阅读正确率回落 ${Math.abs(delta)} 个百分点（区间综合 ${overallPct}%），建议复盘定位错题。`
  }
  return `阅读发挥平稳，综合正确率维持在 ${overallPct}% 左右。`
}

export function buildReadingSectionInsight(reading: ReadingStatsSummary): string {
  const rows = reading.sectionAccuracy.filter((s) => s.total > 0)
  if (rows.length === 0) return '暂无阅读分 Section 作答记录。'
  if (rows.length === 1) {
    return `当前仅作答 ${READING_SEC_TITLES[rows[0].code]}（${pct(rows[0].accuracy)}%，共 ${rows[0].total} 题）。`
  }
  const sorted = [...rows].sort((a, b) => a.accuracy - b.accuracy)
  const low = sorted[0]
  const high = sorted[sorted.length - 1]
  const gap = pct(high.accuracy) - pct(low.accuracy)
  if (gap < 5) {
    return `阅读各题型表现均衡（最高 ${READING_SEC_TITLES[high.code]} ${pct(high.accuracy)}%）。`
  }
  return `${READING_SEC_TITLES[low.code]} 最为薄弱（${pct(low.accuracy)}%），较 ${READING_SEC_TITLES[high.code]} 低 ${gap} 个百分点，建议定向刷题。`
}

export function buildWtScoreInsight(wt: WtStatsSummary): string {
  const gradedTotal = wt.gradedWritingCount + wt.gradedTranslationCount
  if (gradedTotal === 0) {
    return '当前草稿均未评分，在写译工作台使用「AI 批改」或在模考成绩单打分后将生成得分趋势。'
  }
  const parts: string[] = [`已评分 ${gradedTotal} 篇`]
  if (wt.avgWritingScore !== null) parts.push(`写作均分 ${wt.avgWritingScore.toFixed(1)}/106.5`)
  if (wt.avgTranslationScore !== null)
    parts.push(`翻译均分 ${wt.avgTranslationScore.toFixed(1)}/106.5`)
  return `${parts.join('，')}（及格参考线 63.9 分）。`
}

export function buildWtWordsInsight(wt: WtStatsSummary): string {
  if (wt.avgWritingWords === null && wt.avgTranslationWords === null) {
    return '暂无词数记录。'
  }
  const parts: string[] = []
  if (wt.avgWritingWords !== null) {
    const hint = wt.avgWritingWords < 120 ? '（偏少，建议扩充至 150 词以上）' : '（符合考纲篇幅要求）'
    parts.push(`写作均词 ${wt.avgWritingWords} 词${hint}`)
  }
  if (wt.avgTranslationWords !== null) {
    parts.push(`翻译均词 ${wt.avgTranslationWords} 词`)
  }
  return `${parts.join('；')}。`
}

export function buildVocabInsight(vocab: VocabStatsSummary): string {
  const dueTotal = vocab.wordbookDue + vocab.personalDue
  const masteredTotal = vocab.wordbookMastered + vocab.wordbookFamiliar + vocab.personalMastered
  if (vocab.wordbookLearned === 0 && vocab.personalTotal === 0) {
    return '尚未开始背词，前往「词汇中心」开启 CET-4 / CET-6 核心词书或添加生词本。'
  }
  const parts: string[] = [`累计已掌握/熟悉 ${masteredTotal} 词`]
  if (vocab.reviewedInRange > 0) {
    parts.push(`区间复习 ${vocab.reviewedInRange} 词次（耗时 ${fmtMinutes(vocab.totalStudyMs)}）`)
  }
  if (dueTotal > 0) {
    parts.push(`当前有 ${dueTotal} 词待复习`)
  } else {
    parts.push('今日复习任务已全部清零')
  }
  return `${parts.join('，')}。`
}

export function buildMockTrendInsight(mockExam: MockExamStatsSummary): string {
  const graded = mockExam.scoreTrend.filter((s) => s.totalScore !== null)
  if (mockExam.totalSessions === 0) {
    return '尚未完成 710 分全真整卷模考，完成首场模考即可追踪四科综合战绩。'
  }
  if (graded.length === 0) {
    return `已完成 ${mockExam.totalSessions} 场整卷模考，请为写作与翻译完成 AI 批改或自评以合成 710 总分。`
  }
  const passRate = Math.round((mockExam.passCount / graded.length) * 100)
  const latest = graded[graded.length - 1]
  return `已合分 ${graded.length} 场，425 过线率 ${passRate}%（${mockExam.passCount}/${graded.length}），最近一场总分 ${latest.totalScore?.toFixed(1)}。`
}

export function buildMockDimensionInsight(mockExam: MockExamStatsSummary): string {
  const dims = [
    { label: '听力', avg: mockExam.avgListeningScore, max: 248.5 },
    { label: '阅读', avg: mockExam.avgReadingScore, max: 248.5 },
    { label: '写作', avg: mockExam.avgWritingScore, max: 106.5 },
    { label: '翻译', avg: mockExam.avgTranslationScore, max: 106.5 }
  ].filter((d): d is { label: string; avg: number; max: number } => d.avg !== null)

  if (dims.length === 0) return '暂无模考分项成绩数据。'
  const sorted = [...dims].sort((a, b) => a.avg / a.max - b.avg / b.max)
  const weak = sorted[0]
  const strong = sorted[sorted.length - 1]
  return `模考中「${strong.label}」得分率最高（${pct(strong.avg / strong.max)}%），「${weak.label}」得分率最低（${pct(weak.avg / weak.max)}%），是整卷提分突破口。`
}
