import { getDb } from '../../db'
import { aiAnalysisRepo } from '../../db/repositories/ai-analysis.repository'
import { settingsRepo } from '../../db/repositories/settings.repository'
import type { SectionCode } from '../../../shared/types/domain'
import { streamChat, type ChatMessage } from './openai.provider'

export const PROMPT_VERSION = {
  explainQuestion: 'q-explain-v2',
  analyzeTranscript: 't-analyze-v1',
  previewOptions: 'opt-preview-v1'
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
    onDelta: (delta: string) => void,
    forceRefresh = false
  ): Promise<{ fullText: string; cached: boolean }> {
    // 1. 优先查缓存
    if (!forceRefresh) {
      const cached = this.getCachedQuestionExplanation(questionId)
      if (cached) {
        return { fullText: cached, cached: true }
      }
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

    const systemPrompt = `你是一位精通大学英语四六级（CET-4/CET-6）听力教学的权威名师。
请针对给定的听力题目、选项、听力原文背景和标准答案，输出一份对词汇薄弱学生极其友好的高质量 Markdown 解析。

格式规范如下：
### 1. 【选项精准中译与关键词】
逐一给出 A/B/C/D 四个选项的准确中文意译，**加粗**各选项的核心差异实词，并对选项中的重难点词/短语标注音标与释义：
- **A.** 中文意译（关键词：...）
- **B.** 中文意译（关键词：...）
- **C.** 中文意译（关键词：...）
- **D.** 中文意译（关键词：...）

### 2. 【考点定位与同义替换】
- 说明本题考察的核心信息点（如事实细节、因果推断、主旨意图、态度观点等）。
- 精准摘录听力原文线索句并附中文翻译，明确列出 **「原文表述 ↔ 正确选项」** 的同义替换或推论逻辑。

### 3. 【干扰项剖析】
逐一剖析其他未被选中的 3 个干扰项，指出其设错陷阱（如：原词干扰、张冠李戴、未提及、概念偷换、反向矛盾等）。

### 4. 【精听与发音难点】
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

  getCachedOptionsPreview(paperId: number, section: SectionCode): string | null {
    const targetId = paperId * 100 + (section.charCodeAt(0) - 64)
    const { model } = settingsRepo.getAiCredentials()
    return (
      aiAnalysisRepo.find('section_option_guide', targetId, PROMPT_VERSION.previewOptions, model) ??
      aiAnalysisRepo.findAnyModel('section_option_guide', targetId, PROMPT_VERSION.previewOptions)
    )
  }

  /**
   * 听前按 Section 选项速通（严禁读取 answer_label 与 transcripts，保证零剧透）。
   */
  async previewSectionOptions(
    paperId: number,
    section: SectionCode,
    requestId: string,
    onDelta: (delta: string) => void,
    forceRefresh = false
  ): Promise<{ fullText: string; cached: boolean }> {
    const targetId = paperId * 100 + (section.charCodeAt(0) - 64)
    if (!forceRefresh) {
      const cached = this.getCachedOptionsPreview(paperId, section)
      if (cached) {
        return { fullText: cached, cached: true }
      }
    }

    const aiConfig = settingsRepo.getAiCredentials()
    if (!aiConfig.apiKey) {
      throw new Error('[NO_API_KEY] 尚未配置 API Key，请点击右上角「设置」配置大模型凭证')
    }

    const db = getDb()
    const paper = db
      .prepare(`SELECT title, level FROM papers WHERE id = ?`)
      .get(paperId) as { title: string; level: string } | undefined
    if (!paper) {
      throw new Error(`[NOT_FOUND] 试卷 ${paperId} 不存在`)
    }

    // 零剧透铁律：绝不查 answer_label 和 transcripts
    const qRows = db
      .prepare(
        `SELECT id, q_no AS qNo, type, stem FROM questions
          WHERE paper_id = ? AND section = ?
          ORDER BY q_no`
      )
      .all(paperId, section) as Array<{
      id: number
      qNo: number
      type: string
      stem: string | null
    }>

    if (qRows.length === 0) {
      throw new Error(`[NOT_FOUND] 试卷 ${paperId} Section ${section} 没有题目`)
    }

    const optStmt = db.prepare(
      `SELECT label, content FROM options WHERE question_id = ? ORDER BY label`
    )
    const blocks = qRows.map((q) => {
      const opts = optStmt.all(q.id) as OptionMeta[]
      const optLines = opts.map((o) => `  ${o.label}. ${o.content}`).join('\n')
      return `第 ${q.qNo} 题（题型：${q.type}${q.stem ? ` | 题干：${q.stem}` : ''}）\n${optLines}`
    })

    const systemPrompt = `你是一位精通大学英语四六级（CET-4/CET-6）听力的名师。
现在有一位英语基础薄弱的考生即将听这段音频，他连选项都看不懂。请你**仅根据给出的 A/B/C/D 选项**做「听前选项速通导读」。

严格约束：
1. 你没有音频原文也没有标准答案，**严禁猜测、推断或暗示哪个选项是正确答案**（零剧透）。
2. 语言简洁紧凑，重点帮助考生在听音前快速看懂每个选项的意思和差异。

请严格按以下 Markdown 结构输出：
### 1. 【本节话题与场景预判】
用 2~3 句话概括这一节可能围绕什么主题展开、常见对话/讲座角色关系。

### 2. 【逐题选项速懂】
按题号逐题列出，每题包含：
- **第 X 题**（一句话预判可能怎么问，如“询问原因/建议/观点”）
  - **A.** 简洁中文意译（**加粗差异核心词**）
  - **B.** 简洁中文意译（**加粗差异核心词**）
  - **C.** 简洁中文意译（**加粗差异核心词**）
  - **D.** 简洁中文意译（**加粗差异核心词**）

### 3. 【本节必背高频词与短语】
提取本节选项中最影响理解的 8~12 个核心单词或短语：\`word\` /音标/ 词性. 中文释义。`

    const userPrompt = `【试卷】${paper.title}（${paper.level || 'CET6'}）· Section ${section}
【题目选项列表】
${blocks.join('\n\n')}`

    const controller = new AbortController()
    this.activeControllers.set(requestId, controller)

    try {
      const fullText = await streamChat({
        baseUrl: aiConfig.baseUrl,
        apiKey: aiConfig.apiKey,
        model: aiConfig.model,
        temperature: aiConfig.temperature,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt }
        ],
        signal: controller.signal,
        onChunk: onDelta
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
      this.activeControllers.delete(requestId)
    }
  }
}

export const aiService = new AiService()
