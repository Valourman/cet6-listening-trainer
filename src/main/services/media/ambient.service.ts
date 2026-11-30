import { existsSync, readdirSync, realpathSync, statSync } from 'node:fs'
import { basename, extname, resolve, sep } from 'node:path'
import { buildAudioUrl } from '../../../shared/audio-url'
import type { AmbientListResult, AmbientTrack } from '../../../shared/types/domain'
import { getAmbientRoots, getUserAmbientDir } from '../../utils/paths'

const AMBIENT_EXTENSIONS = new Set(['.opus', '.mp3', '.m4a', '.ogg', '.wav'])

const BUILTIN_TRACK_NAMES: Record<string, string> = {
  '01-pink-noise': '柔和粉噪',
  '02-light-rain': '窗外细雨',
  '03-study-room': '自习室底噪',
  '04-exam-hall': '考场环境声'
}

function isInside(root: string, target: string): boolean {
  const normalize = (p: string): string => (process.platform === 'win32' ? p.toLowerCase() : p)
  const r = normalize(root.endsWith(sep) ? root.slice(0, -1) : root)
  const t = normalize(target)
  return t === r || t.startsWith(r + sep)
}

function scanAmbientDir(dir: string, isCustom: boolean): AmbientTrack[] {
  if (!existsSync(dir)) return []

  let realRoot: string
  try {
    realRoot = realpathSync(dir)
  } catch {
    return []
  }

  let entries
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch {
    return []
  }

  const tracks: AmbientTrack[] = []
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue
    if (entry.isDirectory()) continue

    const ext = extname(entry.name).toLowerCase()
    if (!AMBIENT_EXTENSIONS.has(ext)) continue

    const fullPath = resolve(dir, entry.name)
    let realFile: string
    try {
      realFile = realpathSync(fullPath)
      if (!isInside(realRoot, realFile)) continue
      if (!statSync(realFile).isFile()) continue
    } catch {
      continue
    }

    const id = basename(entry.name, extname(entry.name))
    if (!id) continue

    tracks.push({
      id,
      name: BUILTIN_TRACK_NAMES[id] ?? id,
      fileName: entry.name,
      isCustom,
      audioUrl: buildAudioUrl(fullPath)
    })
  }

  return tracks
}

export interface ListAmbientOptions {
  builtinRoots?: string[]
  userRoot?: string
}

export function listAmbientTracks(options?: ListAmbientOptions): AmbientListResult {
  const userDir = options?.userRoot ?? getUserAmbientDir()
  const resolvedUserDir = resolve(userDir)
  const builtinRoots =
    options?.builtinRoots ??
    getAmbientRoots().filter((root) => resolve(root) !== resolvedUserDir)

  const builtinMap = new Map<string, AmbientTrack>()
  for (const root of builtinRoots) {
    for (const track of scanAmbientDir(root, false)) {
      if (!builtinMap.has(track.id)) {
        builtinMap.set(track.id, track)
      }
    }
  }

  const builtinTracks = Array.from(builtinMap.values()).sort((a, b) =>
    a.id.localeCompare(b.id, 'en')
  )
  const customOnly: AmbientTrack[] = []

  for (const customTrack of scanAmbientDir(userDir, true)) {
    const idx = builtinTracks.findIndex((item) => item.id === customTrack.id)
    if (idx >= 0) {
      builtinTracks[idx] = {
        ...builtinTracks[idx],
        fileName: customTrack.fileName,
        isCustom: true,
        audioUrl: customTrack.audioUrl
      }
    } else {
      customOnly.push(customTrack)
    }
  }

  customOnly.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))

  return {
    tracks: [...builtinTracks, ...customOnly],
    userDir
  }
}

export const ambientService = {
  listTracks: (options?: ListAmbientOptions): AmbientListResult => listAmbientTracks(options)
}
