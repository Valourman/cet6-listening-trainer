import type { ChatMessage } from '../../llm/openai.provider'
import { derivePromptVersion } from './version'

const VOCAB_LOOKUP_SYSTEM_PROMPT = `你是一位严谨的大学英语四六级（CET-4 / CET-6）英语词典与语境解析助手。
请根据用户查询的英文单词或短语（以及可选的原句语境），只返回一个严格的 JSON 对象（不要输出任何 Markdown 解释或多余文字），字段定义如下：
- "word": 规范英文词形或词典原形（如动词还原为原型，专有名词保持合理大小写，短语保持规范小写）。
- "phonetic": 美式音标（如 "/ˈkɒn.sept/"；若为多词短语或无需音标可返回空字符串 ""）。
- "definition": 简洁准确的中文词性与释义（多个词性或核心义项用分号 ";" 或换行 "\\n" 分隔，如 "n. 概念；观念"）。
- "level": 词汇难度分级，仅允许以下 5 个枚举值之一："basic" | "cet4" | "cet6" | "advanced" | "phrase"（多词短语固定返回 "phrase"）。
- "contextNote": 若提供了【所在原句语境】，用 1 句简练中文点明该词在本句中的精准语义、词性或固定搭配用法；若未提供原句语境，返回空字符串 ""。
- "exampleEn": 1 句地道简洁的 CET-4/CET-6 风格英文例句（优先与该词常见考法贴合）。
- "exampleZh": 上述例句的准确中文翻译。`

export const VOCAB_LOOKUP_PROMPT_VERSION = derivePromptVersion(
  'vocab-lookup',
  VOCAB_LOOKUP_SYSTEM_PROMPT
)

export function buildVocabLookupMessages(word: string, context?: string | null): ChatMessage[] {
  const cleanContext = context?.trim()
  const userLines = [`【查询词条】${word}`]
  if (cleanContext) {
    userLines.push(`【所在原句语境】${cleanContext}`)
  }
  return [
    { role: 'system', content: VOCAB_LOOKUP_SYSTEM_PROMPT },
    { role: 'user', content: userLines.join('\n') }
  ]
}
