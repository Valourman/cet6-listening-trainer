/**
 * 听力原文说话人角色与男女声音解析工具
 */

export type SpeakerRole = 'male' | 'female' | 'narrator' | 'other'

export interface ResolvedSpeaker {
  role: SpeakerRole
  label: string
}

export interface SpeakerResolutionResult {
  speaker: ResolvedSpeaker | null
  cleanText: string
}

/** 匹配行首常见的说话人前缀，例如 "M: ", "W: ", "Woman: ", "Narrator: " */
const PREFIX_REGEX = /^(M|W|Man|Woman|Narrator|A|B)\s*[:：]\s*(.*)$/i

/**
 * 将原始 speaker 字符串或从文本前缀提取的标识符归一化为具体的男女声角色与展示标签
 */
export function normalizeSpeakerRole(raw: string | null | undefined): ResolvedSpeaker | null {
  if (!raw) return null
  const trimmed = raw.trim()
  if (!trimmed) return null

  const upper = trimmed.toUpperCase()

  if (
    upper === 'M' ||
    upper === 'MAN' ||
    upper === 'MALE' ||
    trimmed === '男' ||
    trimmed === '男声'
  ) {
    return { role: 'male', label: '男声' }
  }

  if (
    upper === 'W' ||
    upper === 'WOMAN' ||
    upper === 'FEMALE' ||
    trimmed === '女' ||
    trimmed === '女声'
  ) {
    return { role: 'female', label: '女声' }
  }

  if (upper === 'NARRATOR' || trimmed === '旁白') {
    return { role: 'narrator', label: '旁白' }
  }

  if (upper === 'A') {
    return { role: 'other', label: '说话人 A' }
  }

  if (upper === 'B') {
    return { role: 'other', label: '说话人 B' }
  }

  return { role: 'other', label: trimmed }
}

/**
 * 综合解析听力原文行的说话人与正文：
 * 1. 优先使用元数据中传入的 speaker 字段；
 * 2. 若 speaker 为空，尝试从 textEn 开头解析提取 "M: "、"W: " 等前缀；
 * 3. 自动去除 textEn 开头残留的角色前缀，避免界面上出现 "男声 M: Hello" 这类重复前缀。
 */
export function resolveSpeaker(
  rawSpeaker: string | null | undefined,
  textEn: string
): SpeakerResolutionResult {
  const match = PREFIX_REGEX.exec(textEn.trim())

  let resolved = normalizeSpeakerRole(rawSpeaker)
  let cleanText = textEn

  if (match) {
    // 文本开头带有明确的前缀（如 "M: ..." 或 "W: ..."）
    if (!resolved) {
      resolved = normalizeSpeakerRole(match[1])
    }
    // 清洗掉文本开头的角色标记，保留干净正文
    cleanText = match[2]
  }

  return {
    speaker: resolved,
    cleanText
  }
}
