import { TOPIC_CODES, type TopicCode } from '../../../shared/topics'

export interface TaggingQuestion {
  id: number
  paperId: number
  section: string
  qNo: number
  audioStartMs: number | null
  audioEndMs: number | null
  stem: string | null
  optionTexts: string[]
}

export interface TaggingTranscript {
  paperId: number
  section: string
  startMs: number
  endMs: number
  textEn: string
}

export interface TopicScore {
  topic: TopicCode
  score: number
  matched: string[]
}

export interface TopicKeywordEntry {
  strong: string[]
  normal: string[]
}

export type TopicKeywordMap = Record<TopicCode, TopicKeywordEntry>

export interface PassageGroup {
  paperId: number
  section: string
  questions: TaggingQuestion[]
  text: string
}

const PASSAGE_GAP_MS = 60_000
const FIRST_GROUP_LOOKBACK_MS = 240_000
const SUBSEQUENT_GROUP_LOOKBACK_MS = 20_000
const WINDOW_TAIL_MS = 5_000

function escapeRegex(raw: string): string {
  return raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * 将关键词或短语编译为大小写不敏感、带词边界的正则。
 * 短语先按空白分词再以 `\s+` 连接，保证跨换行/多空格也能精确匹配且避免部分词误命中。
 */
function buildKeywordRegex(phrase: string): RegExp | null {
  const parts = phrase.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return null
  const pattern = parts.map(escapeRegex).join('\\s+')
  return new RegExp(`\\b${pattern}\\b`, 'i')
}

function joinQuestionText(items: TaggingQuestion[]): string[] {
  const chunks: string[] = []
  for (const q of items) {
    if (q.stem && q.stem.trim().length > 0) {
      chunks.push(q.stem.trim())
    }
    for (const opt of q.optionTexts) {
      if (opt && opt.trim().length > 0) {
        chunks.push(opt.trim())
      }
    }
  }
  return chunks
}

/**
 * 按试卷与 Section 将题目聚合成篇章组，并拼接对应时间窗内的听力原文。
 *
 * - `audioStartMs` 为 null 的题单独成组（不与任何题合并）。
 * - 有时间戳的题按 `audioStartMs` 升序排列，相邻差值 > 60s 切分新组。
 */
export function groupByPassage(
  questions: TaggingQuestion[],
  transcripts: TaggingTranscript[]
): PassageGroup[] {
  const questionsByBucket = new Map<string, TaggingQuestion[]>()
  for (const q of questions) {
    const key = `${q.paperId}:${q.section}`
    const bucket = questionsByBucket.get(key)
    if (bucket) bucket.push(q)
    else questionsByBucket.set(key, [q])
  }

  const transcriptsByBucket = new Map<string, TaggingTranscript[]>()
  for (const t of transcripts) {
    const key = `${t.paperId}:${t.section}`
    const bucket = transcriptsByBucket.get(key)
    if (bucket) bucket.push(t)
    else transcriptsByBucket.set(key, [t])
  }
  for (const list of transcriptsByBucket.values()) {
    list.sort((a, b) => a.startMs - b.startMs)
  }

  const groups: PassageGroup[] = []

  for (const [bucketKey, bucketQuestions] of questionsByBucket) {
    const untimed: TaggingQuestion[] = []
    const timed: TaggingQuestion[] = []

    for (const q of bucketQuestions) {
      if (q.audioStartMs === null) untimed.push(q)
      else timed.push(q)
    }

    timed.sort((a, b) => {
      const diff = (a.audioStartMs ?? 0) - (b.audioStartMs ?? 0)
      return diff !== 0 ? diff : a.qNo - b.qNo
    })

    const timedClusters: TaggingQuestion[][] = []
    for (const q of timed) {
      const currentCluster = timedClusters[timedClusters.length - 1]
      if (!currentCluster) {
        timedClusters.push([q])
        continue
      }
      const prev = currentCluster[currentCluster.length - 1]!
      if ((q.audioStartMs ?? 0) - (prev.audioStartMs ?? 0) > PASSAGE_GAP_MS) {
        timedClusters.push([q])
      } else {
        currentCluster.push(q)
      }
    }

    const bucketTranscripts = transcriptsByBucket.get(bucketKey) ?? []
    let prevLastEnd: number | null = null

    for (const cluster of timedClusters) {
      const firstStart = cluster[0]!.audioStartMs!
      const lastEnd = Math.max(...cluster.map((q) => q.audioEndMs ?? q.audioStartMs!))
      // 首题前 20s 覆盖提问句过渡；同时向前回溯前一段正文（不超过上组末尾或 4 分钟）以涵盖先播原文后提问的真题结构
      const windowStart =
        prevLastEnd === null
          ? Math.max(0, firstStart - FIRST_GROUP_LOOKBACK_MS)
          : Math.min(prevLastEnd + 1, firstStart - SUBSEQUENT_GROUP_LOOKBACK_MS)
      const windowEnd = lastEnd + WINDOW_TAIL_MS

      const transcriptChunks = bucketTranscripts
        .filter((t) => t.endMs >= windowStart && t.startMs <= windowEnd)
        .map((t) => t.textEn.trim())
        .filter((s) => s.length > 0)

      const chunks = [...joinQuestionText(cluster), ...transcriptChunks]
      groups.push({
        paperId: cluster[0]!.paperId,
        section: cluster[0]!.section,
        questions: cluster,
        text: chunks.join(' ')
      })

      prevLastEnd = lastEnd
    }

    for (const q of untimed) {
      groups.push({
        paperId: q.paperId,
        section: q.section,
        questions: [q],
        text: joinQuestionText([q]).join(' ')
      })
    }
  }

  return groups
}

/**
 * 对单段拼接文本进行 10 主题关键词打分。
 * `strong` 权重为 3，`normal` 权重为 1；每个词在同段内最多计分一次。
 */
export function scoreTopics(text: string, keywords: TopicKeywordMap): TopicScore[] {
  if (!text || text.trim().length === 0) return []

  const results: TopicScore[] = []

  for (const topic of TOPIC_CODES) {
    const entry = keywords[topic]
    let score = 0
    const matched: string[] = []
    const seen = new Set<string>()

    for (const kw of entry.strong) {
      const norm = kw.trim().toLowerCase()
      if (!norm || seen.has(norm)) continue
      const re = buildKeywordRegex(norm)
      if (re && re.test(text)) {
        score += 3
        matched.push(norm)
        seen.add(norm)
      }
    }

    for (const kw of entry.normal) {
      const norm = kw.trim().toLowerCase()
      if (!norm || seen.has(norm)) continue
      const re = buildKeywordRegex(norm)
      if (re && re.test(text)) {
        score += 1
        matched.push(norm)
        seen.add(norm)
      }
    }

    if (score > 0) {
      results.push({ topic, score, matched })
    }
  }

  const orderIndex = new Map<TopicCode, number>(TOPIC_CODES.map((code, idx) => [code, idx]))
  results.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score
    return (orderIndex.get(a.topic) ?? 0) - (orderIndex.get(b.topic) ?? 0)
  })

  return results
}

/**
 * 判定最终主题：最高分 >= 3 且与次高分差 >= 2 才采纳，否则返回 null 避免误标。
 */
export function decideTopic(scores: TopicScore[]): { topic: TopicCode | null; score: number } {
  if (scores.length === 0) {
    return { topic: null, score: 0 }
  }

  const sorted = [...scores].sort((a, b) => b.score - a.score)
  const top = sorted[0]!
  const secondScore = sorted[1]?.score ?? 0

  if (top.score >= 3 && top.score - secondScore >= 2) {
    return { topic: top.topic, score: top.score }
  }

  return { topic: null, score: top.score }
}
