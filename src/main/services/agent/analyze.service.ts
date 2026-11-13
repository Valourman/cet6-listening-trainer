import { getDb } from '../../db'
import { settingsRepo } from '../../db/repositories/settings.repository'
import { aiAnalysisRepo } from '../../db/repositories/ai-analysis.repository'
import { streamChat } from '../llm/openai.provider'
import type { SectionCode } from '../../../shared/types/domain'

export const PROMPT_VERSION = {
  explainQuestion: 'q-explain-v1',
  analyzeTranscript: 't-analyze-v1'
} as const

export type AiStreamEvent =
  | { type: 'chunk'; requestId: string; delta: string }
  | { type: 'done'; requestId: string; ok: true }
  | { type: 'done'; requestId: string; ok: false; error: string }

const activeControllers = new Map<string, AbortController>()

export function abortAiRequest(requestId: string): void {
  const ctrl = activeControllers.get(requestId)
  if (ctrl) {
    ctrl.abort()
    activeControllers.delete(requestId)
  }
}

/**
 * 提取题目相关的听力原文段落
 */
function getRelevantTranscripts(
  paperId: number,
  section: string,
  qAudioStartMs: number | null
): string {
  const db = getDb()
  const rows = db
    .prepare(
      `SELECT seq, speaker, text_en, start_ms, end_ms
     FROM transcripts
     WHERE paper_id = ? AND section = ?
     ORDER BY seq`
    )
    .all(paperId, section) as Array<{
    seq: number
    speaker: string | null
    text_en: string
    start_ms: number
    end_ms: number
  }>

  if (rows.length === 0) return '(暂无听力原文)'

  // 过滤明显的 Directions 题头说明
  const dialogueLines = rows.filter((r) => {
    const lower = r.text_en.toLowerCase()
    return !(
      lower.includes('directions') ||
      lower.includes('college english test') ||
      lower.includes('listening comprehension') ||
      lower.includes('in this section, you will hear') ||
      lower.includes('mark the corresponding letter')
    )
  })

  // 如果有题目的音频起始时间，取在题目提问之前的正文部分
  if (qAudioStartMs && qAudioStartMs > 0) {
    const prior = dialogueLines.filter((r) => r.start_ms < qAudioStartMs)
    if (prior.length > 0) {
      // 取最多前 35 句避免超长，保留最后 30 句（最紧密上下文）
      const sliced = prior.slice(-30)
      return sliced.map((s) => (s.speaker ? `${s.speaker}: ${s.text_en}` : s.text_en)).join('\n')
    }
  }

  // 降级为该 Section 前 35 句
  return dialogueLines
    .slice(0, 35)
    .map((s) => (s.speaker ? `${s.speaker}: ${s.text_en}` : s.text_en))
    .join('\n')
}

export const analyzeService = {
  abort(requestId: string): void {
    abortAiRequest(requestId)
  },

  getCachedTranscriptAnalysis(paperId: number, section: SectionCode): string | null {
    const targetId = paperId * 100 + (section.charCodeAt(0) - 64)
    const db = getDb()
    const stmt = db.prepare(`
      SELECT content FROM ai_analyses
      WHERE target_type = 'transcript'
        AND target_id = ?
        AND prompt_version = ?
      LIMIT 1
    `)
    const row = stmt.get(targetId, PROMPT_VERSION.analyzeTranscript) as
      { content: string } | undefined
    return row ? row.content : null
  },

  async explainQuestion(
    questionId: number,
    requestId: string,
    push: (event: AiStreamEvent) => void
  ): Promise<{ cached: boolean; content?: string }> {
    const credentials = settingsRepo.getAiCredentials()
    if (!credentials.apiKey) {
      throw new Error('[NOT_CONFIGURED] 未配置 API Key，请先点击右上角设置进行配置')
    }

    const { model, baseUrl, apiKey, temperature } = credentials

    // 1. 检查本地数据库缓存
    const cached = aiAnalysisRepo.find(
      'question',
      questionId,
      PROMPT_VERSION.explainQuestion,
      model
    )
    if (cached) {
      return { cached: true, content: cached }
    }

    // 2. 查询题目详细信息
    const db = getDb()
    const qRow = db
      .prepare(
        `SELECT id, paper_id, q_no, section, stem, audio_start_ms, audio_end_ms, answer_label
       FROM questions WHERE id = ?`
      )
      .get(questionId) as
      | {
          id: number
          paper_id: number
          q_no: number
          section: string
          stem: string | null
          audio_start_ms: number | null
          audio_end_ms: number | null
          answer_label: string
        }
      | undefined

    if (!qRow) {
      throw new Error(`[NOT_FOUND] 题目 ${questionId} 不存在`)
    }

    const options = db
      .prepare('SELECT label, content FROM options WHERE question_id = ? ORDER BY label')
      .all(questionId) as Array<{ label: string; content: string }>

    const optionsText = options.map((o) => `[${o.label}] ${o.content}`).join('\n')
    const relevantScript = getRelevantTranscripts(qRow.paper_id, qRow.section, qRow.audio_start_ms)

    // 检查错题本中是否有错选记录
    const wrongRow = db
      .prepare('SELECT note, tags FROM wrong_book WHERE question_id = ?')
      .get(questionId) as { note: string | null; tags: string | null } | undefined

    const systemPrompt = `你是一位专业资深的大学英语六级（CET-6）听力辅导名师。
你的职责是针对考生的听力做题情况，提供结构化、一针见血、具备应试指导价值的深度解析。
输出格式要求：
1. **【考点定位与对应原文】**：明确指出本题考点句，给出英汉对照。
2. **【正确选项剖析】**：结合原文，说明为什么正确答案是正确的，点出关键词替换或逻辑推理。
3. **【干扰项拆解】**：针对其它干扰选项，分析其错误本质（如原词干扰、未提及、偷换概念、与原文事实相反）。
4. **【听力技巧与避坑点】**：提炼听力抓词技巧或语音特征提示（如转折词、语气重音等）。
语言简练专业，层次分明，使用 Markdown 格式。`

    const userPrompt = `请解析以下大学英语六级听力真题：

【题目信息】
- 题号：第 ${qRow.q_no} 题（Section ${qRow.section}）
- 题干：${qRow.stem || '(原卷未印题干，音频中提问)'}
- 选项：
${optionsText}
- 正确答案：${qRow.answer_label}
${wrongRow?.note ? `- 考生标注的笔记：${wrongRow.note}` : ''}

【相关听力原文】：
${relevantScript}
`

    const controller = new AbortController()
    activeControllers.set(requestId, controller)

    try {
      let accumulated = ''
      await streamChat({
        baseUrl,
        apiKey,
        model,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt }
        ],
        temperature,
        signal: controller.signal,
        onChunk: (delta) => {
          accumulated += delta
          push({ type: 'chunk', requestId, delta })
        }
      })

      // 持久化到缓存
      aiAnalysisRepo.save(
        'question',
        questionId,
        PROMPT_VERSION.explainQuestion,
        model,
        accumulated
      )
      push({ type: 'done', requestId, ok: true })
      return { cached: false, content: accumulated }
    } catch (err: any) {
      if (!controller.signal.aborted) {
        push({ type: 'done', requestId, ok: false, error: err?.message || String(err) })
      }
      throw err
    } finally {
      activeControllers.delete(requestId)
    }
  },

  async analyzeTranscript(
    paperId: number,
    section: SectionCode,
    requestId: string,
    push: (event: AiStreamEvent) => void
  ): Promise<{ cached: boolean; content?: string }> {
    const credentials = settingsRepo.getAiCredentials()
    if (!credentials.apiKey) {
      throw new Error('[NOT_CONFIGURED] 未配置 API Key，请先点击右上角设置进行配置')
    }

    const { model, baseUrl, apiKey, temperature } = credentials
    const targetId = paperId * 100 + (section.charCodeAt(0) - 64)

    // 检查缓存
    const cached = aiAnalysisRepo.find(
      'transcript',
      targetId,
      PROMPT_VERSION.analyzeTranscript,
      model
    )
    if (cached) {
      return { cached: true, content: cached }
    }

    const db = getDb()
    const rows = db
      .prepare(`SELECT text_en FROM transcripts WHERE paper_id = ? AND section = ? ORDER BY seq`)
      .all(paperId, section) as Array<{ text_en: string }>

    const script = rows.map((r) => r.text_en).join(' ')
    if (!script.trim()) {
      throw new Error(`[NOT_FOUND] 试卷 ${paperId} Section ${section} 暂无原文`)
    }

    const systemPrompt = `你是一位大学英语六级听力语音与语言学专家。
请对给定的听力原文进行语言学与听力技巧分析：
1. **【核心高频考点词与短语】**：提取 5-8 个核心词汇/习语及其在文中的具体含义。
2. **【重点长难句语法剖析】**：选取 2-3 个对听力理解有挑战的句子，拆解句子结构。
3. **【听力语音障碍突破】**：重点标注连读（Linking）、失爆（Incomplete plosion）、弱读（Weak forms）或同化现象。
格式规范、清晰易读，使用 Markdown 格式输出。`

    const controller = new AbortController()
    activeControllers.set(requestId, controller)

    try {
      let accumulated = ''
      await streamChat({
        baseUrl,
        apiKey,
        model,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: `听力原文如下：\n${script.slice(0, 4000)}` }
        ],
        temperature,
        signal: controller.signal,
        onChunk: (delta) => {
          accumulated += delta
          push({ type: 'chunk', requestId, delta })
        }
      })

      aiAnalysisRepo.save(
        'transcript',
        targetId,
        PROMPT_VERSION.analyzeTranscript,
        model,
        accumulated
      )
      push({ type: 'done', requestId, ok: true })
      return { cached: false, content: accumulated }
    } catch (err: any) {
      if (!controller.signal.aborted) {
        push({ type: 'done', requestId, ok: false, error: err?.message || String(err) })
      }
      throw err
    } finally {
      activeControllers.delete(requestId)
    }
  }
}
