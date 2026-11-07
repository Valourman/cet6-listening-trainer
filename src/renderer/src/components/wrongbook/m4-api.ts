import type { MasteredLevel } from '@shared/types/domain'

/** wrongbook:update 的 patch 形状，与 preload 契约一致，供卡片/复习/页面共用。 */
export interface WrongBookPatch {
  mastered?: MasteredLevel
  note?: string | null
  tags?: string[]
}
