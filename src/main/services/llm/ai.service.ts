import { aiAnalysisRepo } from '../../db/repositories/ai-analysis.repository'
import { paperRepo } from '../../db/repositories/paper.repository'
import { questionRepo } from '../../db/repositories/question.repository'
import { settingsRepo } from '../../db/repositories/settings.repository'
import { transcriptRepo } from '../../db/repositories/transcript.repository'
import type { SectionCode } from '../../../shared/types/domain'
import { abortAgentRequest, bindAgentAbortSignal } from '../agent/agent-runtime'
import { formatTranscriptLines } from '../agent/analyze.service'
import {
  LISTENING_PROMPT_VERSION,
  buildExplainQuestionMessages,
  buildPreviewOptionsMessages
} from '../agent/prompts/listening.prompt'
import { isLocalEndpoint, streamChat } from './openai.provider'

export const PROMPT_VERSION = {
  explainQuestion: LISTENING_PROMPT_VERSION.explainQuestion,
  previewOptions: LISTENING_PROMPT_VERSION.previewOptions
} as const

export interface CachedLookupResult {
  content: string
  fallbackModel?: string
}

function resolveQuestionTargetType(
  selectedLabel: string | null | undefined,
  answerLabel: string
): string {
  const norm = selectedLabel?.trim().toUpperCase() || ''
  if (norm && norm !== answerLabel.trim().toUpperCase()) {
    return `question:${norm}`
  }
  return 'question'
}

export class AiService {
  abort(requestId: string): void {
    abortAgentRequest(requestId)
  }

  getCachedQuestionExplanation(
    questionId: number,
    selectedLabel?: string | null
  ): CachedLookupResult | null {
    const { model } = settingsRepo.getAiCredentials()
    const ctx = questionRepo.findAiContextById(questionId)
    const targetType = ctx
      ? resolveQuestionTargetType(selectedLabel, ctx.answerLabel)
      : 'question'

    const exact = aiAnalysisRepo.find(
      targetType,
      questionId,
      PROMPT_VERSION.explainQuestion,
      model
    )
    if (exact) return { content: exact }

    // 同模型未命中时，仅查找同 targetType 的跨模型缓存；
    // 当考生传入具体错选（question:X）时，不再回退通用 'question' 缓存，确保生成针对性误选排雷。
    const fallbackSameTarget = aiAnalysisRepo.findAnyModelWithMeta(
      targetType,
      questionId,
      PROMPT_VERSION.explainQuestion
    )
    if (fallbackSameTarget) {
      return { content: fallbackSameTarget.content, fallbackModel: fallbackSameTarget.model }
    }

    return null
  }

  async explainQuestion(
    questionId: number,
    requestId: string,
    onDelta: (delta: string) => void,
    forceRefresh = false,
    onReasoningDelta?: (delta: string) => void,
    selectedLabel?: string | null,
    signal?: AbortSignal
  ): Promise<{ fullText: string; cached: boolean }> {
    // 1. 优先查缓存
    if (!forceRefresh) {
      const cached = this.getCachedQuestionExplanation(questionId, selectedLabel)
      if (cached) {
        return { fullText: cached.content, cached: true }
      }
    }

    // 2. 检查配置
    const aiConfig = settingsRepo.getAiCredentials()
    if (!aiConfig.apiKey && !isLocalEndpoint(aiConfig.baseUrl)) {
      throw new Error('[NO_API_KEY] 尚未配置 API Key，请点击右上角「设置」配置大模型凭证')
    }

    // 3. 通过仓储读取题目上下文（含试卷级别、选项、错题笔记）
    const ctx = questionRepo.findAiContextById(questionId)
    if (!ctx) {
      throw new Error(`[NOT_FOUND] 题目 ${questionId} 不存在`)
    }

    // 4. 抽取对应的听力原文（优先按 question_id 关联，其次按时间窗或 Section 覆盖），过滤 Directions 题头
    let transcriptLines = formatTranscriptLines(transcriptRepo.findByQuestionId(questionId))

    if (
      transcriptLines.length === 0 &&
      ctx.audioStartMs !== null &&
      ctx.audioEndMs !== null
    ) {
      // 容差前后 6 秒时间窗
      transcriptLines = formatTranscriptLines(
        transcriptRepo.findByTimeWindow(
          ctx.paperId,
          Math.max(0, ctx.audioStartMs - 6000),
          ctx.audioEndMs + 6000
        )
      )
    }

    if (transcriptLines.length === 0) {
      // 兜底：过滤 Directions 后取该 Section 前 20 句
      transcriptLines = formatTranscriptLines(
        transcriptRepo.findBySection(ctx.paperId, ctx.section)
      ).slice(0, 20)
    }

    // 5. 组装 Prompt（含考生实际误选 selectedLabel）
    const transcriptText = transcriptLines.join('\n')
    const optionsText = ctx.options.map((o) => `${o.label}. ${o.content}`).join('\n')
    const levelLabel = ctx.level === 'CET4' ? 'CET-4 四级' : 'CET-6 六级'
    const messages = buildExplainQuestionMessages({
      levelLabel,
      paperTitle: ctx.paperTitle,
      qNo: ctx.qNo,
      section: ctx.section,
      stem: ctx.stem,
      optionsText,
      answerLabel: ctx.answerLabel,
      selectedLabel,
      wrongNote: ctx.wrongNote,
      transcriptText
    })

    const { signal: boundSignal, release } = bindAgentAbortSignal(requestId, signal)

    try {
      const fullText = await streamChat({
        baseUrl: aiConfig.baseUrl,
        apiKey: aiConfig.apiKey,
        model: aiConfig.model,
        temperature: aiConfig.temperature,
        messages,
        signal: boundSignal,
        onChunk: onDelta,
        onReasoningChunk: onReasoningDelta
      })

      // 仅在流返回有效内容时保存到数据库缓存，避免缓存空串
      if (fullText.trim()) {
        const targetType = resolveQuestionTargetType(selectedLabel, ctx.answerLabel)
        aiAnalysisRepo.save(
          targetType,
          questionId,
          PROMPT_VERSION.explainQuestion,
          aiConfig.model,
          fullText
        )
      }
      return { fullText, cached: false }
    } finally {
      release()
    }
  }

  getCachedOptionsPreview(paperId: number, section: SectionCode): CachedLookupResult | null {
    const targetId = paperId * 100 + (section.charCodeAt(0) - 64)
    const { model } = settingsRepo.getAiCredentials()
    const exact = aiAnalysisRepo.find(
      'section_option_guide',
      targetId,
      PROMPT_VERSION.previewOptions,
      model
    )
    if (exact) return { content: exact }
    const anyHit = aiAnalysisRepo.findAnyModelWithMeta(
      'section_option_guide',
      targetId,
      PROMPT_VERSION.previewOptions
    )
    return anyHit ? { content: anyHit.content, fallbackModel: anyHit.model } : null
  }

  /**
   * 听前按 Section 选项速通（严禁读取 answer_label 与 transcripts，保证零剧透）。
   */
  async previewSectionOptions(
    paperId: number,
    section: SectionCode,
    requestId: string,
    onDelta: (delta: string) => void,
    forceRefresh = false,
    onReasoningDelta?: (delta: string) => void,
    signal?: AbortSignal
  ): Promise<{ fullText: string; cached: boolean }> {
    const targetId = paperId * 100 + (section.charCodeAt(0) - 64)
    if (!forceRefresh) {
      const cached = this.getCachedOptionsPreview(paperId, section)
      if (cached) {
        return { fullText: cached.content, cached: true }
      }
    }

    const aiConfig = settingsRepo.getAiCredentials()
    if (!aiConfig.apiKey && !isLocalEndpoint(aiConfig.baseUrl)) {
      throw new Error('[NO_API_KEY] 尚未配置 API Key，请点击右上角「设置」配置大模型凭证')
    }

    const paper = paperRepo.getSectionPreviewSource(paperId, section)
    if (!paper) {
      throw new Error(`[NOT_FOUND] 试卷 ${paperId} 不存在`)
    }

    if (paper.questions.length === 0) {
      throw new Error(`[NOT_FOUND] 试卷 ${paperId} Section ${section} 没有题目`)
    }

    const levelLabel = paper.level?.toUpperCase() === 'CET4' ? 'CET-4 四级' : 'CET-6 六级'
    const blocks = paper.questions.map((q) => {
      const optLines = q.options.map((o) => `  ${o.label}. ${o.content}`).join('\n')
      return `第 ${q.qNo} 题（题型：${q.type}${q.stem ? ` | 题干：${q.stem}` : ''}）\n${optLines}`
    })

    const messages = buildPreviewOptionsMessages({
      levelLabel,
      paperTitle: paper.title,
      levelCode: paper.level || 'CET6',
      section,
      blocks
    })

    const { signal: boundSignal, release } = bindAgentAbortSignal(requestId, signal)

    try {
      const fullText = await streamChat({
        baseUrl: aiConfig.baseUrl,
        apiKey: aiConfig.apiKey,
        model: aiConfig.model,
        temperature: aiConfig.temperature,
        messages,
        signal: boundSignal,
        onChunk: onDelta,
        onReasoningChunk: onReasoningDelta
      })

      if (fullText.trim()) {
        aiAnalysisRepo.save(
          'section_option_guide',
          targetId,
          PROMPT_VERSION.previewOptions,
          aiConfig.model,
          fullText
        )
      }
      return { fullText, cached: false }
    } finally {
      release()
    }
  }
}

export const aiService = new AiService()
