import type { SectionCode } from '../../../../shared/types/domain'
import type { ChatMessage } from '../../llm/openai.provider'
import { derivePromptVersion } from './version'

const EXPLAIN_QUESTION_TEMPLATE = `你是一位精通大学英语{{LEVEL}}听力教学的权威名师。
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
逐一剖析其他未被选中的 3 个干扰项，指出其设错陷阱（如：原词干扰、张冠李戴、未提及、概念偷换、反向矛盾等）。若提供【考生误选】，请重点对比误选项与正确答案的辨析盲区。

### 4. 【精听与发音难点】
- 提取线索句中 1~2 个关键听力词汇/短语（音标 + 语境释义）。
- 若存在连读（Liaison）、弱读（Weak form）、失爆或同化现象，做出简要发音提醒。`

const ANALYZE_TRANSCRIPT_TEMPLATE = `你是一位大学英语（{{LEVEL}}）听力语音与语言学专家。
请对给定的听力原文进行语言学与听力技巧分析：
1. **【核心高频考点词与短语】**：提取 5-8 个核心词汇/习语及其在文中的具体含义。
2. **【重点长难句语法剖析】**：选取 2-3 个对听力理解有挑战的句子，拆解句子结构。
3. **【听力语音障碍突破】**：重点标注连读（Linking）、失爆（Incomplete plosion）、弱读（Weak forms）或同化现象。
格式规范、清晰易读，使用 Markdown 格式输出。`

const PREVIEW_OPTIONS_TEMPLATE = `你是一位精通大学英语{{LEVEL}}听力的名师。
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

export const LISTENING_PROMPT_VERSION = {
  explainQuestion: derivePromptVersion('q-explain', EXPLAIN_QUESTION_TEMPLATE),
  analyzeTranscript: derivePromptVersion('t-analyze', ANALYZE_TRANSCRIPT_TEMPLATE),
  previewOptions: derivePromptVersion('opt-preview', PREVIEW_OPTIONS_TEMPLATE)
} as const

export function buildExplainQuestionMessages(params: {
  levelLabel: string
  paperTitle: string
  qNo: number
  section: SectionCode
  stem: string | null
  optionsText: string
  answerLabel: string
  selectedLabel?: string | null
  wrongNote?: string | null
  transcriptText: string
}): ChatMessage[] {
  const systemPrompt = EXPLAIN_QUESTION_TEMPLATE.replace('{{LEVEL}}', params.levelLabel)
  const wrongNoteLine = params.wrongNote?.trim()
    ? `\n【考生备注】${params.wrongNote.trim()}`
    : ''
  const selectedNorm = params.selectedLabel?.trim().toUpperCase() || ''
  const selectedLine =
    selectedNorm && selectedNorm !== params.answerLabel.trim().toUpperCase()
      ? `\n【考生误选】${selectedNorm}（请重点剖析为何易误选 ${selectedNorm} 以及它与正确答案 ${params.answerLabel} 的本质差异）`
      : selectedNorm
        ? `\n【考生选择】${selectedNorm}`
        : ''

  const userPrompt = `【试卷】${params.paperTitle}（${params.levelLabel}）
【题目编号】第 ${params.qNo} 题（Section ${params.section}）
【题干】${params.stem || '（无印制题干，题干随音频提问）'}
【选项】
${params.optionsText}
【标准答案】${params.answerLabel}${selectedLine}${wrongNoteLine}

【关联听力原文片段】
${params.transcriptText || '（暂无对应听力文本）'}`

  return [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt }
  ]
}

export function buildAnalyzeTranscriptMessages(params: {
  levelLabel: string
  paperTitle: string
  section: SectionCode
  script: string
}): ChatMessage[] {
  const systemPrompt = ANALYZE_TRANSCRIPT_TEMPLATE.replace('{{LEVEL}}', params.levelLabel)
  const userPrompt = `【试卷】${params.paperTitle}（${params.levelLabel}）· Section ${params.section}
【听力原文】
${params.script}`

  return [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt }
  ]
}

export function buildPreviewOptionsMessages(params: {
  levelLabel: string
  paperTitle: string
  levelCode: string
  section: SectionCode
  blocks: string[]
}): ChatMessage[] {
  const systemPrompt = PREVIEW_OPTIONS_TEMPLATE.replace('{{LEVEL}}', params.levelLabel)
  const userPrompt = `【试卷】${params.paperTitle}（${params.levelCode}）· Section ${params.section}
【题目选项列表】
${params.blocks.join('\n\n')}`

  return [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt }
  ]
}
