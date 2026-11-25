import { getDb } from '../../db'
import { settingsRepo } from '../../db/repositories/settings.repository'
import { streamChat, type ChatMessage } from './openai.provider'

export const PROMPT_VERSION = {
  explainQuestion: 'q-explain-v1',
  analyzeTranscript: 't-analyze-v1'
} as const

interface QuestionExplanationMeta {
  id: number
  paperId: number
  section: string
  qNo: number
  stem: string | null
  answerLabel: string
  audioStartMs: number | null
  audioEndMs: number | null
}

interface OptionMeta {
  label: string
  content: string
}

interface TranscriptMeta {
  speaker: string | null
  textEn: string
  textZh: string | null
}

export class AiService {
  private activeControllers = new Map<string, AbortController>()

  abort(requestId: string): void {
    const controller = this.activeControllers.get(requestId)
    if (controller) {
      controller.abort()
      this.activeControllers.delete(requestId)
    }
  }

  getCachedQuestionExplanation(questionId: number): string | null {
    const db = getDb()
    const { model } = settingsRepo.getAiCredentials()
    const stmt = db.prepare(`
      SELECT content FROM ai_analyses
      WHERE target_type = 'question'
        AND target_id = ?
        AND prompt_version = ?
        AND model = ?
      LIMIT 1
    `)
    const row = stmt.get(questionId, PROMPT_VERSION.explainQuestion, model) as
      | { content: string }
      | undefined
    return row ? row.content : null
  }

  private saveExplanationCache(questionId: number, model: string, content: string): void {
    const db = getDb()
    const now = new Date().toISOString()
    const stmt = db.prepare(`
      INSERT INTO ai_analyses (target_type, target_id, prompt_version, model, content, created_at)
      VALUES ('question', ?, ?, ?, ?, ?)
      ON CONFLICT(target_type, target_id, prompt_version, model)
      DO UPDATE SET content = excluded.content, created_at = excluded.created_at
    `)
    stmt.run(questionId, PROMPT_VERSION.explainQuestion, model, content, now)
  }

  async explainQuestion(
    questionId: number,
    requestId: string,
    onDelta: (delta: string) => void
  ): Promise<{ fullText: string; cached: boolean }> {
    // 1. 优先查缓存
    const cached = this.getCachedQuestionExplanation(questionId)
    if (cached) {
      return { fullText: cached, cached: true }
    }

    // 2. 检查配置
    const aiConfig = settingsRepo.getAiCredentials()
    if (!aiConfig.apiKey) {
      throw new Error('[NO_API_KEY] 尚未配置 API Key，请点击右上角「设置」配置大模型凭证')
    }

    // 3. 读取题目与选项数据（显式 AS 映射到 camelCase，防止 SQLite snake_case 字段读取为 undefined）
    const db = getDb()
    const qStmt = db.prepare(`
      SELECT id,
             paper_id AS paperId,
             section,
             q_no AS qNo,
             stem,
             answer_label AS answerLabel,
             audio_start_ms AS audioStartMs,
             audio_end_ms AS audioEndMs
      FROM questions WHERE id = ?
    `)
    const q = qStmt.get(questionId) as QuestionExplanationMeta | undefined
    if (!q) {
      throw new Error(`[NOT_FOUND] 题目 ${questionId} 不存在`)
    }

    const optStmt = db.prepare(`
      SELECT label, content FROM options WHERE question_id = ? ORDER BY label
    `)
    const options = optStmt.all(questionId) as OptionMeta[]

    // 4. 抽取对应的听力原文（优先按 question_id 关联，其次按时间窗或 Section 覆盖）
    let transcripts: TranscriptMeta[] = []
    const byQidStmt = db.prepare(`
      SELECT speaker, text_en AS textEn, text_zh AS textZh
      FROM transcripts WHERE question_id = ? ORDER BY seq
    `)
    transcripts = byQidStmt.all(questionId) as TranscriptMeta[]

    if (transcripts.length === 0 && q.audioStartMs !== null && q.audioEndMs !== null) {
      // 容差前后 6 秒时间窗
      const byTimeStmt = db.prepare(`
        SELECT speaker, text_en AS textEn, text_zh AS textZh FROM transcripts
        WHERE paper_id = ? AND start_ms <= ? AND end_ms >= ?
        ORDER BY seq
      `)
      transcripts = byTimeStmt.all(
        q.paperId,
        q.audioEndMs + 6000,
        Math.max(0, q.audioStartMs - 6000)
      ) as TranscriptMeta[]
    }

    if (transcripts.length === 0) {
      // 兜底：取该 Section 前 20 句
      const bySectionStmt = db.prepare(`
        SELECT speaker, text_en AS textEn, text_zh AS textZh FROM transcripts
        WHERE paper_id = ? AND section = ?
        ORDER BY seq LIMIT 20
      `)
      transcripts = bySectionStmt.all(q.paperId, q.section) as TranscriptMeta[]
    }

    // 5. 组装 Prompt
    const transcriptText = transcripts
      .map((t) => (t.speaker ? `${t.speaker}: ` : '') + t.textEn)
      .join('\n')

    const optionsText = options.map((o) => `${o.label}. ${o.content}`).join('\n')

    const systemPrompt = `你是一位精通大学英语六级（CET-6）听力教学的权威名师。
请针对给定的听力题目、选项、听力原文背景和标准答案，输出一份结构严谨、逻辑清晰的高质量 Markdown 解析。

格式规范如下：
### 1. 【考点与定位】
- 说明本题考察的核心信息点（如事实细节、因果推断、主旨意图、态度观点等）。
- 精准摘录听力原文中的线索句，并标明中文翻译，指出正确选项与原文的同义替换或推论逻辑。

### 2. 【干扰项剖析】
逐一剖析其他未被选中的 3 个干扰项，指出其设错陷阱（如：未提及、张冠李戴、概念偷换、过度推断、反向矛盾等）：
- **选项 A/B/C/D**：具体错因分析...

### 3. 【精听与发音难点】
- 提取线索句中 1~2 个关键听力词汇/短语（音标 + 语境释义）。
- 若存在连读（Liaison）、弱读（Weak form）、失爆或同化现象，做出简要发音提醒。`

    const userPrompt = `【题目编号】第 ${q.qNo} 题（Section ${q.section}）
【题干】${q.stem || '（无印制题干，题干随音频提问）'}
【选项】
${optionsText}
【标准答案】${q.answerLabel}

【关联听力原文片段】
${transcriptText || '（暂无对应听力文本）'}`

    const messages: ChatMessage[] = [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt }
    ]

    const controller = new AbortController()
    this.activeControllers.set(requestId, controller)

    try {
      const fullText = await streamChat({
        baseUrl: aiConfig.baseUrl,
        apiKey: aiConfig.apiKey,
        model: aiConfig.model,
        temperature: aiConfig.temperature,
        messages,
        signal: controller.signal,
        onChunk: onDelta
      })

      // 仅在流返回有效内容时保存到数据库缓存，避免缓存空串
      if (fullText.trim()) {
        this.saveExplanationCache(questionId, aiConfig.model, fullText)
      }
      return { fullText, cached: false }
    } finally {
      this.activeControllers.delete(requestId)
    }
  }
}

export const aiService = new AiService()
