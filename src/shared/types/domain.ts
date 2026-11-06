/** 主进程 / 渲染进程共享的领域类型。字段命名与数据库列保持一一对应。 */

export type SectionCode = 'A' | 'B' | 'C'

/** Section A 长对话 / Section B 听力篇章 / Section C 讲座讲话 */
export type QuestionType = 'long_conversation' | 'passage' | 'lecture'

export type AttemptMode = 'mock' | 'practice' | 'review'

export interface PaperSummary {
  id: number
  year: number
  month: number
  setNo: number
  title: string
  questionCount: number
  durationMs: number | null
  /** 该卷最近一次作答得分（0-248.5），未做过为 null */
  lastScore: number | null
}

export interface AppHealth {
  ok: boolean
  appVersion: string
  electronVersion: string
  nodeVersion: string
  platform: NodeJS.Platform
  /** SQLite 是否已初始化并可查询 */
  dbReady: boolean
  /** 数据库内已有试卷数量 */
  paperCount: number
  /** 素材根目录绝对路径 */
  assetsRoot: string
  /** 素材根目录是否存在 */
  assetsRootExists: boolean
  timestamp: string
}
