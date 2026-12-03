import { createHash } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync
} from 'node:fs'
import { readdir, stat, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { buildAudioUrl } from '../../../shared/audio-url'
import type {
  PronounceAccent,
  PronounceCacheStats,
  PronounceResolveResult
} from '../../../shared/types/domain'
import { getPronunciationCacheDir } from '../../utils/paths'

const MAX_TEXT_LENGTH = 200
const MIN_AUDIO_BYTES = 512
const MAX_AUDIO_BYTES = 2 * 1024 * 1024
const FETCH_TIMEOUT_MS = 2500
const MAX_CACHE_FILES = 4000
const MAX_CACHE_BYTES = 120 * 1024 * 1024
const PRUNE_RATIO = 0.1
const PREFETCH_MAX_ITEMS = 6
const PREFETCH_CONCURRENCY = 2
const ACCENTS: readonly PronounceAccent[] = ['us', 'uk']

const inFlight = new Map<string, Promise<PronounceResolveResult>>()
let isPruning = false

/**
 * 规范化待发音文本：压缩空白、首尾去空、剥除控制字符，上限 200 字符。
 */
export function normalizePronounceText(raw: string): string {
  if (typeof raw !== 'string') return ''
  const collapsed = raw.replace(/\s+/g, ' ').trim()
  let cleaned = ''
  for (let i = 0; i < collapsed.length; i += 1) {
    const code = collapsed.charCodeAt(i)
    if (code >= 32 && code !== 127) {
      cleaned += collapsed[i]
    }
  }
  return cleaned.replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT_LENGTH)
}

/**
 * 校验下载或缓存的音频二进制是否有效，拦截 HTML/JSON 错误页与截断文件。
 */
export function isValidAudioBuffer(buf: Buffer): boolean {
  if (!Buffer.isBuffer(buf)) return false
  if (buf.length < MIN_AUDIO_BYTES || buf.length > MAX_AUDIO_BYTES) return false

  const headPreview = buf.subarray(0, 16).toString('utf8').trimStart()
  if (headPreview.startsWith('<') || headPreview.startsWith('{')) {
    return false
  }

  // ID3 标签（MP3）
  if (buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33) return true
  // MP3 帧同步头（11 位全 1）
  if (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0) return true
  // OggS
  if (buf[0] === 0x4f && buf[1] === 0x67 && buf[2] === 0x67 && buf[3] === 0x53) return true
  // RIFF (WAV)
  if (buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46) return true
  // MP4 / M4A ftyp box
  if (
    buf.length >= 8 &&
    buf[4] === 0x66 &&
    buf[5] === 0x74 &&
    buf[6] === 0x79 &&
    buf[7] === 0x70
  ) {
    return true
  }

  return false
}

function getCacheKey(normalized: string, accent: PronounceAccent): string {
  return `${accent}:${normalized.toLowerCase()}`
}

function getCacheFilePath(normalized: string, accent: PronounceAccent): string {
  const hash = createHash('sha256')
    .update(getCacheKey(normalized, accent))
    .digest('hex')
    .slice(0, 32)
  return join(getPronunciationCacheDir(), accent, `${hash}.mp3`)
}

function isCacheFileValid(filePath: string): boolean {
  try {
    if (!existsSync(filePath)) return false
    const st = statSync(filePath)
    if (!st.isFile() || st.size < MIN_AUDIO_BYTES || st.size > MAX_AUDIO_BYTES) {
      return false
    }
    const buf = readFileSync(filePath)
    return isValidAudioBuffer(buf)
  } catch {
    return false
  }
}

async function pruneCacheIfNeeded(): Promise<void> {
  if (isPruning) return
  isPruning = true
  try {
    const cacheDir = getPronunciationCacheDir()
    const entries: Array<{ path: string; size: number; mtimeMs: number }> = []
    let totalBytes = 0

    for (const accent of ACCENTS) {
      const dir = join(cacheDir, accent)
      if (!existsSync(dir)) continue
      let names: string[]
      try {
        names = await readdir(dir)
      } catch {
        continue
      }
      for (const name of names) {
        if (!name.endsWith('.mp3')) continue
        const fullPath = join(dir, name)
        try {
          const st = await stat(fullPath)
          if (!st.isFile()) continue
          totalBytes += st.size
          entries.push({ path: fullPath, size: st.size, mtimeMs: st.mtimeMs })
        } catch {
          // 忽略并发删除导致的 stat 异常
        }
      }
    }

    if (entries.length <= MAX_CACHE_FILES && totalBytes <= MAX_CACHE_BYTES) {
      return
    }

    entries.sort((a, b) => a.mtimeMs - b.mtimeMs)
    const minDeleteCount = Math.max(1, Math.ceil(entries.length * PRUNE_RATIO))
    let remainingCount = entries.length
    let remainingBytes = totalBytes

    for (let i = 0; i < entries.length; i += 1) {
      const mustDeleteByRatio = i < minDeleteCount
      const stillOverLimit =
        remainingCount > MAX_CACHE_FILES || remainingBytes > MAX_CACHE_BYTES
      if (!mustDeleteByRatio && !stillOverLimit) break

      const target = entries[i]
      try {
        await unlink(target.path)
        remainingCount -= 1
        remainingBytes -= target.size
      } catch {
        // 忽略删除失败
      }
    }
  } catch {
    // 配额清理失败不影响正常发音
  } finally {
    isPruning = false
  }
}

function schedulePrune(): void {
  setTimeout(() => {
    void pruneCacheIfNeeded()
  }, 0)
}

async function downloadAndCache(
  normalized: string,
  accent: PronounceAccent,
  filePath: string
): Promise<PronounceResolveResult> {
  const accentDir = join(getPronunciationCacheDir(), accent)
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`

  try {
    const voiceType = accent === 'uk' ? 1 : 2
    const url = `https://dict.youdao.com/dictvoice?audio=${encodeURIComponent(normalized)}&type=${voiceType}`
    const res = await fetch(url, {
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
    })
    if (!res.ok) {
      return { audioUrl: null, cached: false, source: 'unavailable' }
    }

    const buf = Buffer.from(await res.arrayBuffer())
    if (!isValidAudioBuffer(buf)) {
      return { audioUrl: null, cached: false, source: 'unavailable' }
    }

    mkdirSync(accentDir, { recursive: true })
    writeFileSync(tmpPath, buf)
    renameSync(tmpPath, filePath)
    schedulePrune()

    return {
      audioUrl: buildAudioUrl(filePath),
      cached: false,
      source: 'online'
    }
  } catch {
    try {
      if (existsSync(tmpPath)) {
        unlinkSync(tmpPath)
      }
    } catch {
      // 忽略临时文件清理异常
    }
    return { audioUrl: null, cached: false, source: 'unavailable' }
  }
}

/**
 * 解析单词或短语发音音频 URL：优先命中本地缓存，未命中时从有道语音拉取并原子落盘。
 * 任何异常或超时均静默降级返回 `source: 'unavailable'`，绝不抛错。
 */
export async function resolvePronunciation(
  text: string,
  accent: PronounceAccent
): Promise<PronounceResolveResult> {
  try {
    const normalized = normalizePronounceText(text)
    if (!normalized) {
      return { audioUrl: null, cached: false, source: 'unavailable' }
    }

    const filePath = getCacheFilePath(normalized, accent)
    if (isCacheFileValid(filePath)) {
      return {
        audioUrl: buildAudioUrl(filePath),
        cached: true,
        source: 'cache'
      }
    }

    // 若磁盘存在损坏的旧缓存文件，先清除以便重新拉取
    try {
      if (existsSync(filePath)) {
        unlinkSync(filePath)
      }
    } catch {
      // 忽略清理异常
    }

    const key = getCacheKey(normalized, accent)
    const pending = inFlight.get(key)
    if (pending) {
      return await pending
    }

    const promise = downloadAndCache(normalized, accent, filePath).finally(() => {
      inFlight.delete(key)
    })
    inFlight.set(key, promise)
    return await promise
  } catch {
    return { audioUrl: null, cached: false, source: 'unavailable' }
  }
}

/**
 * 静默后台预取发音（去重最多前 6 条，并发度 2）。
 */
export async function prefetchPronunciations(
  texts: string[],
  accent: PronounceAccent
): Promise<void> {
  try {
    const unique: string[] = []
    const seen = new Set<string>()
    for (const raw of texts) {
      const normalized = normalizePronounceText(raw)
      if (!normalized) continue
      const key = normalized.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      unique.push(normalized)
      if (unique.length >= PREFETCH_MAX_ITEMS) break
    }

    if (unique.length === 0) return

    let cursor = 0
    const workerCount = Math.min(PREFETCH_CONCURRENCY, unique.length)
    const workers = Array.from({ length: workerCount }, async () => {
      while (cursor < unique.length) {
        const currentIndex = cursor
        cursor += 1
        const item = unique[currentIndex]
        if (!item) continue
        await resolvePronunciation(item, accent)
      }
    })
    await Promise.all(workers)
  } catch {
    // 预取静默失败
  }
}

function isCacheTargetFile(name: string): boolean {
  return name.endsWith('.mp3') || name.endsWith('.tmp')
}

/**
 * 统计 `us/`、`uk/` 下 `.mp3` 与 `.tmp` 发音缓存文件数量与总字节数。
 */
export function getPronounceCacheStats(): PronounceCacheStats {
  const cacheDir = getPronunciationCacheDir()
  let count = 0
  let byteSize = 0

  for (const accent of ACCENTS) {
    const dir = join(cacheDir, accent)
    if (!existsSync(dir)) continue
    let names: string[]
    try {
      names = readdirSync(dir)
    } catch {
      continue
    }
    for (const name of names) {
      if (!isCacheTargetFile(name)) continue
      try {
        const st = statSync(join(dir, name))
        if (!st.isFile()) continue
        count += 1
        byteSize += st.size
      } catch {
        // 忽略并发变动
      }
    }
  }

  return { count, byteSize, cacheDir }
}

/**
 * 清理 `us/`、`uk/` 下全部 `.mp3` 与 `.tmp` 发音缓存文件。
 */
export function clearPronounceCache(): { cleared: number } {
  const cacheDir = getPronunciationCacheDir()
  let cleared = 0

  for (const accent of ACCENTS) {
    const dir = join(cacheDir, accent)
    if (!existsSync(dir)) continue
    let names: string[]
    try {
      names = readdirSync(dir)
    } catch {
      continue
    }
    for (const name of names) {
      if (!isCacheTargetFile(name)) continue
      try {
        const fullPath = join(dir, name)
        if (statSync(fullPath).isFile()) {
          unlinkSync(fullPath)
          cleared += 1
        }
      } catch {
        // 忽略清理异常
      }
    }
  }

  return { cleared }
}

export const pronounceService = {
  normalizePronounceText,
  isValidAudioBuffer,
  resolvePronunciation,
  prefetchPronunciations,
  getPronounceCacheStats,
  clearPronounceCache
}
