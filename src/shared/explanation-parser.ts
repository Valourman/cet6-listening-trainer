/**
 * 官方结构化听力解析纯函数解析器（主进程 / 渲染进程共享）。
 *
 * 解析 `questions.explanation` 中的：
 * 【答案】/【定位】/【信号】/【替换】/【排除】及 5 类细分题型。
 *
 * 内置两项红队一致性守卫：
 * 1. 【排除】严禁按 A/B/C/D 字母硬匹配，必须按英文内容相似度绑定到真实 options；
 * 2. 计算 isAligned（【定位】与原文词重叠 >= 0.35 且 【答案】与四选项最高重叠 >= 0.45），
 *    不通过时标记 isAligned: false，供上游静默降级（不反链定位句、不自动预填错因标签）。
 */
import type { OptionItem, WrongBookPresetTag } from './types/domain'
import {
  QUESTION_SUB_TYPES,
  type ParsedDistractor,
  type ParsedExplanation,
  type ParsedParaphrase,
  type QuestionSubType
} from './types/section-drill'

const ENGLISH_STOP_WORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'nor', 'so', 'yet', 'for', 'of', 'in', 'on', 'at', 'to',
  'by', 'with', 'from', 'into', 'onto', 'upon', 'out', 'off', 'over', 'under', 'about', 'as',
  'than', 'that', 'this', 'these', 'those', 'it', 'its', 'is', 'are', 'was', 'were', 'be', 'been',
  'being', 'have', 'has', 'had', 'do', 'does', 'did', 'will', 'would', 'shall', 'should', 'can',
  'could', 'may', 'might', 'must', 'not', 'no', 'yes', 'he', 'him', 'his', 'she', 'her', 'hers',
  'they', 'them', 'their', 'we', 'us', 'our', 'you', 'your', 'i', 'me', 'my', 'who', 'whom',
  'whose', 'which', 'what', 'where', 'when', 'why', 'how', 'there', 'here', 'if', 'then', 'very',
  'just', 'also', 'too', 'only', 'more', 'most', 'some', 'any', 'all', 'both', 'each', 'every',
  'one', 'two', 's', 't', 're', 've', 'll', 'd', 'm', 'w'
])

/** 提取英文词元（小写，保留连字符拆分与数字，过滤纯单字母功能词） */
export function tokenizeEnglishWords(text: string, removeStopWords = false): string[] {
  if (!text) return []
  const cleaned = text
    .replace(/[’‘`]/g, "'")
    .replace(/\b(?:M|W)\s*:/gi, ' ')
    .toLowerCase()
  const matches = cleaned.match(/[a-z0-9]+(?:'[a-z]+)?/g) ?? []
  const out: string[] = []
  for (const raw of matches) {
    const token = raw.replace(/'(?:s|t|re|ve|ll|d|m)$/i, '')
    if (!token) continue
    if (token.length === 1 && !/^\d$/.test(token)) continue
    if (removeStopWords && ENGLISH_STOP_WORDS.has(token)) continue
    out.push(token)
  }
  return out
}

/** 轻量英文词干归一（复数/过去式/进行时），提升词重叠召回 */
function lightStem(word: string): string {
  if (word.length <= 3) return word
  if (word.endsWith('ies') && word.length > 4) return `${word.slice(0, -3)}y`
  if (word.endsWith('ied') && word.length > 4) return `${word.slice(0, -3)}y`
  if (word.endsWith('ing') && word.length > 5) return word.slice(0, -3)
  if (word.endsWith('ed') && word.length > 4) return word.slice(0, -2)
  if (word.endsWith('es') && word.length > 4) return word.slice(0, -2)
  if (word.endsWith('s') && !word.endsWith('ss') && word.length > 3) return word.slice(0, -1)
  return word
}

export function toStemSet(text: string, removeStopWords = false): Set<string> {
  const tokens = tokenizeEnglishWords(text, removeStopWords)
  const set = new Set<string>()
  for (const tok of tokens) {
    set.add(lightStem(tok))
  }
  return set
}

/**
 * 计算源文本在目标文本中的词覆盖率：|A ∩ B| / |A|。
 * 优先按去停用词实词计算；若实词为空，回退全词元计算。
 */
export function computeWordOverlap(sourceText: string, targetText: string): number {
  const srcContent = toStemSet(sourceText, true)
  const tgtContent = toStemSet(targetText, true)
  if (srcContent.size > 0 && tgtContent.size > 0) {
    let hit = 0
    for (const w of srcContent) {
      if (tgtContent.has(w)) hit += 1
    }
    return hit / srcContent.size
  }
  const srcAll = toStemSet(sourceText, false)
  const tgtAll = toStemSet(targetText, false)
  if (srcAll.size === 0 || tgtAll.size === 0) return 0
  let hit = 0
  for (const w of srcAll) {
    if (tgtAll.has(w)) hit += 1
  }
  return hit / srcAll.size
}

/** 计算两个英文短语的双向对称词重叠（Dice 系数） */
export function computeSymmetricWordOverlap(a: string, b: string): number {
  const setA = toStemSet(a, true)
  const setB = toStemSet(b, true)
  const useA = setA.size > 0 ? setA : toStemSet(a, false)
  const useB = setB.size > 0 ? setB : toStemSet(b, false)
  if (useA.size === 0 || useB.size === 0) return 0
  let hit = 0
  for (const w of useA) {
    if (useB.has(w)) hit += 1
  }
  return (2 * hit) / (useA.size + useB.size)
}

/** 极速提取 5 类细分题型（供统计聚合直接调用） */
export function extractQuestionSubType(raw: string | null | undefined): QuestionSubType | null {
  if (!raw) return null
  const m = raw.match(/【答案】[^\n（(]*[（(]\s*([^）)\n]+?)\s*[）)]/)
  if (!m) return null
  const candidate = m[1]!.trim()
  for (const st of QUESTION_SUB_TYPES) {
    if (candidate === st || candidate.includes(st)) return st
  }
  return null
}

/** 按【答案】/【定位】/【信号】/【替换】/【排除】拆分各段文本 */
function splitExplanationBlocks(raw: string): Record<string, string> {
  const normalized = raw.replace(/\r\n/g, '\n').trim()
  const blocks: Record<string, string> = {}
  const headerRe = /【(答案|定位|信号|替换|排除)】/g
  const matches: Array<{ key: string; index: number; end: number }> = []
  let m: RegExpExecArray | null
  while ((m = headerRe.exec(normalized)) !== null) {
    matches.push({ key: m[1]!, index: m.index, end: m.index + m[0].length })
  }
  for (let i = 0; i < matches.length; i++) {
    const cur = matches[i]!
    const nextStart = i + 1 < matches.length ? matches[i + 1]!.index : normalized.length
    const body = normalized.slice(cur.end, nextStart).trim()
    blocks[cur.key] = blocks[cur.key] ? `${blocks[cur.key]}\n${body}` : body
  }
  return blocks
}

/** 判断一行文本是否以中文为主 */
function isPredominantlyChinese(line: string): boolean {
  const zhCount = (line.match(/[\u4e00-\u9fff]/g) ?? []).length
  const enCount = (line.match(/[A-Za-z]/g) ?? []).length
  if (zhCount === 0) return false
  if (enCount === 0) return true
  // 包含如“男：欢迎来到《Business Matters》”这类译文行
  if (/^(?:男|女)\s*[:：]/.test(line.trim())) return true
  return zhCount >= 4 && zhCount * 2 >= enCount
}

/** 拆分【定位】块为英文原文句与中文译文 */
function parseLocateBlock(block: string | undefined): {
  locateEn: string | null
  locateZh: string | null
} {
  if (!block) return { locateEn: null, locateZh: null }
  const lines = block
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0)
  if (lines.length === 0) return { locateEn: null, locateZh: null }

  const enLines: string[] = []
  const zhLines: string[] = []
  let switchedToZh = false

  for (const line of lines) {
    if (!switchedToZh && isPredominantlyChinese(line)) {
      switchedToZh = true
    }
    if (switchedToZh) {
      zhLines.push(line)
    } else {
      enLines.push(line)
    }
  }

  const locateEn = enLines.length > 0 ? enLines.join(' ').replace(/\s+/g, ' ').trim() : null
  const locateZh = zhLines.length > 0 ? zhLines.join('').trim() : null
  return { locateEn, locateZh }
}

/** 解析【答案】块，提取子题型与英文答案正文 */
function parseAnswerBlock(block: string | undefined): {
  subType: QuestionSubType | null
  answerText: string | null
} {
  if (!block) return { subType: null, answerText: null }
  const firstLine = block.replace(/\n+/g, ' ').trim()
  let subType: QuestionSubType | null = null
  const subTypeMatch = firstLine.match(/[（(]\s*([^）)]+?)\s*[）)]/)
  if (subTypeMatch) {
    const rawSub = subTypeMatch[1]!.trim()
    for (const st of QUESTION_SUB_TYPES) {
      if (rawSub === st || rawSub.includes(st)) {
        subType = st
        break
      }
    }
  }

  // 去掉开头的字母标号和（题型）括号
  const stripped = firstLine
    .replace(/^[A-D]\s*(?:[.)）:：]\s*)?/i, '')
    .replace(/^[（(][^）)]+[）)]\s*/, '')
    .trim()

  return {
    subType,
    answerText: stripped.length > 0 ? stripped : null
  }
}

/** 解析【替换】块中的 `原文 ↔ 选项` 同义替换对 */
function parseParaphraseBlock(block: string | undefined): ParsedParaphrase[] {
  if (!block) return []
  const lines = block
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0)

  const items: ParsedParaphrase[] = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i]!
    const arrowIdx = line.search(/[↔⇄→]|<->|->/)
    if (arrowIdx >= 0) {
      const arrowMatch = line.match(/[↔⇄→]|<->|->/)!
      const left = line.slice(0, arrowIdx).trim()
      let right = line.slice(arrowIdx + arrowMatch[0].length).trim()
      // 若箭头在行尾，右侧内容在下一行
      if (!right && i + 1 < lines.length) {
        i += 1
        right = lines[i]!.trim()
      }
      // 查看下一行是否是中文注释（不含箭头）
      let note: string | undefined
      if (i + 1 < lines.length && lines[i + 1]!.search(/[↔⇄→]|<->|->/) < 0) {
        i += 1
        note = lines[i]!.trim()
      }
      if (left || right) {
        items.push({ original: left, option: right, note })
      }
    } else if (items.length > 0) {
      const prev = items[items.length - 1]!
      prev.note = prev.note ? `${prev.note}；${line}` : line
    }
    i += 1
  }
  return items
}

interface RawDistractorEntry {
  originalLabel: string
  type: string
  reason: string
  borrowedQuote: string | null
  fullText: string
}

const KNOWN_DISTRACTOR_TYPES = [
  '原词陷阱',
  '未提及',
  '与原文相反',
  '张冠李戴',
  '偷换概念',
  '过度推断',
  '答非所问',
  '以偏概全',
  '无中生有',
  '因果倒置',
  '主体错位'
]

/** 解析【排除】块，保留原文描述用于后续按选项内容相似度重绑定 */
function parseRawDistractors(block: string | undefined): RawDistractorEntry[] {
  if (!block) return []
  const lines = block
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0)

  const chunks: Array<{ label: string; lines: string[] }> = []
  for (const line of lines) {
    const m = line.match(/^([A-D])\s*[)）.、:：]\s*(.*)$/)
    if (m) {
      chunks.push({ label: m[1]!.toUpperCase(), lines: [m[2]!.trim()] })
    } else if (chunks.length > 0) {
      chunks[chunks.length - 1]!.lines.push(line)
    }
  }

  return chunks.map((chunk) => {
    const first = chunk.lines[0] ?? ''
    let type = '干扰项'
    let restFirst = first

    // 优先匹配已知干扰项类型
    const matchedKnown = KNOWN_DISTRACTOR_TYPES.find((t) => first.startsWith(t))
    if (matchedKnown) {
      type = matchedKnown
      restFirst = first.slice(matchedKnown.length).replace(/^[:：\s—-]+/, '').trim()
    } else {
      const tokenMatch = first.match(/^([\u4e00-\u9fff]{2,8})(?:\s+|$|[：:])(.*)$/)
      if (tokenMatch) {
        type = tokenMatch[1]!
        restFirst = tokenMatch[2]!.trim()
      }
    }

    const reasonParts: string[] = []
    if (restFirst) reasonParts.push(restFirst)
    let borrowedQuote: string | null = null

    for (let i = 1; i < chunk.lines.length; i++) {
      const l = chunk.lines[i]!
      const quoteMatch = l.match(/^借用原文\s*[:：]\s*(.+)$/)
      if (quoteMatch) {
        borrowedQuote = quoteMatch[1]!.trim()
      } else {
        reasonParts.push(l)
      }
    }

    const reason = reasonParts.join(' ').replace(/\s+/g, ' ').trim()
    return {
      originalLabel: chunk.label,
      type,
      reason,
      borrowedQuote,
      fullText: `${restFirst} ${reasonParts.join(' ')}`.trim()
    }
  })
}

/**
 * 守卫①：按英文内容相似度将【排除】条目绑定到真实 options.label，
 * 严禁按 A/B/C/D 字母硬匹配（免疫 41 题选项顺序重排）。
 */
function bindDistractorsToOptions(
  rawEntries: RawDistractorEntry[],
  options: OptionItem[],
  answerText: string | null,
  knownAnswerLabel?: string | null
): ParsedDistractor[] {
  if (rawEntries.length === 0) return []
  if (options.length === 0) {
    return rawEntries.map((e) => ({
      label: e.originalLabel,
      originalLabel: e.originalLabel,
      type: e.type,
      reason: e.reason,
      borrowedQuote: e.borrowedQuote
    }))
  }

  // 识别正确选项，避免把干扰项误绑到正确答案上
  let answerOptionLabel: string | null = knownAnswerLabel
    ? knownAnswerLabel.trim().toUpperCase()
    : null
  if (!answerOptionLabel && answerText) {
    let bestScore = 0
    for (const opt of options) {
      const score = computeSymmetricWordOverlap(answerText, opt.content)
      if (score > bestScore) {
        bestScore = score
        answerOptionLabel = opt.label.trim().toUpperCase()
      }
    }
    if (bestScore < 0.3) answerOptionLabel = null
  }

  const candidateOptions = options.filter(
    (opt) => opt.label.trim().toUpperCase() !== answerOptionLabel
  )
  const pool = candidateOptions.length >= rawEntries.length ? candidateOptions : options

  // 计算每条 distractor 与每个候选选项的内容匹配分（扣除 borrowedQuote 避免原文片段反干扰）
  const scoreMatrix: Array<{ entryIdx: number; label: string; score: number }> = []
  for (let i = 0; i < rawEntries.length; i++) {
    const entry = rawEntries[i]!
    // 用 reason（不含借用原文段）与选项英文内容比对：选项被引用时往往在句首或引号中出现
    const entryTextForMatch = entry.reason || entry.fullText
    const entryTokens = toStemSet(entryTextForMatch, true)
    const entryAllTokens = toStemSet(entryTextForMatch, false)

    for (const opt of pool) {
      const optLabel = opt.label.trim().toUpperCase()
      const optContentTokens = toStemSet(opt.content, true)
      const optAllTokens = toStemSet(opt.content, false)

      let score = 0
      if (optContentTokens.size > 0 && entryTokens.size > 0) {
        let hit = 0
        for (const tok of optContentTokens) {
          if (entryTokens.has(tok)) hit += 1
        }
        // 选项实词在排除分析中被提到的比例
        score = hit / optContentTokens.size
      } else if (optAllTokens.size > 0 && entryAllTokens.size > 0) {
        let hit = 0
        for (const tok of optAllTokens) {
          if (entryAllTokens.has(tok)) hit += 1
        }
        score = (hit / optAllTokens.size) * 0.5
      }

      // 选项整句作为子串出现在解析中时给高额加权
      const cleanOpt = opt.content.replace(/[.?!]+$/, '').trim().toLowerCase()
      if (cleanOpt.length >= 6 && entryTextForMatch.toLowerCase().includes(cleanOpt)) {
        score += 1.0
      }

      scoreMatrix.push({ entryIdx: i, label: optLabel, score })
    }
  }

  // 按分数降序贪心做 1 对 1 匹配；仅接受 score > 0 的真实文本命中
  scoreMatrix.sort((a, b) => b.score - a.score)
  const assignedLabelByEntry = new Map<number, string>()
  const usedLabels = new Set<string>()

  for (const pair of scoreMatrix) {
    if (pair.score <= 0) break
    if (assignedLabelByEntry.has(pair.entryIdx) || usedLabels.has(pair.label)) continue
    assignedLabelByEntry.set(pair.entryIdx, pair.label)
    usedLabels.add(pair.label)
  }

  // 对个别完全未引用任何英文词的【排除】项，在剩余未分配的干扰选项中按原字母优先兜底
  const remainingPoolLabels = pool
    .map((o) => o.label.trim().toUpperCase())
    .filter((l) => !usedLabels.has(l))

  for (let i = 0; i < rawEntries.length; i++) {
    if (assignedLabelByEntry.has(i)) continue
    const orig = rawEntries[i]!.originalLabel
    const origIdx = remainingPoolLabels.indexOf(orig)
    if (origIdx >= 0) {
      assignedLabelByEntry.set(i, orig)
      remainingPoolLabels.splice(origIdx, 1)
    } else if (remainingPoolLabels.length > 0) {
      assignedLabelByEntry.set(i, remainingPoolLabels.shift()!)
    } else {
      assignedLabelByEntry.set(i, orig)
    }
  }

  return rawEntries
    .map((e, idx) => ({
      label: assignedLabelByEntry.get(idx) ?? e.originalLabel,
      originalLabel: e.originalLabel,
      type: e.type,
      reason: e.reason,
      borrowedQuote: e.borrowedQuote
    }))
    .sort((a, b) => a.label.localeCompare(b.label))
}

/**
 * 计算【定位】英文句在同卷同 Section 原文中的最高词重叠率（支持跨 1–3 句滑窗）。
 */
export function computeBestTranscriptOverlap(
  locateEn: string | null,
  transcriptTexts: string[]
): { bestScore: number; bestIndex: number } {
  if (!locateEn || transcriptTexts.length === 0) {
    return { bestScore: 0, bestIndex: -1 }
  }
  const locateStemSet = toStemSet(locateEn, true)
  if (locateStemSet.size === 0) {
    return { bestScore: 0, bestIndex: -1 }
  }

  const lineStemSets = transcriptTexts.map((t) => toStemSet(t, true))
  let bestScore = 0
  let bestIndex = -1

  // 单句及 2–3 句连续窗口（应对对话多轮或断句差异）
  for (let i = 0; i < lineStemSets.length; i++) {
    const union = new Set<string>()
    for (let span = 0; span < 3 && i + span < lineStemSets.length; span++) {
      for (const tok of lineStemSets[i + span]!) {
        union.add(tok)
      }
      if (union.size === 0) continue
      let hit = 0
      for (const tok of locateStemSet) {
        if (union.has(tok)) hit += 1
      }
      const recall = hit / locateStemSet.size
      // 略微偏好更紧凑的窗口，避免把无关前导句当作锚点
      const precision = hit / union.size
      const rankScore = recall + precision * 0.05 - span * 0.01
      const currentBestRank = bestScore
      if (recall > bestScore + 0.005 || (Math.abs(recall - currentBestRank) <= 0.005 && rankScore > bestScore)) {
        if (recall > bestScore) {
          bestScore = recall
          bestIndex = i
        }
      }
    }
  }

  return { bestScore, bestIndex }
}

export interface ParseExplanationContext {
  options?: OptionItem[]
  /** 已知真值答案字母（如有，用于辅助干扰项重绑定避开正确项） */
  answerLabel?: string | null
  /** 同卷同 Section 的原文英文句列表（用于计算【定位】一致性守卫） */
  sectionTranscriptTexts?: string[]
}

/**
 * 纯函数解析官方结构化听力解析，内置两项红队一致性守卫。
 */
export function parseExplanation(
  raw: string | null | undefined,
  context: ParseExplanationContext = {}
): ParsedExplanation | null {
  if (!raw || !raw.trim()) return null

  const blocks = splitExplanationBlocks(raw)
  const { subType, answerText } = parseAnswerBlock(blocks['答案'])
  const { locateEn, locateZh } = parseLocateBlock(blocks['定位'])
  const signalNote = blocks['信号'] ? blocks['信号'].replace(/\n+/g, ' ').trim() : null
  const paraphrases = parseParaphraseBlock(blocks['替换'])
  const rawDistractors = parseRawDistractors(blocks['排除'])

  const options = context.options ?? []
  const distractors = bindDistractorsToOptions(
    rawDistractors,
    options,
    answerText,
    context.answerLabel
  )

  // 守卫②：计算 isAligned（【定位】与原文词重叠 >= 0.35 且 【答案】与四选项最高重叠 >= 0.45）
  let answerAligned = true
  if (options.length > 0 && answerText) {
    let maxOptOverlap = 0
    for (const opt of options) {
      const sym = computeSymmetricWordOverlap(answerText, opt.content)
      const fwd = computeWordOverlap(answerText, opt.content)
      const rev = computeWordOverlap(opt.content, answerText)
      const score = Math.max(sym, Math.min(fwd, rev))
      if (score > maxOptOverlap) maxOptOverlap = score
    }
    answerAligned = maxOptOverlap >= 0.45
  }

  let locateAligned = true
  if (context.sectionTranscriptTexts && context.sectionTranscriptTexts.length > 0) {
    if (!locateEn) {
      locateAligned = false
    } else {
      const { bestScore } = computeBestTranscriptOverlap(locateEn, context.sectionTranscriptTexts)
      locateAligned = bestScore >= 0.35
    }
  }

  const isAligned = answerAligned && locateAligned

  return {
    raw,
    subType,
    answerText,
    locateEn,
    locateZh,
    signalNote,
    paraphrases,
    distractors,
    isAligned
  }
}

/**
 * 根据误选选项命中【排除】中的干扰陷阱，自动推荐 1–2 个新版 8 项错因标签。
 * 当解析未通过一致性守卫（isAligned === false）时静默降级返回空数组。
 */
export function inferSuggestedErrorTags(
  parsed: ParsedExplanation | null | undefined,
  selectedLabel: string | null | undefined,
  options?: OptionItem[]
): WrongBookPresetTag[] {
  if (!parsed || !parsed.isAligned) return []
  const normalizedSelected = selectedLabel?.trim().toUpperCase()
  if (!normalizedSelected) return []

  const tags: WrongBookPresetTag[] = []
  const pushUnique = (tag: WrongBookPresetTag): void => {
    if (!tags.includes(tag) && tags.length < 2) {
      tags.push(tag)
    }
  }

  // 若调用方另行传入了 options 且 parsed.distractors 为空，不做硬猜
  const validOptionLabels = options?.map((o) => o.label.trim().toUpperCase())
  if (validOptionLabels && validOptionLabels.length > 0 && !validOptionLabels.includes(normalizedSelected)) {
    return []
  }

  const matchedDistractor = parsed.distractors.find(
    (d) => d.label.trim().toUpperCase() === normalizedSelected
  )

  if (matchedDistractor) {
    const t = matchedDistractor.type
    if (t.includes('原词陷阱') || Boolean(matchedDistractor.borrowedQuote)) {
      pushUnique('原词陷阱')
    }
    if (t.includes('偷换概念')) {
      pushUnique('同义替换误判')
    }
    if (t.includes('张冠李戴') || t.includes('主体')) {
      pushUnique('主体/态度误判')
    }
    if (t.includes('相反')) {
      pushUnique('主体/态度误判')
      pushUnique('同义替换误判')
    }
    if (t.includes('过度推断')) {
      pushUnique('主体/态度误判')
      pushUnique('审题漏看')
    }
    if (t.includes('答非所问') || t.includes('以偏概全')) {
      pushUnique('审题漏看')
    }
    if (t.includes('未提及') || t.includes('无中生有')) {
      pushUnique('记忆/信号漏听')
      pushUnique('审题漏看')
    }
  }

  // 结合子题型与解析特征补足至 1–2 个标签
  if (tags.length < 2 && parsed.subType === '态度观点题') {
    pushUnique('主体/态度误判')
  }
  if (tags.length < 2 && parsed.paraphrases.length > 0 && tags[0] === '原词陷阱') {
    pushUnique('同义替换误判')
  }
  if (
    tags.length < 2 &&
    parsed.signalNote &&
    /转折|but|however|因果|强调|信号|开头|结尾|提问/.test(parsed.signalNote)
  ) {
    pushUnique('记忆/信号漏听')
  }
  if (tags.length === 0) {
    pushUnique(parsed.paraphrases.length > 0 ? '同义替换误判' : '记忆/信号漏听')
  }

  return tags.slice(0, 2)
}
