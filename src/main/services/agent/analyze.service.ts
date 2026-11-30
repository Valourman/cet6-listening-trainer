import { aiAnalysisRepo } from '../../db/repositories/ai-analysis.repository'
import { paperRepo } from '../../db/repositories/paper.repository'
import { settingsRepo } from '../../db/repositories/settings.repository'
import { transcriptRepo } from '../../db/repositories/transcript.repository'
import { isLocalEndpoint, streamChat } from '../llm/openai.provider'
import {
  abortAgentRequest,
  bindAgentAbortSignal,
  type AiStreamEvent
} from './agent-runtime'
import {
  LISTENING_PROMPT_VERSION,
  buildAnalyzeTranscriptMessages
} from './prompts/listening.prompt'
import type { SectionCode, TranscriptLine } from '../../../shared/types/domain'

export type { AiStreamEvent } from './agent-runtime'

export const PROMPT_VERSION = {
  analyzeTranscript: LISTENING_PROMPT_VERSION.analyzeTranscript
} as const

export const abortAiRequest = abortAgentRequest

const MAX_TRANSCRIPT_CHARS = 12_000

const DIRECTION_LINE_RE =
  /^(?:College English Test|Part\s+(?:\d|I{1,3})\b|Listening Comprehension|Section\s+[A-C]\b|Directions\b|In this section|At the end of each|Both the (?:conversation|news|passage|recording)|After you hear|Then mark|The recordings? will be played|You will hear|Now let us begin)/i

/** 过滤试卷 Directions/考场指令行，避免污染正文分析与解析上下文 */
export function isDirectionTranscriptLine(textEn: string): boolean {
  const trimmed = textEn.trim()
  if (!trimmed) return true
  if (DIRECTION_LINE_RE.test(trimmed)) return true
  const lower = trimmed.toLowerCase()
  return (
    lower.includes('college english test') ||
    lower.includes('listening comprehension') ||
    lower.includes('in this section, you will hear') ||
    lower.includes('mark the corresponding letter') ||
    /\bdirections\s*[:.]/i.test(trimmed) ||
    lower === 'directions'
  )
}

/** 过滤 Directions 题头并保留 speaker 前缀（如 M: / W:）按行格式化 */
export function formatTranscriptLines(lines: TranscriptLine[]): string[] {
  return lines
    .filter((line) => !isDirectionTranscriptLine(line.textEn))
    .map((line) => {
      const text = line.textEn.trim()
      return line.speaker ? `${line.speaker}: ${text}` : text
    })
    .filter(Boolean)
}

function joinLinesWithinLimit(lines: string[], maxChars = MAX_TRANSCRIPT_CHARS): string {
  const kept: string[] = []
  let total = 0
  for (const line of lines) {
    const sep = kept.length > 0 ? 1 : 0
    if (total + sep + line.length > maxChars) {
      if (kept.length === 0) {
        kept.push(line.slice(0, maxChars))
      }
      break
    }
    kept.push(line)
    total += sep + line.length
  }
  return kept.join('\n')
}

export const analyzeService = {
  abort(requestId: string): void {
    abortAgentRequest(requestId)
  },

  getCachedTranscriptAnalysis(
    paperId: number,
    section: SectionCode
  ): { content: string; fallbackModel?: string } | null {
    const targetId = paperId * 100 + (section.charCodeAt(0) - 64)
    const { model } = settingsRepo.getAiCredentials()
    const exact = aiAnalysisRepo.find(
      'transcript',
      targetId,
      PROMPT_VERSION.analyzeTranscript,
      model
    )
    if (exact) return { content: exact }
    const anyHit = aiAnalysisRepo.findAnyModelWithMeta(
      'transcript',
      targetId,
      PROMPT_VERSION.analyzeTranscript
    )
    return anyHit ? { content: anyHit.content, fallbackModel: anyHit.model } : null
  },

  async analyzeTranscript(
    paperId: number,
    section: SectionCode,
    requestId: string,
    push: (event: AiStreamEvent) => void,
    forceRefresh = false,
    signal?: AbortSignal
  ): Promise<{ cached: boolean; content?: string }> {
    const credentials = settingsRepo.getAiCredentials()
    const { model, baseUrl, apiKey, temperature } = credentials
    const targetId = paperId * 100 + (section.charCodeAt(0) - 64)

    // 1. 检查缓存（forceRefresh 时跳过）
    if (!forceRefresh) {
      const cached = this.getCachedTranscriptAnalysis(paperId, section)
      if (cached) {
        return { cached: true, content: cached.content }
      }
    }

    if (!apiKey && !isLocalEndpoint(baseUrl)) {
      throw new Error('[NOT_CONFIGURED] 未配置 API Key，请先点击右上角设置进行配置')
    }

    const paperMeta = paperRepo.findMetaById(paperId)
    if (!paperMeta) {
      throw new Error(`[NOT_FOUND] 试卷 ${paperId} 不存在`)
    }

    const rows = transcriptRepo.findBySection(paperId, section)
    const formattedLines = formatTranscriptLines(rows)
    const script = joinLinesWithinLimit(formattedLines, MAX_TRANSCRIPT_CHARS)
    if (!script.trim()) {
      throw new Error(`[NOT_FOUND] 试卷 ${paperId} Section ${section} 暂无原文`)
    }

    const levelLabel = paperMeta.level === 'CET4' ? 'CET-4 四级' : 'CET-6 六级'
    const messages = buildAnalyzeTranscriptMessages({
      levelLabel,
      paperTitle: paperMeta.title,
      section,
      script
    })

    const { signal: boundSignal, release } = bindAgentAbortSignal(requestId, signal)

    try {
      let accumulated = ''
      await streamChat({
        baseUrl,
        apiKey,
        model,
        messages,
        temperature,
        signal: boundSignal,
        onChunk: (delta) => {
          accumulated += delta
          push({ type: 'chunk', requestId, delta, channel: 'content' })
        },
        onReasoningChunk: (delta) => {
          push({ type: 'chunk', requestId, delta, channel: 'reasoning' })
        }
      })

      if (accumulated.trim()) {
        aiAnalysisRepo.save(
          'transcript',
          targetId,
          PROMPT_VERSION.analyzeTranscript,
          model,
          accumulated
        )
      }
      return { cached: false, content: accumulated }
    } finally {
      release()
    }
  }
}
