import {
  QUESTION_TYPE_TITLES,
  type QuestionType,
  type SectionCode,
  type WrongBookItem
} from '@shared/types/domain'

const YEAR_REGEX = /(\d{4})/

/** 从试卷标题中纯前端提取 4 位年份，例如「2024年6月 第1套」→ '2024' */
export function extractYearFromTitle(paperTitle: string): string | null {
  const m = YEAR_REGEX.exec(paperTitle)
  return m ? m[1] : null
}

/** 从试卷标题派生考试级别标识（默认 CET-6） */
export function derivePaperLevel(paperTitle: string): 'CET-4' | 'CET-6' {
  const upper = paperTitle.toUpperCase()
  if (upper.includes('CET-4') || upper.includes('CET4') || paperTitle.includes('四级')) {
    return 'CET-4'
  }
  return 'CET-6'
}

/** 基于 (paperTitle, section) 纯前端确定性派生题型码 */
export function deriveQuestionType(paperTitle: string, section: SectionCode): QuestionType {
  const level = derivePaperLevel(paperTitle)
  if (level === 'CET-4') {
    if (section === 'A') return 'news'
    if (section === 'B') return 'long_conversation'
    return 'passage'
  }
  if (section === 'A') return 'long_conversation'
  if (section === 'B') return 'passage'
  return 'lecture'
}

export function deriveWrongItemMeta(item: Pick<WrongBookItem, 'paperTitle' | 'section'>): {
  year: string | null
  level: 'CET-4' | 'CET-6'
  questionType: QuestionType
  typeLabel: string
} {
  const year = extractYearFromTitle(item.paperTitle)
  const level = derivePaperLevel(item.paperTitle)
  const questionType = deriveQuestionType(item.paperTitle, item.section)
  return {
    year,
    level,
    questionType,
    typeLabel: QUESTION_TYPE_TITLES[questionType]
  }
}
