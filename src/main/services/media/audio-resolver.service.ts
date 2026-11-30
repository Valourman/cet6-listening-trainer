import { buildAudioUrl } from '../../../shared/audio-url'
import type { DrillComposeResult, PaperDetail } from '../../../shared/types/domain'
import type { ListeningWrongBookItem } from '../../../shared/types/wrongbook'
import { resolveAssetFile } from '../../utils/paths'

export interface AudioSourceLocation {
  filePath: string
  level: string
}

export function resolveAudioUrl(
  filePath: string | null | undefined,
  level?: string | null
): string | null {
  if (!filePath) return null
  try {
    const resolved = resolveAssetFile(filePath, level)
    return resolved ? buildAudioUrl(resolved) : null
  } catch {
    return null
  }
}

export function hydratePaperDetailAudio(
  detail: PaperDetail,
  sourceMap: Map<number, AudioSourceLocation>
): PaperDetail {
  if (!detail.audio) return detail
  const src = sourceMap.get(detail.paper.id)
  return {
    ...detail,
    audio: {
      ...detail.audio,
      audioUrl: src ? resolveAudioUrl(src.filePath, src.level) : null
    }
  }
}

export function hydrateDrillComposeAudio(
  result: DrillComposeResult,
  sourceMap: Map<number, AudioSourceLocation>
): DrillComposeResult {
  if (result.items.length === 0) return result
  return {
    ...result,
    items: result.items.map((item) => {
      const src = sourceMap.get(item.paperId)
      return {
        ...item,
        audioUrl: src ? resolveAudioUrl(src.filePath, src.level) : item.audioUrl
      }
    })
  }
}

export function hydrateWrongBookAudio(
  items: ListeningWrongBookItem[],
  sourceMap: Map<number, AudioSourceLocation>
): ListeningWrongBookItem[] {
  if (items.length === 0) return items
  return items.map((item) => {
    if (item.paperId === undefined) return item
    const src = sourceMap.get(item.paperId)
    return {
      ...item,
      audioUrl: src ? resolveAudioUrl(src.filePath, src.level) : item.audioUrl
    }
  })
}
