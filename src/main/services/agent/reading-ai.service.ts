import { createHash } from 'node:crypto'
import type { ReadingAiExplainInput } from '../../../shared/types/domain'
import { aiAnalysisRepo } from '../../db/repositories/ai-analysis.repository'
import { readingRepo, type ReadingAiContext } from '../../db/repositories/reading.repository'
import { settingsRepo } from '../../db/repositories/settings.repository'
import { streamChat, type ChatMessage } from '../llm/openai.provider'
import {
  abortAgentRequest,
  registerAbortController,
  releaseAbortController,
  type AiStreamEvent
} from './agent-runtime'

export const READING_PROMPT_VERSION = {
  question: 'r-question-v1',
  longSentence: 'r-long-sentence-v1',
  clozeGrammar: 'r-cloze-grammar-v1'
} as const

function hashTextId(text: string): number {
  const hex = createHash('sha1').update(text).digest('hex').slice(0, 10)
  return Number.parseInt(hex, 16)
}

function getCacheKey(input: ReadingAiExplainInput): {
  targetType: string
  targetId: number
  promptVersion: string
} {
  if (input.mode === 'question' && input.questionId !== undefined) {
    return {
      targetType: 'reading_question',
      targetId: input.questionId,
      promptVersion: READING_PROMPT_VERSION.question
    }
  }
  if (input.mode === 'long_sentence') {
    const seed = `${input.paperId}:${input.passageId ?? 0}:${(input.selectedText ?? '').trim()}`
    return {
      targetType: 'reading_passage',
      targetId: hashTextId(seed),
      promptVersion: READING_PROMPT_VERSION.longSentence
    }
  }
  return {
    targetType: 'reading_passage',
    targetId: input.questionId ?? input.passageId ?? input.paperId,
    promptVersion: READING_PROMPT_VERSION.clozeGrammar
  }
}

function buildMessages(input: ReadingAiExplainInput, ctx: ReadingAiContext): ChatMessage[] {
  const passageText = ctx.passage.paragraphs
    .map((p) => (p.label ? `[${p.label}] ${p.textEn}` : p.textEn))
    .join('\n\n')
  const levelLabel = ctx.level === 'CET4' ? 'CET-4 四级' : 'CET-6 六级'

  if (input.mode === 'long_sentence') {
    const selected = (input.selectedText ?? '').trim()
    const system = `你是一位精通大学英语四六级（${levelLabel}）长难句句法分析与阅读理解的名师。
请对考生划选的阅读长难句进行**手术刀级语法拆解与意群顺译**，帮助基础薄弱学生一眼看懂句子主干。
请输出清晰的 Markdown：
### 1. 【一句话抓主干】
- 剥离所有修饰语，提取核心 **主语 + 谓语 + 宾语/表语**（附主干中文翻译）。
### 2. 【从句与修饰成分拆解】
- 逐层标出定语从句、状语从句、同位语、非谓语动词（doing/done/to do）或倒装/插入语的修饰对象与逻辑关系。
### 3. 【核心词汇与熟词僻义】
- 列出句中 3~5 个关键高阶词/短语：\`word\` /音标/ 本句语境义。
### 4. 【考场顺译示范】
- 给出符合汉语习惯的地道通顺译文。`

    const user = `【试卷】${ctx.paperTitle}（Section ${ctx.passage.sectionCode}）
【目标长难句】
${selected || passageText.slice(0, 600)}

【所属文章上下文节选】
${passageText.slice(0, 1800)}`

    return [
      { role: 'system', content: system },
      { role: 'user', content: user }
    ]
  }

  if (input.mode === 'cloze_grammar' || ctx.passage.sectionCode === 'A') {
    const bankLines = ctx.passage.wordBank.map((w) => `${w.label}) ${w.word}`).join('  ')
    const q = ctx.question
    const system = `你是一位精通${levelLabel}选词填空（Banked Cloze）的阅卷名师。
请教会考生如何用**「词性预判槽位 + 固定搭配 + 上下文逻辑」**秒杀选词填空。
请输出清晰 Markdown：
### 1. 【空格词性槽位诊断】
- 分析空格前后语法结构（冠词/介词/情态动词/副词修饰等），锁定空格必选词性（n./v.-ing/v.-ed/adj./adv.）。
### 2. 【候选词池筛选与同词性竞争对比】
- 从 A–O 15 个词中筛选出所有符合该词性的候选词，逐一对比语义与固定搭配，说明为何正确答案唯一契合、其余竞争词为何落选。
### 3. 【核心搭配与记忆点】
- 总结本题固定搭配或上下文复现/反义线索。`

    const user = `【试卷】${ctx.paperTitle} · Section A 选词填空
【15 选 10 词池】
${bankLines}

${q ? `【目标空格】第 ${q.qNo} 空 | 标准答案：${q.answerLabel}` : ''}

【完整文章】
${passageText}`

    return [
      { role: 'system', content: system },
      { role: 'user', content: user }
    ]
  }

  // 默认：question 深度解析（支持 Section B 长篇匹配 & Section C 仔细阅读）
  const q = ctx.question
  const optsBlock =
    q && q.options.length > 0
      ? q.options.map((o) => `${o.label}. ${o.content}`).join('\n')
      : '（本题为长篇信息匹配，需从上方段落中选出匹配陈述的段落标号）'

  const system = `你是一位精通大学英语四六级（${levelLabel}）阅读理解命题规律的资深名师。
请针对给定真题文章与题目，输出一份聚焦**「原文精准定位 + 同义替换拆解 + 干扰项排雷」**的高质量 Markdown 解析：
### 1. 【精准定位与线索句】
- 标明题目在原文中的对应段落与核心线索句（引用英文原句并附精准中文译文）。
### 2. 【同义替换对照表】
- 明确列出 **「原文表述 ↔ 正确选项/题干陈述」** 的同义改写、抽象概括或因果推论链条。
### 3. 【选项精译与干扰项剖析】
- ${ctx.passage.sectionCode === 'B' ? '说明为何其他看似出现原词的邻近段落属于“原词复现陷阱/未满足全部条件”。' : '逐一翻译 A/B/C/D 选项，精准点出其余 3 个干扰项的设错手法（无中生有、偷换概念、过度推断、因果倒置、张冠李戴等）。'}
### 4. 【核心阅读障碍词】
- 提取定位句与选项中的 3~5 个高频关键实词或短语（词性 + 语境释义）。`

  const user = `【试卷】${ctx.paperTitle} · Section ${ctx.passage.sectionCode}
${q ? `【题号】第 ${q.qNo} 题\n【题干】${q.stem}\n【选项】\n${optsBlock}\n【标准答案】${q.answerLabel}` : ''}

【阅读原文】
${passageText}`

  return [
    { role: 'system', content: system },
    { role: 'user', content: user }
  ]
}

export const readingAiService = {
  abort(requestId: string): void {
    abortAgentRequest(requestId)
  },

  getCached(input: ReadingAiExplainInput): string | null {
    const { model } = settingsRepo.getAiCredentials()
    const key = getCacheKey(input)
    return aiAnalysisRepo.find(key.targetType, key.targetId, key.promptVersion, model)
  },

  async runExplain(
    input: ReadingAiExplainInput,
    requestId: string,
    push: (event: AiStreamEvent) => void
  ): Promise<{ cached: boolean; content?: string }> {
    const key = getCacheKey(input)
    if (!input.forceRefresh) {
      const cached = this.getCached(input)
      if (cached) return { cached: true, content: cached }
    }

    const creds = settingsRepo.getAiCredentials()
    if (!creds.apiKey) {
      throw new Error('[NO_API_KEY] 未配置 API Key，请先点击右上角「模型与设置」填写凭证')
    }

    if (input.mode === 'long_sentence' && !(input.selectedText ?? '').trim()) {
      throw new Error('[VALIDATION] 请先在左侧阅读文章中划选或指定一句需要拆解的长难句')
    }

    const ctx = readingRepo.getAiContext(input.paperId, input.passageId, input.questionId)
    const messages = buildMessages(input, ctx)

    const controller = registerAbortController(requestId)

    try {
      let accumulated = ''
      await streamChat({
        baseUrl: creds.baseUrl,
        apiKey: creds.apiKey,
        model: creds.model,
        temperature: creds.temperature,
        messages,
        signal: controller.signal,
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
          key.targetType,
          key.targetId,
          key.promptVersion,
          creds.model,
          accumulated
        )
      }

      push({ type: 'done', requestId, ok: true })
      return { cached: false, content: accumulated }
    } catch (err) {
      if (!controller.signal.aborted) {
        const msg = err instanceof Error ? err.message : String(err)
        push({ type: 'done', requestId, ok: false, error: msg })
      }
      throw err
    } finally {
      releaseAbortController(requestId, controller)
    }
  }
}
