/**
 * 美式英语（en-US）发音播放引擎
 *
 * 针对 Windows Electron / Chromium Web Speech API 的常见坑做了系统性处理：
 * 1. 缓存 voices 列表并监听 `voiceschanged`，处理启动初期 `getVoices()` 异步返回空数组的问题；
 * 2. 优先挑选高自然度美式英语语音（Microsoft Natural / Google US English / Zira / David 等）；
 * 3. 若在线语音在断网或异常时播报失败，自动无缝回退至本地离线 `en-US` 语音，不阻塞背词；
 * 4. 切词或页面卸载前强制 `cancel()`，并对 Windows SAPI5 `cancel()` 后紧跟 `speak()` 丢声做微延迟保护；
 * 5. 保存活跃 utterance 引用防止被 GC 截断；
 * 6. 提供基于 key 的自动播放短窗口去重，避免 React StrictMode 双挂载或非切词重渲染导致重复朗读。
 */
import { setForegroundAudioActive } from './audio-ducking'

export interface SpeakUSOptions {
  /** 语速，默认 0.95（略慢于正常语速，便于背词听清重音与音节） */
  rate?: number
  /** 若提供，则在短时间窗口内对同一自动播报 key 去重（用于自动播放；手动重播请勿传） */
  dedupeKey?: string
}

const VOICES_WAIT_TIMEOUT_MS = 220
const CANCEL_SETTLE_DELAY_MS = 32
const AUTO_DEDUPE_WINDOW_MS = 450

let cachedVoices: SpeechSynthesisVoice[] = []
let voicesListenerBound = false
let speakRequestSeq = 0
let pendingTimer: number | null = null
let pendingVoicesCleanup: (() => void) | null = null
/** 保存当前活跃的 utterance，防止 Chromium 提前回收导致截断或事件丢失 */
let activeUtterance: SpeechSynthesisUtterance | null = null

let lastAutoKey = ''
let lastAutoAt = 0

function getSynth(): SpeechSynthesis | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null
  return window.speechSynthesis
}

function normalizeLang(lang: string): string {
  return lang.trim().replace(/_/g, '-').toLowerCase()
}

function refreshVoicesCache(): SpeechSynthesisVoice[] {
  const synth = getSynth()
  if (!synth) return []
  try {
    const list = synth.getVoices?.() ?? []
    if (list.length > 0) {
      cachedVoices = list
    }
  } catch {
    // 忽略部分受限环境异常
  }
  return cachedVoices
}

function ensureVoicesListener(): void {
  if (voicesListenerBound) return
  const synth = getSynth()
  if (!synth) return
  voicesListenerBound = true

  const onVoicesChanged = (): void => {
    refreshVoicesCache()
  }

  try {
    if (typeof synth.addEventListener === 'function') {
      synth.addEventListener('voiceschanged', onVoicesChanged)
    } else {
      synth.onvoiceschanged = onVoicesChanged
    }
  } catch {
    // 忽略事件绑定失败
  }

  refreshVoicesCache()
}

/**
 * 为候选语音打分：严格优先 en-US 美式发音，其次在美式发音中优先高自然度与稳定语音。
 * 返回 -1 表示非英语语音（不采用）。
 */
function scoreUSVoice(voice: SpeechSynthesisVoice, localOnly: boolean): number {
  if (localOnly && !voice.localService) return -1

  const lang = normalizeLang(voice.lang)
  const name = voice.name.toLowerCase()

  const isExactUS = lang === 'en-us' || lang.startsWith('en-us-')
  const isNamedUS =
    /\bunited states\b|\bus english\b|\(us\)|\bamerican\b/.test(name) && lang.startsWith('en')
  const isEnglish = lang === 'en' || lang.startsWith('en-')

  if (!isEnglish) return -1

  let score = 0
  if (isExactUS) {
    score += 1000
  } else if (isNamedUS) {
    score += 850
  } else {
    // 仅在系统完全没有 en-US 语音时作为最后英语兜底
    score += 100
  }

  // 高自然度美式语音优先（Windows Edge/Online Natural、Google US、macOS 优质美音）
  if (isExactUS || isNamedUS) {
    if (name.includes('natural')) score += 360
    if (
      /\b(aria|jenny|guy|emma|andrew|brian|ava|steffan|michelle|christopher|eric|roger|ana|davis)\b/.test(
        name
      )
    ) {
      score += 280
    }
    if (name.includes('google us english')) score += 260
    if (/\b(samantha|alex|allison|nicky|aaron)\b/.test(name)) score += 230
    // Windows 经典本地离线美式语音（Zira / David / Mark），离线 100% 可用
    if (/\b(zira|david|mark)\b/.test(name)) score += 210
  }

  if (voice.localService) {
    // 本地语音响应快且断网不失效，给予适度加权
    score += 50
  }

  if (voice.default) {
    score += 10
  }

  return score
}

function pickBestUSVoice(
  voices: readonly SpeechSynthesisVoice[],
  localOnly = false
): SpeechSynthesisVoice | null {
  let best: SpeechSynthesisVoice | null = null
  let bestScore = -1
  for (const voice of voices) {
    const s = scoreUSVoice(voice, localOnly)
    if (s > bestScore) {
      bestScore = s
      best = voice
    }
  }
  return best
}

function clearPendingSchedule(): void {
  if (pendingTimer !== null) {
    window.clearTimeout(pendingTimer)
    pendingTimer = null
  }
  if (pendingVoicesCleanup) {
    pendingVoicesCleanup()
    pendingVoicesCleanup = null
  }
}

/** 立即停止当前或排队中的单词发音（用于切词、退出会话、页面卸载） */
export function stopPronunciation(): void {
  speakRequestSeq += 1
  clearPendingSchedule()
  activeUtterance = null
  lastAutoKey = ''
  lastAutoAt = 0
  setForegroundAudioActive('speech', false)

  const synth = getSynth()
  if (!synth) return
  try {
    if (synth.speaking || synth.pending) {
      synth.cancel()
    }
  } catch {
    // 忽略语音引擎状态异常
  }
}

function dispatchUtterance(
  synth: SpeechSynthesis,
  text: string,
  rate: number,
  requestSeq: number,
  localFallbackOnly: boolean
): void {
  if (requestSeq !== speakRequestSeq) return

  const voices = refreshVoicesCache()
  const voice = pickBestUSVoice(voices, localFallbackOnly)

  const utterance = new SpeechSynthesisUtterance(text)
  utterance.lang = 'en-US'
  utterance.rate = rate
  utterance.pitch = 1
  utterance.volume = 1
  if (voice) {
    utterance.voice = voice
    // 确保即便匹配到带地区变体的 US 语音也明确传 en-US
    utterance.lang = normalizeLang(voice.lang).startsWith('en-us') ? voice.lang : 'en-US'
  }

  activeUtterance = utterance

  utterance.onstart = () => {
    if (activeUtterance === utterance) {
      setForegroundAudioActive('speech', true)
    }
  }

  utterance.onend = () => {
    if (activeUtterance === utterance) {
      activeUtterance = null
      setForegroundAudioActive('speech', false)
    }
  }

  utterance.onerror = (ev) => {
    if (activeUtterance === utterance) {
      activeUtterance = null
      setForegroundAudioActive('speech', false)
    }
    if (requestSeq !== speakRequestSeq) return
    const errCode = (ev as SpeechSynthesisErrorEvent | undefined)?.error
    // 主动 cancel / interrupted 不触发回退重试
    if (errCode === 'canceled' || errCode === 'interrupted') return
    // 若刚才使用的是在线语音（非 localService），断网或服务端异常时自动降级到本地离线 en-US 语音
    if (!localFallbackOnly && voice && !voice.localService) {
      dispatchUtterance(synth, text, rate, requestSeq, true)
    }
  }

  try {
    if (synth.paused) {
      synth.resume()
    }
    synth.speak(utterance)
  } catch {
    if (activeUtterance === utterance) {
      activeUtterance = null
      setForegroundAudioActive('speech', false)
    }
  }
}

/**
 * 播放英文单词或短语的美式发音（en-US）。
 * - 默认会先停止前一次发音，防止快速切词时多词叠加串音；
 * - 若传入 `dedupeKey`，则在短窗口内忽略同 key 的重复自动播报请求。
 */
export function speakUSWord(rawText: string, options: SpeakUSOptions = {}): void {
  const text = rawText.trim()
  if (!text) return

  const synth = getSynth()
  if (!synth) return

  if (options.dedupeKey) {
    const now = Date.now()
    if (options.dedupeKey === lastAutoKey && now - lastAutoAt < AUTO_DEDUPE_WINDOW_MS) {
      return
    }
    lastAutoKey = options.dedupeKey
    lastAutoAt = now
  }

  ensureVoicesListener()

  const requestSeq = ++speakRequestSeq
  clearPendingSchedule()
  activeUtterance = null

  const rate = options.rate ?? 0.95
  const hadActiveSpeech = Boolean(synth.speaking || synth.pending)

  try {
    if (hadActiveSpeech) {
      synth.cancel()
    }
  } catch {
    // 忽略 cancel 异常
  }

  const startSpeak = (): void => {
    if (requestSeq !== speakRequestSeq) return
    if (hadActiveSpeech) {
      pendingTimer = window.setTimeout(() => {
        pendingTimer = null
        dispatchUtterance(synth, text, rate, requestSeq, false)
      }, CANCEL_SETTLE_DELAY_MS)
    } else {
      dispatchUtterance(synth, text, rate, requestSeq, false)
    }
  }

  // 如果 voices 尚未加载完成，最多短暂等待 voiceschanged 以便选出优质美音，超时直接以 en-US 播报不阻塞
  if (refreshVoicesCache().length === 0) {
    let settled = false
    const finish = (): void => {
      if (settled) return
      settled = true
      if (pendingVoicesCleanup) {
        pendingVoicesCleanup()
        pendingVoicesCleanup = null
      }
      startSpeak()
    }

    const onVoicesReady = (): void => {
      if (refreshVoicesCache().length > 0) {
        finish()
      }
    }

    const waitTimer = window.setTimeout(finish, VOICES_WAIT_TIMEOUT_MS)

    const hasEventTarget = typeof synth.addEventListener === 'function'
    if (hasEventTarget) {
      try {
        synth.addEventListener('voiceschanged', onVoicesReady)
      } catch {
        // ignore
      }
    }

    pendingVoicesCleanup = () => {
      window.clearTimeout(waitTimer)
      if (hasEventTarget) {
        try {
          synth.removeEventListener('voiceschanged', onVoicesReady)
        } catch {
          // ignore
        }
      }
    }
    return
  }

  startSpeak()
}

/** 提前预热 voices 列表（可在进入词汇页面时调用，减少首次播报延迟） */
export function warmupUSVoices(): void {
  ensureVoicesListener()
}
