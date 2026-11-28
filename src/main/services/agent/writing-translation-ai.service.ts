import { aiAnalysisRepo } from '../../db/repositories/ai-analysis.repository'
import { settingsRepo } from '../../db/repositories/settings.repository'
import { wtSubmissionRepo } from '../../db/repositories/writing-translation.repository'
import { streamChat, type ChatMessage } from '../llm/openai.provider'
import { getWtSetById } from '../writing-translation/dataset.service'
import {
  abortAgentRequest,
  registerAbortController,
  releaseAbortController,
  type AiStreamEvent
} from './agent-runtime'
import type {
  WtAiCoachInput,
  WtSetDetail,
  WtTaskType
} from '../../../shared/types/domain'

export const WT_PROMPT_VERSION = {
  outlineWriting: 'wt-outline-w-v1',
  outlineTranslation: 'wt-outline-t-v1'
} as const

/** 将 `2025-12-1` 或 `cet4-2025-12-1` + 任务类型转为稳定唯一正整数，用于 ai_analyses 缓存键 */
export function toOutlineCacheTargetId(setKey: string, taskType: WtTaskType): number {
  const isCet4 = setKey.startsWith('cet4-')
  const cleanKey = isCet4 ? setKey.slice(5) : setKey
  const parts = cleanKey.split('-').map((n) => Number(n) || 0)
  const y = parts[0] ?? 0
  const m = parts[1] ?? 0
  const s = parts[2] ?? 0
  const t = taskType === 'writing' ? 1 : 2
  const levelOffset = isCet4 ? 100000000 : 0
  return levelOffset + y * 10000 + m * 100 + s * 10 + t
}

function getLevelMeta(set: WtSetDetail): {
  code: 'CET-4' | 'CET-6'
  name: string
  wordRange: string
  goldenRange: string
  polishTarget: string
} {
  const isCet4 = set.level === 'CET4' || set.id.startsWith('cet4-')
  return isCet4
    ? {
        code: 'CET-4',
        name: '大学英语四级（CET-4）',
        wordRange: '120–180 词',
        goldenRange: '135–165 词',
        polishTarget: '150 词左右'
      }
    : {
        code: 'CET-6',
        name: '大学英语六级（CET-6）',
        wordRange: '150–200 词',
        goldenRange: '165–185 词',
        polishTarget: '170 词左右'
      }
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

function buildWritingOutlineMessages(set: WtSetDetail): ChatMessage[] {
  const lv = getLevelMeta(set)
  const hasOpening = Boolean(set.writing.openingSentence?.trim())
  const openingRule = hasOpening
    ? `明确提示**必须原样照抄指定首句**与 **${lv.wordRange}（黄金 ${lv.goldenRange}）** 篇幅控制。`
    : `明确提示题目核心立意方向与 **${lv.wordRange}（黄金 ${lv.goldenRange}）** 篇幅控制。`
  const system = `你是一位经验丰富的${lv.name}写作阅卷组名师。
你的任务是根据真题题面与命题要求，在考生下笔前提供“审题立意与高分提纲”指导（不要直接替考生背诵全文，而要教他们怎么写、用什么高级表达）。
请严格输出清晰的 Markdown：
### 1. 【审题破题与硬性约束】
- 点出题目核心关键词、写作视角（议论文/书信/图画/个人经历/社会现象）。
- ${openingRule}
### 2. 【三段式行文蓝图】
- **第 1 段（引入立论）**：${hasOpening ? '如何顺接给定首句并亮明立场' : '如何破题引入背景并亮明立场'}（附 1~2 个可用句架）。
- **第 2 段（深度论证）**：给出 2 个最稳妥的论证切入点（或具体事例思路），附带逻辑过渡模板。
- **第 3 段（总结升华）**：如何换词重申与升华收尾。
### 3. 【高分亮点词块储备】
- 精选 6~8 个贴合本题的高分动词短语、高级形容词替换与地道搭配（附中文释义）。
### 4. 【常见跑题与低分避坑】
- 列出 2~3 个考生在本题最容易踩的坑（如偏离题旨、空泛议论、中式英语）。`

  const user = `【考试套卷】${set.title}
【命题方向】${set.writing.topicSummary}
【官方题面 Directions】
${set.writing.directions}
${set.writing.openingSentence ? `【指定给定首句】${set.writing.openingSentence}` : ''}`

  return [
    { role: 'system', content: system },
    { role: 'user', content: user }
  ]
}

function buildTranslationOutlineMessages(set: WtSetDetail): ChatMessage[] {
  const lv = getLevelMeta(set)
  const system = `你是一位精通${lv.name}段落汉译英阅卷与教学的资深名师。
请结合「定主干、做降级、调时态」破题三步法，为考生梳理翻译切入思路（不要直接给出整段全译文替代思考，而是教会如何拆解和表达）。
请严格输出清晰的 Markdown：
### 1. 【语体基调与全篇时态】
- 判断段落属于文化/科技/民生/历史哪类语体，明确主时态（一般现在/一般过去/现在完成）及需要切换时态的句子提示。
### 2. 【核心专有名词与统一译法】
- 列出文中 6~10 个关键文化词、科技词或高频动词搭配的标准译法（避免同词多译或中式直译）。
### 3. 【长句拆分与降级策略】
- 挑选文中 2~3 个最容易写成长流水句的中文长句，点明主语选择（原主语/转被动/无灵主语）及从句/分词降级位置。
### 4. 【句间衔接提示】
- 说明如何在译文中自然嵌入代词回指或逻辑过渡词，使译文符合英文形合习惯。`

  const user = `【考试套卷】${set.title}
【翻译专题】${set.translation.category} · ${set.translation.topicSummary}
【中文原文】
${set.translation.sourceCn}`

  return [
    { role: 'system', content: system },
    { role: 'user', content: user }
  ]
}

function buildWritingGradeMessages(set: WtSetDetail, userText: string): ChatMessage[] {
  const lv = getLevelMeta(set)
  const wordCount = userText.trim() ? userText.trim().split(/\s+/).length : 0
  const openingItem = set.writing.openingSentence
    ? `- **首句照抄**：核对是否完整逐字照抄了题目给定的首句。\n`
    : ''
  const system = `你是一位严格又温和的${lv.name}写作阅卷名师。
请对照官方 Directions 与 15 分制（折合 106.5 分制）评分标准，对考生习作进行逐句精批。
**第一行必须严格按以下格式输出估算总分**（数字保留一位小数，106.5 为满分，例如 12/15 对应 85.2）：
【估算分：85.2 / 106.5（原始档位：12/15）】

随后按以下结构输出 Markdown：
### 1. 【硬性指标核验】
${openingItem}- **词数控制**：结合考生当前词数（${wordCount} 词）对照 ${lv.wordRange} 要求评价。
- **审题与结构**：评价三段式布局、扣题度与论证充实度。
### 2. 【逐句红笔批改】
对存在语法错误、搭配不当、中式英语或逻辑跳跃的句子逐条列出：
- **原句**：...
- **修改**：...
- **病因与建议**：...
（若句子正确但平庸，也挑出 2~3 句给出地道升级方案）
### 3. 【词汇与句式升格清单】
- 给出 4~6 组「原稿平庸表达 → 高分替换」对照。
### 4. 【基于原稿的高分润色版】
- 保留考生原本的核心观点与事例，重写一版语言地道、句式丰富的 ${lv.polishTarget}示范稿。`

  const user = `【考试套卷】${set.title}
【官方题面 Directions】
${set.writing.directions}
${set.writing.openingSentence ? `【要求照抄首句】${set.writing.openingSentence}` : ''}

【考生作文（约 ${wordCount} 词）】
${userText}

【官方高分参考范文（仅作评分尺度对齐，润色需基于考生原稿）】
${set.writing.essay}`

  return [
    { role: 'system', content: system },
    { role: 'user', content: user }
  ]
}

function buildTranslationGradeMessages(set: WtSetDetail, userText: string): ChatMessage[] {
  const lv = getLevelMeta(set)
  const system = `你是一位${lv.name}段落翻译阅卷组名师。
请对照中文原文与官方参考译文，依据 15 分制（折合 106.5 分制）评分维度（语义完整准确、语法时态正确、句式形合地道、专有名词规范）逐句批改考生的译文。
**第一行必须严格按以下格式输出估算总分**（数字保留一位小数，106.5 为满分，例如 11.5/15 对应 81.7）：
【估算分：81.7 / 106.5（原始档位：11.5/15）】

随后按以下结构输出 Markdown：
### 1. 【整体评分诊断】
- **信（准确度/漏译错译）**、**达（语法/时态/主谓一致）**、**雅（形合降级/专有名词）** 三维简评。
### 2. 【逐句对比精批】
对照中文原文的每一句，指出考生译文中的错译、漏译、时态误用、Chinglish 或流水句问题：
- **中文原句** → **你的译文** → **红笔修正与解析**
### 3. 【关键得分词块核对】
- 对比考生译文与参考译文的核心短语/专有名词处理差异，给出必背高分表达。
### 4. 【优化版个人译文】
- 在尽量保留考生句意结构的基础上，给出修正语病与升级句式后的流畅版本。`

  const user = `【考试套卷】${set.title}
【翻译专题】${set.translation.category} · ${set.translation.topicSummary}
【中文原文】
${set.translation.sourceCn}

【考生译文】
${userText}

【权威参考译文（仅作尺度参考）】
${set.translation.transEn}`

  return [
    { role: 'system', content: system },
    { role: 'user', content: user }
  ]
}

function buildPolishMessages(set: WtSetDetail, taskType: WtTaskType, userText: string): ChatMessage[] {
  const lv = getLevelMeta(set)
  const system = `你是一位擅长语言升格的${lv.name}名师。
考生已经写出了一份初稿，现在希望在不改变自己原本观点的前提下，专项提升**词汇丰富度**和**句式高级感**（冲击高分档位）。
请输出结构清晰的 Markdown：
### 1. 【平庸词高分替换表】
列出 5~8 组从考生文本中提取的低阶词汇/重复词及其高分替代词与搭配：
| 原文表达 | 升格表达 | 中文释义与语境说明 |
| :--- | :--- | :--- |
### 2. 【简单句 → 复合句/非谓语重构示范】
挑选考生文本中最平淡或偏流水句的 3~4 处，示范如何使用倒装、强调句、定语从句、分词伴随或介词降级进行句式升格（对比「原句 vs 升格句」）。
### 3. 【即插即用衔接句架】
给出 2~3 条适合本篇段首/段中/段尾直接嵌入的逻辑衔接金句。
### 4. 【终极升格示范全文】
输出整篇升格润色后的完整英文，并简述 3 点核心提升之处。`

  const contextBlock =
    taskType === 'writing'
      ? `【题目类型】${lv.code} 写作（${set.title}）\n【Directions】\n${set.writing.directions}`
      : `【题目类型】${lv.code} 段落翻译（${set.title}）\n【中文原文】\n${set.translation.sourceCn}`

  return [
    { role: 'system', content: system },
    {
      role: 'user',
      content: `${contextBlock}\n\n【考生当前草稿】\n${userText}`
    }
  ]
}

function buildChatMessages(
  set: WtSetDetail,
  taskType: WtTaskType,
  userText: string | undefined,
  question: string,
  history: { role: 'user' | 'assistant'; content: string }[] | undefined
): ChatMessage[] {
  const lv = getLevelMeta(set)
  const contextHeader =
    taskType === 'writing'
      ? `当前练习套卷：${set.title}（写作）\nDirections：${set.writing.directions}\n高分范文：\n${set.writing.essay}`
      : `当前练习套卷：${set.title}（翻译 · ${set.translation.category}）\n中文原文：${set.translation.sourceCn}\n参考译文：\n${set.translation.transEn}`

  const draftPart = userText?.trim()
    ? `\n\n考生当前作答草稿：\n${userText.trim()}`
    : '\n\n（考生尚未填写草稿）'

  const system = `你是一位耐心、专业的${lv.name}写作与翻译私教。
你非常熟悉当前考题内容与评分标准。请针对考生的提问给出直接、精准、有可操作性的解答，必要时提供地道英文例句和中文说明（Markdown 格式）。

${contextHeader}${draftPart}`

  const recentHistory = (history ?? []).slice(-8).map((turn) => ({
    role: turn.role,
    content: turn.content
  }))

  return [
    { role: 'system', content: system },
    ...recentHistory,
    { role: 'user', content: question }
  ]
}

export const wtAiService = {
  abort(requestId: string): void {
    abortAgentRequest(requestId)
  },

  getCachedOutline(setKey: string, taskType: WtTaskType): string | null {
    const { model } = settingsRepo.getAiCredentials()
    const targetId = toOutlineCacheTargetId(setKey, taskType)
    const promptVersion =
      taskType === 'writing'
        ? WT_PROMPT_VERSION.outlineWriting
        : WT_PROMPT_VERSION.outlineTranslation
    return aiAnalysisRepo.find('wt_outline', targetId, promptVersion, model)
  },

  async runCoach(
    input: WtAiCoachInput,
    requestId: string,
    push: (event: AiStreamEvent) => void
  ): Promise<{ cached: boolean; content?: string }> {
    const set = getWtSetById(input.setKey)
    if (!set) {
      throw new Error(`[NOT_FOUND] 未找到真题套卷 ${input.setKey}`)
    }

    const credentials = settingsRepo.getAiCredentials()
    if (!credentials.apiKey) {
      throw new Error('[NOT_CONFIGURED] 未配置 API Key，请先点击右上角设置进行配置')
    }

    const { model, baseUrl, apiKey, temperature } = credentials

    // 1. outline 模式支持命中缓存（非强制刷新时）
    if (input.mode === 'outline' && !input.forceRefresh) {
      const cached = this.getCachedOutline(input.setKey, input.taskType)
      if (cached) {
        return { cached: true, content: cached }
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

    const controller = registerAbortController(requestId)

    try {
      let accumulated = ''
      await streamChat({
        baseUrl,
        apiKey,
        model,
        messages,
        temperature,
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
        if (input.mode === 'outline') {
          const targetId = toOutlineCacheTargetId(input.setKey, input.taskType)
          const promptVersion =
            input.taskType === 'writing'
              ? WT_PROMPT_VERSION.outlineWriting
              : WT_PROMPT_VERSION.outlineTranslation
          aiAnalysisRepo.save('wt_outline', targetId, promptVersion, model, accumulated)
        } else if (input.mode === 'grade' && input.submissionId !== undefined) {
          const score = extractEstimatedScore(accumulated)
          wtSubmissionRepo.saveAiFeedback(input.submissionId, accumulated, score, model)
        }
      }

      push({ type: 'done', requestId, ok: true })
      return { cached: false, content: accumulated }
    } catch (err: unknown) {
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
