/**
 * CET-6 听力题库 answer_label 与 explanation 一致性审计与安全修复脚本（Phase 1 前置 P0）。
 *
 * 用法：
 *   npx tsx scripts/ingest/audit-fix-cet6-answers.ts                 # 默认 --dry-run 仅审计不写库
 *   npx tsx scripts/ingest/audit-fix-cet6-answers.ts --apply         # 事务修复 resources/seed.db 并校验
 *   npx tsx scripts/ingest/audit-fix-cet6-answers.ts --db <path>     # 指定目标库路径
 *
 * 修复策略（100% 幂等）：
 *   0. 整卷解析互换归位：若发现两套 CET-6 试卷的 explanation【定位】与对方原文重叠 >= 0.85
 *      且与本卷重叠 < 0.50（如 2019-12#1 与 2019-12#2），先按 q_no 互换归位。
 *   1. 类别 1（高危判分偏差）：【定位】命中本卷同 section 原文（>= 0.35）且【答案】文本高置信
 *      唯一匹配某个真实选项（bestScore >= 0.65 且领先次优 >= 0.20），但 questions.answer_label
 *      指向了错误字母 → 修正 answer_label 为真实选项字母，并同步校正【答案】X（及可稳妥双射的【排除】字母）。
 *   2. 类别 2（选项字母重排）：questions.answer_label 与真实命中选项一致，仅 explanation 内
 *      【答案】X 字母错位 → 保留 answer_label，校正【答案】X（及可稳妥双射的【排除】字母）。
 *   3. 类别 3（串卷污染或原始选项损坏无法对齐）：未满足高置信选项匹配或定位重叠 < 0.35 →
 *      绝不伪造解析、不乱改 answer_label，将 explanation 安全置 NULL 防止误导考生。
 *   4. 收尾规范（符合 CLAUDE.md）：执行 PRAGMA wal_checkpoint(TRUNCATE); PRAGMA journal_mode=DELETE;
 *      VACUUM; 并清理 -wal/-shm，再做一轮只读全量复查。
 */
import { existsSync, unlinkSync } from 'node:fs'
import { resolve } from 'node:path'
import Database from 'better-sqlite3'

interface PaperRow {
  id: number
  year: number
  month: number
  set_no: number
  level: string
  title: string
}

interface QuestionRow {
  id: number
  paper_id: number
  section: string
  q_no: number
  answer_label: string
  explanation: string | null
}

interface OptionRow {
  question_id: number
  label: string
  content: string
}

interface TranscriptRow {
  paper_id: number
  section: string
  seq: number
  text_en: string
}

interface ParsedExplanation {
  label: string | null
  answerText: string
  locateText: string
}

type FixCategory = 'cat1_wrong_answer_label' | 'cat2_reordered_exp_label' | 'cat3_unaligned_null'

interface PlannedFix {
  category: FixCategory
  subReason: string
  paperKey: string
  paperId: number
  questionId: number
  section: string
  qNo: number
  oldAnswerLabel: string
  newAnswerLabel: string
  oldExpLabel: string | null
  newExpLabel: string | null
  newExplanation: string | null
  bestOptLabel: string | null
  bestOptScore: number
  secondOptScore: number
  locOverlap: number
  expAnswerSnippet: string
  matchedOptSnippet: string
  exclusionRemapped: boolean
  swappedFromPaper: string | null
}

interface SwappedPair {
  paperA: PaperRow
  paperB: PaperRow
  aOwnScore: number
  aToBScore: number
  bOwnScore: number
  bToAScore: number
}

const STOP_WORDS = new Set([
  'the',
  'a',
  'an',
  'of',
  'to',
  'in',
  'on',
  'at',
  'for',
  'by',
  'with',
  'from',
  'and',
  'or',
  'is',
  'are',
  'was',
  'were',
  'be',
  'been',
  'being',
  'it',
  'its',
  'they',
  'their',
  'them',
  'he',
  'his',
  'him',
  'she',
  'her',
  'we',
  'our',
  'us',
  'you',
  'your',
  'that',
  'this',
  'these',
  'those',
  'as',
  'not',
  'but',
  'have',
  'has',
  'had',
  'do',
  'does',
  'did',
  'will',
  'would',
  'can',
  'could',
  'should',
  'may',
  'might',
  'about',
  'into',
  'out',
  'up',
  'down',
  'more',
  'most',
  'some',
  'any'
])

const MIN_LOC_OVERLAP = 0.35
const MIN_OPTION_SCORE = 0.65
const MIN_OPTION_MARGIN = 0.2
const SWAP_OWN_MAX = 0.5
const SWAP_CROSS_MIN = 0.85

function formatPaperKey(p: PaperRow): string {
  return `${p.year}-${String(p.month).padStart(2, '0')}#${p.set_no}`
}

function tokenizeContentWords(text: string): string[] {
  return (text.toLowerCase().match(/[a-z]+/g) ?? []).filter(
    (w) => w.length >= 2 && !STOP_WORDS.has(w)
  )
}

function computeLocateOverlap(locateText: string, transcriptText: string): number {
  const locWords = tokenizeContentWords(locateText)
  if (locWords.length === 0) return 0
  const transSet = new Set(tokenizeContentWords(transcriptText))
  let hits = 0
  for (const w of locWords) {
    if (transSet.has(w)) hits += 1
  }
  return hits / locWords.length
}

function normalizeEnglish(text: string): string {
  return text
    .toLowerCase()
    .replace(/[’'`]/g, "'")
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

function computeOptionSimilarity(answerText: string, optionContent: string): number {
  const na = normalizeEnglish(answerText)
  const no = normalizeEnglish(optionContent)
  if (!na || !no) return 0
  if (na === no) return 1
  if (na.replace(/\s+/g, '') === no.replace(/\s+/g, '')) return 1

  if (na.includes(no) || no.includes(na)) {
    const shorter = Math.min(na.length, no.length)
    const longer = Math.max(na.length, no.length)
    if (shorter >= 4) return 0.9 + 0.1 * (shorter / longer)
  }

  const setA = new Set(na.split(' ').filter(Boolean))
  const setB = new Set(no.split(' ').filter(Boolean))
  let intersection = 0
  for (const w of setA) {
    if (setB.has(w)) intersection += 1
  }
  const f1 = (2 * intersection) / (setA.size + setB.size)
  // 非精确字符串匹配时封顶 0.95，确保精确匹配（1.0）能唯一区分同词异序选项（如 His parents' friends vs His friends' parents）
  return Math.min(0.95, f1)
}

function parseExplanation(exp: string): ParsedExplanation {
  const ansMatch = /【答案】([\s\S]*?)(?=【|$)/.exec(exp)
  const rawAns = (ansMatch?.[1] ?? '').trim()
  const labelMatch = /^([A-D])(?:[.\s:：、)）]|$)/i.exec(rawAns)
  const label = labelMatch ? labelMatch[1].toUpperCase() : null
  const answerText = rawAns
    .replace(/^[A-D](?:[.\s:：、)）]+)?/i, '')
    .replace(/^[（(][^）)]*[）)]\s*/, '')
    .replace(/\s+/g, ' ')
    .trim()

  const locMatch = /【定位】([\s\S]*?)(?=【|$)/.exec(exp)
  const locateText = (locMatch?.[1] ?? '').trim()

  return { label, answerText, locateText }
}

/** 校正【答案】后的选项字母标号（保留后续题型标签与英文内容） */
function rewriteAnswerLabelInExplanation(exp: string, targetLabel: string): string {
  return exp.replace(/(【答案】\s*)[A-D](?=[\s.。:：、)）\n]|$)/i, `$1${targetLabel}`)
}

/**
 * 尝试对【排除】中的 3 个干扰项做高置信双射字母重排：
 * 仅当解析出恰好 3 个 A)/B)/C)/D) 项且与剩余 3 个干扰选项无冲突一一命中
 * （每项相似度 >= 0.60 且领先第二名 >= 0.15）时重写并按 A-D 排序；否则原样返回。
 */
function tryRemapExclusions(
  exp: string,
  correctLabel: string,
  options: OptionRow[]
): { text: string; remapped: boolean } {
  const exIdx = exp.indexOf('【排除】')
  if (exIdx < 0) return { text: exp, remapped: false }

  const prefix = exp.slice(0, exIdx + '【排除】'.length)
  const exBody = exp.slice(exIdx + '【排除】'.length)
  const items = [...exBody.matchAll(/(?:^|\n)\s*([A-D])\)\s*([\s\S]*?)(?=(?:\n\s*[A-D]\))|$)/g)]
  if (items.length !== 3) return { text: exp, remapped: false }

  const distractors = options.filter((o) => o.label !== correctLabel)
  if (distractors.length !== 3) return { text: exp, remapped: false }

  const mapped: Array<{ newLabel: string; oldLabel: string; body: string }> = []
  const usedLabels = new Set<string>()

  for (const match of items) {
    const oldLabel = match[1].toUpperCase()
    const body = match[2].trimEnd()
    const bodyNorm = normalizeEnglish(body)

    const scored = distractors
      .map((opt) => {
        const optNorm = normalizeEnglish(opt.content)
        if (optNorm.length >= 6 && bodyNorm.includes(optNorm)) {
          return { label: opt.label, score: 1 }
        }
        const optWords = new Set(optNorm.split(' ').filter((w) => w.length >= 2))
        const bodyWords = new Set(bodyNorm.split(' ').filter((w) => w.length >= 2))
        if (optWords.size === 0) return { label: opt.label, score: 0 }
        let hit = 0
        for (const w of optWords) {
          if (bodyWords.has(w)) hit += 1
        }
        return { label: opt.label, score: hit / optWords.size }
      })
      .sort((a, b) => b.score - a.score)

    const best = scored[0]
    const second = scored[1]
    if (!best || best.score < 0.6 || best.score - (second?.score ?? 0) < 0.15) {
      return { text: exp, remapped: false }
    }
    if (usedLabels.has(best.label)) {
      return { text: exp, remapped: false }
    }
    usedLabels.add(best.label)
    mapped.push({ newLabel: best.label, oldLabel, body })
  }

  if (usedLabels.size !== 3) return { text: exp, remapped: false }

  const changed = mapped.some((m) => m.newLabel !== m.oldLabel)
  if (!changed) return { text: exp, remapped: false }

  mapped.sort((a, b) => a.newLabel.localeCompare(b.newLabel))
  const rebuiltBody = mapped.map((m) => `${m.newLabel}) ${m.body}`).join('\n')
  return { text: `${prefix}${rebuiltBody}`, remapped: true }
}

function detectSwappedPaperPairs(
  papers: PaperRow[],
  questionsByPaper: Map<number, QuestionRow[]>,
  transcriptByPaper: Map<number, string>
): SwappedPair[] {
  const locByPaper = new Map<number, string>()
  const ownScoreByPaper = new Map<number, number>()

  for (const p of papers) {
    const qs = questionsByPaper.get(p.id) ?? []
    const allLoc = qs
      .filter((q) => Boolean(q.explanation))
      .map((q) => parseExplanation(q.explanation!).locateText)
      .join(' ')
    locByPaper.set(p.id, allLoc)
    ownScoreByPaper.set(p.id, computeLocateOverlap(allLoc, transcriptByPaper.get(p.id) ?? ''))
  }

  const pairs: SwappedPair[] = []
  const pairedIds = new Set<number>()

  for (const pa of papers) {
    if (pairedIds.has(pa.id)) continue
    const aOwn = ownScoreByPaper.get(pa.id) ?? 1
    if (aOwn >= SWAP_OWN_MAX) continue

    const locA = locByPaper.get(pa.id) ?? ''
    if (!locA.trim()) continue

    let bestPartner: { paper: PaperRow; aToB: number; bToA: number; bOwn: number } | null = null
    for (const pb of papers) {
      if (pb.id === pa.id || pairedIds.has(pb.id)) continue
      const bOwn = ownScoreByPaper.get(pb.id) ?? 1
      if (bOwn >= SWAP_OWN_MAX) continue
      const locB = locByPaper.get(pb.id) ?? ''
      if (!locB.trim()) continue

      const aToB = computeLocateOverlap(locA, transcriptByPaper.get(pb.id) ?? '')
      const bToA = computeLocateOverlap(locB, transcriptByPaper.get(pa.id) ?? '')
      if (aToB >= SWAP_CROSS_MIN && bToA >= SWAP_CROSS_MIN) {
        if (!bestPartner || aToB + bToA > bestPartner.aToB + bestPartner.bToA) {
          bestPartner = { paper: pb, aToB, bToA, bOwn }
        }
      }
    }

    if (bestPartner) {
      pairedIds.add(pa.id)
      pairedIds.add(bestPartner.paper.id)
      pairs.push({
        paperA: pa,
        paperB: bestPartner.paper,
        aOwnScore: aOwn,
        aToBScore: bestPartner.aToB,
        bOwnScore: bestPartner.bOwn,
        bToAScore: bestPartner.bToA
      })
    }
  }

  return pairs
}

function loadCet6Data(db: Database.Database): {
  papers: PaperRow[]
  questions: QuestionRow[]
  questionsByPaper: Map<number, QuestionRow[]>
  optionsByQuestion: Map<number, OptionRow[]>
  transcriptByPaper: Map<number, string>
  transcriptByPaperSection: Map<string, string>
} {
  const papers = db
    .prepare(
      `SELECT id, year, month, set_no, level, title
         FROM papers
        WHERE level = 'CET6'
        ORDER BY year, month, set_no`
    )
    .all() as PaperRow[]

  const questions = db
    .prepare(
      `SELECT q.id, q.paper_id, q.section, q.q_no, q.answer_label, q.explanation
         FROM questions q
         JOIN papers p ON p.id = q.paper_id
        WHERE p.level = 'CET6'
        ORDER BY p.year, p.month, p.set_no, q.q_no`
    )
    .all() as QuestionRow[]

  const options = db
    .prepare(
      `SELECT o.question_id, o.label, o.content
         FROM options o
         JOIN questions q ON q.id = o.question_id
         JOIN papers p ON p.id = q.paper_id
        WHERE p.level = 'CET6'
        ORDER BY o.question_id, o.label`
    )
    .all() as OptionRow[]

  const transcripts = db
    .prepare(
      `SELECT t.paper_id, t.section, t.seq, t.text_en
         FROM transcripts t
         JOIN papers p ON p.id = t.paper_id
        WHERE p.level = 'CET6'
        ORDER BY t.paper_id, t.seq`
    )
    .all() as TranscriptRow[]

  const questionsByPaper = new Map<number, QuestionRow[]>()
  for (const q of questions) {
    const list = questionsByPaper.get(q.paper_id)
    if (list) list.push(q)
    else questionsByPaper.set(q.paper_id, [q])
  }

  const optionsByQuestion = new Map<number, OptionRow[]>()
  for (const o of options) {
    const list = optionsByQuestion.get(o.question_id)
    if (list) list.push(o)
    else optionsByQuestion.set(o.question_id, [o])
  }

  const transcriptByPaper = new Map<number, string>()
  const transcriptByPaperSection = new Map<string, string>()
  for (const t of transcripts) {
    transcriptByPaper.set(t.paper_id, `${transcriptByPaper.get(t.paper_id) ?? ''} ${t.text_en}`)
    const secKey = `${t.paper_id}:${t.section}`
    transcriptByPaperSection.set(secKey, `${transcriptByPaperSection.get(secKey) ?? ''} ${t.text_en}`)
  }

  return {
    papers,
    questions,
    questionsByPaper,
    optionsByQuestion,
    transcriptByPaper,
    transcriptByPaperSection
  }
}

function buildAuditPlan(db: Database.Database): {
  swappedPairs: SwappedPair[]
  fixes: PlannedFix[]
  totalQuestions: number
  nullExplanationCount: number
  rawLabelMismatchCount: number
} {
  const {
    papers,
    questions,
    questionsByPaper,
    optionsByQuestion,
    transcriptByPaper,
    transcriptByPaperSection
  } = loadCet6Data(db)

  const paperById = new Map(papers.map((p) => [p.id, p]))
  const swappedPairs = detectSwappedPaperPairs(papers, questionsByPaper, transcriptByPaper)

  // 记录需要互换 explanation 的映射（questionId -> { explanation, sourcePaperKey }）
  const swappedExpByQId = new Map<number, { explanation: string | null; fromPaperKey: string }>()
  for (const pair of swappedPairs) {
    const qsA = questionsByPaper.get(pair.paperA.id) ?? []
    const qsB = questionsByPaper.get(pair.paperB.id) ?? []
    const byQNoA = new Map(qsA.map((q) => [q.q_no, q]))
    const byQNoB = new Map(qsB.map((q) => [q.q_no, q]))
    const keyA = formatPaperKey(pair.paperA)
    const keyB = formatPaperKey(pair.paperB)

    for (const qA of qsA) {
      const qB = byQNoB.get(qA.q_no)
      if (qB) {
        swappedExpByQId.set(qA.id, { explanation: qB.explanation, fromPaperKey: keyB })
        swappedExpByQId.set(qB.id, { explanation: qA.explanation, fromPaperKey: keyA })
      }
    }
    for (const qB of qsB) {
      if (!byQNoA.has(qB.q_no)) {
        swappedExpByQId.set(qB.id, { explanation: null, fromPaperKey: keyA })
      }
    }
  }

  let nullExplanationCount = 0
  let rawLabelMismatchCount = 0
  const fixes: PlannedFix[] = []

  for (const q of questions) {
    const paper = paperById.get(q.paper_id)!
    const paperKey = formatPaperKey(paper)

    if (q.explanation) {
      const rawParsed = parseExplanation(q.explanation)
      if (rawParsed.label && rawParsed.label !== q.answer_label) {
        rawLabelMismatchCount += 1
      }
    }

    const swapEntry = swappedExpByQId.get(q.id)
    const effectiveExp = swapEntry ? swapEntry.explanation : q.explanation
    const swappedFromPaper = swapEntry ? swapEntry.fromPaperKey : null

    if (!effectiveExp || !effectiveExp.trim()) {
      nullExplanationCount += 1
      continue
    }

    const parsed = parseExplanation(effectiveExp)
    const opts = optionsByQuestion.get(q.id) ?? []
    const scored = opts
      .map((o) => ({
        label: o.label,
        content: o.content,
        score: computeOptionSimilarity(parsed.answerText, o.content)
      }))
      .sort((a, b) => b.score - a.score)

    const best = scored[0]
    const second = scored[1]
    const secTranscript = transcriptByPaperSection.get(`${q.paper_id}:${q.section}`) ?? ''
    const locOverlap = computeLocateOverlap(parsed.locateText, secTranscript)

    const bestScore = best?.score ?? 0
    const secondScore = second?.score ?? 0
    const isExactUnique = bestScore === 1 && secondScore < 1
    const isHighConfidence =
      Boolean(best) &&
      locOverlap >= MIN_LOC_OVERLAP &&
      (isExactUnique ||
        (bestScore >= MIN_OPTION_SCORE && bestScore - secondScore >= MIN_OPTION_MARGIN))

    if (!isHighConfidence) {
      const subReason =
        locOverlap < MIN_LOC_OVERLAP
          ? '跨卷串题定位失配'
          : '原始选项损坏/缺失导致解析无法对齐任何选项'
      fixes.push({
        category: 'cat3_unaligned_null',
        subReason,
        paperKey,
        paperId: q.paper_id,
        questionId: q.id,
        section: q.section,
        qNo: q.q_no,
        oldAnswerLabel: q.answer_label,
        newAnswerLabel: q.answer_label,
        oldExpLabel: parsed.label,
        newExpLabel: null,
        newExplanation: null,
        bestOptLabel: best?.label ?? null,
        bestOptScore: bestScore,
        secondOptScore: secondScore,
        locOverlap,
        expAnswerSnippet: parsed.answerText.slice(0, 70),
        matchedOptSnippet: (best?.content ?? '').slice(0, 70),
        exclusionRemapped: false,
        swappedFromPaper
      })
      continue
    }

    const trueLabel = best.label
    const answerNeedsFix = q.answer_label !== trueLabel
    const expLabelNeedsFix = parsed.label !== trueLabel
    const expTextNeedsSwap = swappedFromPaper !== null

    if (!answerNeedsFix && !expLabelNeedsFix && !expTextNeedsSwap) {
      continue
    }

    let nextExp = effectiveExp
    let exclusionRemapped = false
    if (expLabelNeedsFix) {
      nextExp = rewriteAnswerLabelInExplanation(nextExp, trueLabel)
      const remapped = tryRemapExclusions(nextExp, trueLabel, opts)
      nextExp = remapped.text
      exclusionRemapped = remapped.remapped
    }

    const category: FixCategory = answerNeedsFix
      ? 'cat1_wrong_answer_label'
      : 'cat2_reordered_exp_label'

    let subReason: string
    if (swappedFromPaper && answerNeedsFix) {
      subReason = `整卷互换归位（源自 ${swappedFromPaper}）+ 修正错误 answer_label`
    } else if (swappedFromPaper) {
      subReason = `整卷互换归位（源自 ${swappedFromPaper}）`
    } else if (answerNeedsFix && expLabelNeedsFix) {
      subReason = '选项重排导致 answer_label 与【答案】字母同步偏移'
    } else if (answerNeedsFix) {
      subReason = 'answer_label 错指（【答案】字母与选项一致）'
    } else {
      subReason = 'answer_label 正确，仅【答案】字母与选项序错位'
    }

    fixes.push({
      category,
      subReason,
      paperKey,
      paperId: q.paper_id,
      questionId: q.id,
      section: q.section,
      qNo: q.q_no,
      oldAnswerLabel: q.answer_label,
      newAnswerLabel: trueLabel,
      oldExpLabel: parsed.label,
      newExpLabel: trueLabel,
      newExplanation: nextExp,
      bestOptLabel: trueLabel,
      bestOptScore: bestScore,
      secondOptScore: secondScore,
      locOverlap,
      expAnswerSnippet: parsed.answerText.slice(0, 70),
      matchedOptSnippet: best.content.slice(0, 70),
      exclusionRemapped,
      swappedFromPaper
    })
  }

  return {
    swappedPairs,
    fixes,
    totalQuestions: questions.length,
    nullExplanationCount,
    rawLabelMismatchCount
  }
}

function printReport(
  dbPath: string,
  mode: 'dry-run' | 'apply' | 'post-verify',
  plan: ReturnType<typeof buildAuditPlan>
): void {
  const cat1 = plan.fixes.filter((f) => f.category === 'cat1_wrong_answer_label')
  const cat2 = plan.fixes.filter((f) => f.category === 'cat2_reordered_exp_label')
  const cat3 = plan.fixes.filter((f) => f.category === 'cat3_unaligned_null')
  const swappedCount = plan.fixes.filter((f) => f.swappedFromPaper !== null).length
  const exclusionRemappedCount = plan.fixes.filter((f) => f.exclusionRemapped).length

  console.log(`\n================ CET-6 数据核正报告 [${mode.toUpperCase()}] ================`)
  console.log(`目标库: ${dbPath}`)
  console.log(`CET-6 总题数: ${plan.totalQuestions} | 当前 explanation 为 NULL: ${plan.nullExplanationCount}`)
  console.log(`库内 answer_label != 【答案】X 题数: ${plan.rawLabelMismatchCount}`)
  console.log(`检出整卷解析互换对: ${plan.swappedPairs.length}`)
  for (const pair of plan.swappedPairs) {
    console.log(
      `  - ${formatPaperKey(pair.paperA)} <-> ${formatPaperKey(pair.paperB)} ` +
        `(own: ${pair.aOwnScore.toFixed(3)}/${pair.bOwnScore.toFixed(3)}, ` +
        `cross: ${pair.aToBScore.toFixed(3)}/${pair.bToAScore.toFixed(3)})`
    )
  }

  console.log(`\n待修复总计: ${plan.fixes.length} 题（含整卷互换归位涉及 ${swappedCount} 题）`)
  console.log(`  - 类别 1（高危判分偏差，修正 answer_label）: ${cat1.length} 题`)
  const cat1ByReason = new Map<string, number>()
  for (const f of cat1) {
    cat1ByReason.set(f.subReason, (cat1ByReason.get(f.subReason) ?? 0) + 1)
  }
  for (const [reason, count] of cat1ByReason.entries()) {
    console.log(`      · ${reason}: ${count} 题`)
  }

  console.log(`  - 类别 2（选项字母重排/互换归位，仅改 explanation）: ${cat2.length} 题`)
  const cat2ByReason = new Map<string, number>()
  for (const f of cat2) {
    cat2ByReason.set(f.subReason, (cat2ByReason.get(f.subReason) ?? 0) + 1)
  }
  for (const [reason, count] of cat2ByReason.entries()) {
    console.log(`      · ${reason}: ${count} 题`)
  }
  console.log(`      · 其中【排除】项通过严格双射同步重排字母: ${exclusionRemappedCount} 题`)

  console.log(`  - 类别 3（不可对齐/原始选项损坏，explanation 置 NULL 降级）: ${cat3.length} 题`)

  if (cat1.length > 0) {
    console.log('\n[抽样] 类别 1（前 8 题）:')
    for (const f of cat1.slice(0, 8)) {
      console.log(
        `  ${f.paperKey} Q${f.qNo}: ans ${f.oldAnswerLabel}->${f.newAnswerLabel} | ` +
          `exp ${f.oldExpLabel}->${f.newExpLabel} | score=${f.bestOptScore.toFixed(3)} ` +
          `(2nd=${f.secondOptScore.toFixed(3)}) loc=${f.locOverlap.toFixed(2)} | ` +
          `"${f.matchedOptSnippet}"`
      )
    }
  }

  if (cat2.length > 0) {
    console.log('\n[抽样] 类别 2（前 6 题）:')
    for (const f of cat2.slice(0, 6)) {
      console.log(
        `  ${f.paperKey} Q${f.qNo}: ans=${f.oldAnswerLabel} (不变) | ` +
          `exp ${f.oldExpLabel}->${f.newExpLabel} (exRemap=${f.exclusionRemapped}) | ` +
          `score=${f.bestOptScore.toFixed(3)} loc=${f.locOverlap.toFixed(2)} | ` +
          `"${f.matchedOptSnippet}"`
      )
    }
  }

  if (cat3.length > 0) {
    console.log('\n[全量] 类别 3（explanation 置 NULL 明细）:')
    for (const f of cat3) {
      console.log(
        `  ${f.paperKey} Q${f.qNo}: ans=${f.oldAnswerLabel} (保留) expL=${f.oldExpLabel} | ` +
          `bestOpt=${f.bestOptLabel}(${f.bestOptScore.toFixed(2)}) loc=${f.locOverlap.toFixed(2)} | ` +
          `${f.subReason} | exp="${f.expAnswerSnippet}"`
      )
    }
  }

  // 按试卷汇总
  if (plan.fixes.length > 0) {
    const byPaper = new Map<string, { c1: number; c2: number; c3: number }>()
    for (const f of plan.fixes) {
      const bucket = byPaper.get(f.paperKey) ?? { c1: 0, c2: 0, c3: 0 }
      if (f.category === 'cat1_wrong_answer_label') bucket.c1 += 1
      else if (f.category === 'cat2_reordered_exp_label') bucket.c2 += 1
      else bucket.c3 += 1
      byPaper.set(f.paperKey, bucket)
    }
    console.log(`\n涉及试卷数: ${byPaper.size}`)
    for (const [pk, b] of [...byPaper.entries()].sort()) {
      console.log(`  ${pk}: 类别1=${b.c1}, 类别2=${b.c2}, 类别3=${b.c3}`)
    }
  }
}

function finalizeSeedDatabase(dbPath: string): void {
  const db = new Database(dbPath)
  try {
    db.pragma('wal_checkpoint(TRUNCATE)')
    db.pragma('journal_mode = DELETE')
    db.exec('VACUUM;')
  } finally {
    db.close()
  }

  for (const suffix of ['-wal', '-shm']) {
    const file = `${dbPath}${suffix}`
    if (existsSync(file)) {
      unlinkSync(file)
    }
  }
}

function main(): void {
  const args = process.argv.slice(2)
  const apply = args.includes('--apply')
  const dbArgIdx = args.indexOf('--db')
  const dbPath = resolve(
    dbArgIdx >= 0 && args[dbArgIdx + 1] ? args[dbArgIdx + 1] : 'resources/seed.db'
  )

  if (!existsSync(dbPath)) {
    console.error(`[audit-fix] 目标数据库不存在: ${dbPath}`)
    process.exit(1)
  }

  const readDb = new Database(dbPath, { readonly: true, fileMustExist: true })
  let plan: ReturnType<typeof buildAuditPlan>
  try {
    plan = buildAuditPlan(readDb)
  } finally {
    readDb.close()
  }

  printReport(dbPath, apply ? 'apply' : 'dry-run', plan)

  if (!apply) {
    console.log('\n[dry-run] 未写入数据库。确认无误后请加 --apply 执行修复。')
    return
  }

  if (plan.fixes.length > 0) {
    const writeDb = new Database(dbPath, { fileMustExist: true })
    try {
      const updateStmt = writeDb.prepare(
        `UPDATE questions
            SET answer_label = @answer_label,
                explanation = @explanation
          WHERE id = @id`
      )
      const applyTx = writeDb.transaction((items: PlannedFix[]) => {
        let updated = 0
        for (const item of items) {
          const info = updateStmt.run({
            id: item.questionId,
            answer_label: item.newAnswerLabel,
            explanation: item.newExplanation
          })
          updated += info.changes
        }
        return updated
      })
      const updatedRows = applyTx(plan.fixes)
      console.log(`\n[apply] 事务写入完成：共更新 ${updatedRows} 道题目。`)
    } finally {
      writeDb.close()
    }
  } else {
    console.log('\n[apply] 无需更新题目，直接执行库文件规范化整理。')
  }

  // 严格执行 CLAUDE.md 种子库打包规范
  finalizeSeedDatabase(dbPath)
  console.log('[apply] 已完成 PRAGMA wal_checkpoint(TRUNCATE) + journal_mode=DELETE + VACUUM 并清理 -wal/-shm。')

  // 修复后只读全量复查
  const verifyDb = new Database(dbPath, { readonly: true, fileMustExist: true })
  try {
    const postPlan = buildAuditPlan(verifyDb)
    printReport(dbPath, 'post-verify', postPlan)
    if (postPlan.fixes.length !== 0 || postPlan.rawLabelMismatchCount !== 0) {
      console.error('[verify] 复查发现残留不一致项，请立即人工检查！')
      process.exit(1)
    }
    console.log('\n[verify] 全量复查通过：0 处 answer_label/explanation 冲突，0 处跨卷串题。')
  } finally {
    verifyDb.close()
  }
}

main()
