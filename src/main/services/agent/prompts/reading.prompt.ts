import type { ReadingAiExplainInput } from '../../../../shared/types/domain'
import type { ReadingAiContext } from '../../../db/repositories/reading.repository'
import type { ChatMessage } from '../../llm/openai.provider'
import { derivePromptVersion } from './version'

const LONG_SENTENCE_TEMPLATE = `你是一位精通大学英语四六级（{{LEVEL}}）长难句句法分析与阅读理解的名师。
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

const CLOZE_GRAMMAR_TEMPLATE = `你是一位精通{{LEVEL}}选词填空（Banked Cloze）的阅卷名师。
请教会考生如何用**「词性预判槽位 + 固定搭配 + 上下文逻辑」**秒杀选词填空。
请输出清晰 Markdown：
### 1. 【空格词性槽位诊断】
- 分析空格前后语法结构（冠词/介词/情态动词/副词修饰等），锁定空格必选词性（n./v.-ing/v.-ed/adj./adv.）。
### 2. 【候选词池筛选与同词性竞争对比】
- 从 A–O 15 个词中筛选出所有符合该词性的候选词，逐一对比语义与固定搭配，说明为何正确答案唯一契合、其余竞争词为何落选。
### 3. 【核心搭配与记忆点】
- 总结本题固定搭配或上下文复现/反义线索。`

const READING_QUESTION_TEMPLATE = `你是一位精通大学英语四六级（{{LEVEL}}）阅读理解命题规律的资深名师。
请针对给定真题文章与题目，输出一份聚焦**「原文精准定位 + 同义替换拆解 + 干扰项排雷」**的高质量 Markdown 解析：
### 1. 【精准定位与线索句】
- 标明题目在原文中的对应段落与核心线索句（引用英文原句并附精准中文译文）。
### 2. 【同义替换对照表】
- 明确列出 **「原文表述 ↔ 正确选项/题干陈述」** 的同义改写、抽象概括或因果推论链条。
### 3. 【选项精译与干扰项剖析】
- {{DISTRACTOR_RULE}} 若提供【考生误选】，请重点针对该误选项剖析设错诱因与排雷方法。
### 4. 【核心阅读障碍词】
- 提取定位句与选项中的 3~5 个高频关键实词或短语（词性 + 语境释义）。`

const READING_DISTRACTOR_RULE_MATCHING =
  '说明为何其他看似出现原词的邻近段落属于“原词复现陷阱/未满足全部条件”。'
const READING_DISTRACTOR_RULE_CHOICE =
  '逐一翻译 A/B/C/D 选项，精准点出其余 3 个干扰项的设错手法（无中生有、偷换概念、过度推断、因果倒置、张冠李戴等）。'

export const READING_PROMPT_VERSION = {
  question: derivePromptVersion(
    'r-question',
    READING_QUESTION_TEMPLATE,
    READING_DISTRACTOR_RULE_MATCHING,
    READING_DISTRACTOR_RULE_CHOICE
  ),
  longSentence: derivePromptVersion('r-long-sentence', LONG_SENTENCE_TEMPLATE),
  clozeGrammar: derivePromptVersion('r-cloze-grammar', CLOZE_GRAMMAR_TEMPLATE)
} as const

export function buildReadingMessages(
  input: ReadingAiExplainInput,
  ctx: ReadingAiContext
): ChatMessage[] {
  const passageText = ctx.passage.paragraphs
    .map((p) => (p.label ? `[${p.label}] ${p.textEn}` : p.textEn))
    .join('\n\n')
  const levelLabel = ctx.level === 'CET4' ? 'CET-4 四级' : 'CET-6 六级'
  const selectedNorm = input.selectedLabel?.trim().toUpperCase() || ''

  if (input.mode === 'long_sentence') {
    const selected = (input.selectedText ?? '').trim()
    const system = LONG_SENTENCE_TEMPLATE.replace('{{LEVEL}}', levelLabel)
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
    const system = CLOZE_GRAMMAR_TEMPLATE.replace('{{LEVEL}}', levelLabel)
    const wrongLine =
      q && selectedNorm && selectedNorm !== q.answerLabel.trim().toUpperCase()
        ? ` | 考生误选：${selectedNorm}`
        : ''

    const user = `【试卷】${ctx.paperTitle} · Section A 选词填空
【15 选 10 词池】
${bankLines}

${q ? `【目标空格】第 ${q.qNo} 空 | 标准答案：${q.answerLabel}${wrongLine}` : ''}

【完整文章】
${passageText}`

    return [
      { role: 'system', content: system },
      { role: 'user', content: user }
    ]
  }

  const q = ctx.question
  const optsBlock =
    q && q.options.length > 0
      ? q.options.map((o) => `${o.label}. ${o.content}`).join('\n')
      : '（本题为长篇信息匹配，需从上方段落中选出匹配陈述的段落标号）'

  const distractorRule =
    ctx.passage.sectionCode === 'B'
      ? READING_DISTRACTOR_RULE_MATCHING
      : READING_DISTRACTOR_RULE_CHOICE

  const system = READING_QUESTION_TEMPLATE.replace('{{LEVEL}}', levelLabel).replace(
    '{{DISTRACTOR_RULE}}',
    distractorRule
  )

  const selectedLine =
    q && selectedNorm && selectedNorm !== q.answerLabel.trim().toUpperCase()
      ? `\n【考生误选】${selectedNorm}（请重点解释为何易误选 ${selectedNorm} 而不选 ${q.answerLabel}）`
      : q && selectedNorm
        ? `\n【考生选择】${selectedNorm}`
        : ''

  const user = `【试卷】${ctx.paperTitle} · Section ${ctx.passage.sectionCode}
${q ? `【题号】第 ${q.qNo} 题\n【题干】${q.stem}\n【选项】\n${optsBlock}\n【标准答案】${q.answerLabel}${selectedLine}` : ''}

【阅读原文】
${passageText}`

  return [
    { role: 'system', content: system },
    { role: 'user', content: user }
  ]
}
