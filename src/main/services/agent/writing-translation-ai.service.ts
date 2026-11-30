import { createHash } from 'node:crypto'
import { aiAnalysisRepo } from '../../db/repositories/ai-analysis.repository'
import { settingsRepo } from '../../db/repositories/settings.repository'
import { wtSubmissionRepo } from '../../db/repositories/writing-translation.repository'
import { isLocalEndpoint, streamChat, type ChatMessage } from '../llm/openai.provider'
import { getWtSetById } from '../writing-translation/dataset.service'
import {
  abortAgentRequest,
  bindAgentAbortSignal,
  type AiStreamEvent
} from './agent-runtime'
import { extractGradingMeta, metaToScaledScore, stripGradingMetaBlock } from './grading-meta'
import {
  WT_PROMPT_VERSION,
  buildChatMessages,
  buildPolishMessages,
  buildTranslationGradeMessages,
  buildTranslationOutlineMessages,
  buildWritingGradeMessages,
  buildWritingOutlineMessages
} from './prompts/wt.prompt'
import type { WtAiCoachInput, WtTaskType } from '../../../shared/types/domain'

export { WT_PROMPT_VERSION }

export interface WtRunCoachOptions {
  signal?: AbortSignal
  /** 为 true 时跳过写入 wtSubmissionRepo，供模考批改统一通过 mockExamRepo 落库以消除双写 */
  skipPersistFeedback?: boolean
}

const STANDARD_SET_KEY_RE = /^(\d{4})-(\d{1,2})-(\d{1,3})$/

/**
 * 将 `2025-12-1`、`cet6-2025-12-1` 或 `cet4-2025-12-1` + 任务类型转为稳定唯一正整数，用于 ai_analyses 缓存键。
 * - 兼容 `cet4-` / `cet6-` / 无前缀（默认 CET6）；
 * - 采用大基数避免 `s >= 10` 时向月份进位冲突；非标准格式回落至稳定哈希区间。
 */
export function toOutlineCacheTargetId(setKey: string, taskType: WtTaskType): number {
  const normalized = setKey.trim().toLowerCase()
  const isCet4 = normalized.startsWith('cet4-')
  const cleanKey = isCet4
    ? normalized.slice(5)
    : normalized.startsWith('cet6-')
      ? normalized.slice(5)
      : normalized

  const matched = STANDARD_SET_KEY_RE.exec(cleanKey)
  if (matched) {
    const y = Number(matched[1])
    const m = Number(matched[2])
    const s = Number(matched[3])
    const t = taskType === 'writing' ? 1 : 2
    const levelOffset = isCet4 ? 10_000_000_000 : 0
    return levelOffset + y * 1_000_000 + m * 10_000 + s * 10 + t
  }

  const levelTag = isCet4 ? 'cet4' : 'cet6'
  const hex = createHash('sha256')
    .update(`${levelTag}:${cleanKey}:${taskType}`)
    .digest('hex')
    .slice(0, 10)
  return 1_000_000_000_000 + Number.parseInt(hex, 16)
}

/** 从批改输出提取 0–106.5 估算分（兼容 Markdown 加粗、全角斜杠、多种标签及 15 分制原始档位） */
export function extractEstimatedScore(markdown: string): number | null {
  const clean = markdown.replace(/[*_`]/g, '')

  const m106Labeled = clean.match(
    /(?:估算总?分|估算得分|预估总?分|折合(?:总?分|分)?|总分|得分)[：:\s]*(\d{1,3}(?:\.\d+)?)\s*(?:分\s*)?[/／]\s*106\.5/
  )
  const m106 =
    m106Labeled ?? clean.match(/(\d{1,3}(?:\.\d+)?)\s*(?:分\s*)?[/／]\s*106\.5/)
  if (m106?.[1]) {
    const val = Number(m106[1])
    if (Number.isFinite(val) && val >= 0 && val <= 106.5) {
      return Math.round(val * 10) / 10
    }
  }

  // 兜底：从原始 15 分档位换算（15 分对应 106.5）
  const m15 = clean.match(
    /(?:原始档位|原始总?分|原始得分|15\s*分制|档位|估算总?分|估算得分|预估总?分|总分|得分)[：:\s]*(\d{1,2}(?:\.\d+)?)\s*(?:分\s*)?[/／]\s*15(?:\.0)?(?!\d)/
  )
  if (m15?.[1]) {
    const raw15 = Number(m15[1])
    if (Number.isFinite(raw15) && raw15 >= 0 && raw15 <= 15) {
      return Math.round(((raw15 / 15) * 106.5) * 10) / 10
    }
  }
  return null
}

/**
 * 分值解析的统一入口：先认末尾 Fenced JSON 元数据块（zod 严格校验），
 * 失败再退回 Markdown 正则兜底。两条路径都拿不到才返回 null。
 */
export function extractScoreWithMetaFallback(markdown: string): number | null {
  return metaToScaledScore(extractGradingMeta(markdown)) ?? extractEstimatedScore(markdown)
}

export const wtAiService = {
  abort(requestId: string): void {
    abortAgentRequest(requestId)
  },

  getCachedOutline(
    setKey: string,
    taskType: WtTaskType
  ): { content: string; fallbackModel?: string } | null {
    const { model } = settingsRepo.getAiCredentials()
    const targetId = toOutlineCacheTargetId(setKey, taskType)
    const promptVersion =
      taskType === 'writing'
        ? WT_PROMPT_VERSION.outlineWriting
        : WT_PROMPT_VERSION.outlineTranslation
    const exact = aiAnalysisRepo.find('wt_outline', targetId, promptVersion, model)
    if (exact) return { content: exact }
    const anyHit = aiAnalysisRepo.findAnyModelWithMeta('wt_outline', targetId, promptVersion)
    return anyHit ? { content: anyHit.content, fallbackModel: anyHit.model } : null
  },

  async runCoach(
    input: WtAiCoachInput,
    requestId: string,
    push: (event: AiStreamEvent) => void,
    options?: WtRunCoachOptions
  ): Promise<{ cached: boolean; content?: string; score?: number | null }> {
    const set = getWtSetById(input.setKey)
    if (!set) {
      throw new Error(`[NOT_FOUND] 未找到真题套卷 ${input.setKey}`)
    }

    const credentials = settingsRepo.getAiCredentials()
    if (!credentials.apiKey && !isLocalEndpoint(credentials.baseUrl)) {
      throw new Error('[NOT_CONFIGURED] 未配置 API Key，请先点击右上角设置进行配置')
    }

    const { model, baseUrl, apiKey, temperature } = credentials

    // 1. outline 模式支持命中缓存（非强制刷新时）
    if (input.mode === 'outline' && !input.forceRefresh) {
      const cached = this.getCachedOutline(input.setKey, input.taskType)
      if (cached) {
        return { cached: true, content: cached.content }
      }
    }

    const trimmedText = (input.userText ?? '').trim()
    if ((input.mode === 'grade' || input.mode === 'polish') && !trimmedText) {
      throw new Error('[VALIDATION] 请先在左侧输入区撰写内容后再请求 AI 批改或润色')
    }
    if (input.mode === 'chat' && !(input.question ?? '').trim()) {
      throw new Error('[VALIDATION] 请输入要咨询的问题')
    }

    let messages: ChatMessage[]
    if (input.mode === 'outline') {
      messages =
        input.taskType === 'writing'
          ? buildWritingOutlineMessages(set)
          : buildTranslationOutlineMessages(set)
    } else if (input.mode === 'grade') {
      messages =
        input.taskType === 'writing'
          ? buildWritingGradeMessages(set, trimmedText)
          : buildTranslationGradeMessages(set, trimmedText)
    } else if (input.mode === 'polish') {
      messages = buildPolishMessages(set, input.taskType, trimmedText)
    } else {
      messages = buildChatMessages(
        set,
        input.taskType,
        trimmedText,
        input.question!.trim(),
        input.history
      )
    }

    const { signal: boundSignal, release } = bindAgentAbortSignal(requestId, options?.signal)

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

      if (input.mode === 'grade') {
        const score = accumulated.trim() ? extractScoreWithMetaFallback(accumulated) : null
        const cleanContent = stripGradingMetaBlock(accumulated)
        if (
          !options?.skipPersistFeedback &&
          cleanContent.trim() &&
          input.submissionId !== undefined
        ) {
          wtSubmissionRepo.saveAiFeedback(input.submissionId, cleanContent, score, model)
        }
        push({ type: 'done', requestId, ok: true })
        return { cached: false, content: cleanContent, score }
      }

      if (accumulated.trim() && input.mode === 'outline') {
        const targetId = toOutlineCacheTargetId(input.setKey, input.taskType)
        const promptVersion =
          input.taskType === 'writing'
            ? WT_PROMPT_VERSION.outlineWriting
            : WT_PROMPT_VERSION.outlineTranslation
        aiAnalysisRepo.save('wt_outline', targetId, promptVersion, model, accumulated)
      }

      push({ type: 'done', requestId, ok: true })
      return { cached: false, content: accumulated }
    } finally {
      release()
    }
  }
}
