import type { MasteredLevel, QuestionType, SectionCode } from '../../../shared/types/domain'

/**
 * 校验并转换数据库中的 section 字符串
 */
export function toSection(raw: string): SectionCode {
  if (raw === 'A' || raw === 'B' || raw === 'C') return raw
  throw new Error(`[DB] 非法 section 值：${raw}`)
}

/**
 * 校验并转换数据库中的题目类型，支持 CET-4 news 及 CET-6 各题型
 */
export function toQuestionType(raw: string): QuestionType {
  if (raw === 'news' || raw === 'long_conversation' || raw === 'passage' || raw === 'lecture') {
    return raw
  }
  throw new Error(`[DB] 非法 type 值：${raw}`)
}

/**
 * 归一化错题掌握度
 */
export function toMastered(raw: number): MasteredLevel {
  if (raw === 1 || raw === 2) return raw
  return 0
}

/**
 * 解析 tags 存储字段，防空与容错
 */
export function parseTags(raw: string | null): string[] {
  if (!raw) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter((t): t is string => typeof t === 'string' && t.length > 0)
  } catch {
    return []
  }
}
