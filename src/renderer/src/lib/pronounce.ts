/**
 * 词汇与例句发音播放引擎（双引擎：有道在线缓存 + 本地 Web Speech API 离线兜底）
 *
 * 1. `hybrid` 模式优先查内存 LRU（上限 500）或经主进程代理缓存后返回 `cet6-audio://` URL，
 *    使用单例 `HTMLAudioElement` 播放（支持 0.7x–1.3x 变速不变调）；
 * 2. 若离线、超时或 `<audio>` 报错，无缝降级为 Web Speech API（同时支持 en-US / en-GB 打分与指定音色）；
 * 3. 支持 1/2/3 遍连播（遍间 420ms）、请求序号（requestSeq）防串音中断、以及超时守卫确保白噪音闪避必归位。
 */
import type { PronounceAccent, PronounceEngineMode } from '@shared/types/domain'
import {
  MAX_VOCAB_PRONOUNCE_RATE,
  MIN_VOCAB_PRONOUNCE_RATE,
  useSettingsStore
} from '../stores/settings.store'
import { setForegroundAudioActive } from './audio-ducking'

export interface SpeakOptions {
  /** 指定口音（不传则跟随全局 settings.vocabPronounceAccent） */
  accent?: PronounceAccent
  /** 指定音源模式（不传则跟随全局 settings.vocabPronounceEngine） */
  engine?: PronounceEngineMode
  /** 语速 0.7 ~ 1.3（不传则跟随全局 settings.vocabPronounceRate） */
  rate?: number
  /** 连播次数 1 / 2 / 3（单词不传跟随全局设置，例句默认 1） */
  repeat?: 1 | 2 | 3
  /** 指定离线系统音色 URI 或名称（不传则跟随对应口音设置） */
  voiceURI?: string
  /** 自动播放短窗口去重 key（手动重播请勿传） */
  dedupeKey?: string
}

export type SpeakUSOptions = SpeakOptions

export interface PronouncePlaybackState {
  playing: boolean
  text: string | null
  accent: PronounceAccent | null
  kind: 'word' | 'sentence' | null
}

const VOICES_WAIT_TIMEOUT_MS = 220
const CANCEL_SETTLE_DELAY_MS = 32
const AUTO_DEDUPE_WINDOW_MS = 450
const REPEAT_GAP_MS = 420
const AUDIO_URL_CACHE_MAX = 500
const ONLINE_TEXT_MAX_LEN = 200
const PLAYBACK_GUARD_MIN_MS = 10000
const PLAYBACK_GUARD_MAX_MS = 30000

const IDLE_STATE: PronouncePlaybackState = {
  playing: false,
  text: null,
  accent: null,
  kind: null
}

const audioUrlCache = new Map<string, string>()
const voiceListeners = new Set<() => void>()
const stateListeners = new Set<(state: PronouncePlaybackState) => void>()

let cachedVoices: SpeechSynthesisVoice[] = []
let voicesListenerBound = false
let speakRequestSeq = 0
let activeUtterance: SpeechSynthesisUtterance | null = null
let sharedAudio: HTMLAudioElement | null = null
let activeCancelHook: (() => void) | null = null
let safetyGuardTimer: number | null = null
let currentState: PronouncePlaybackState = IDLE_STATE

let lastAutoKey = ''
let lastAutoAt = 0

function setPlaybackState(next: PronouncePlaybackState): void {
  if (
    currentState.playing === next.playing &&
    currentState.text === next.text &&
    currentState.accent === next.accent &&
    currentState.kind === next.kind
  ) {
    return
  }
  currentState = next
  for (const listener of stateListeners) {
    try {
      listener(currentState)
    } catch {
      // 忽略订阅方异常
    }
  }
}

export function getPronounceState(): PronouncePlaybackState {
  return currentState
}

export function subscribePronounceState(cb: (state: PronouncePlaybackState) => void): () => void {
  stateListeners.add(cb)
  return () => {
    stateListeners.delete(cb)
  }
}

function getSynth(): SpeechSynthesis | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null
  return window.speechSynthesis
}

function normalizeLang(lang: string): string {
  return lang.trim().replace(/_/g, '-').toLowerCase()
}

function normalizeText(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim()
}

function clampRate(raw: number): number {
  if (!Number.isFinite(raw)) return 0.95
  const clamped = Math.max(MIN_VOCAB_PRONOUNCE_RATE, Math.min(MAX_VOCAB_PRONOUNCE_RATE, raw))
  return Math.round(clamped * 100) / 100
}

function cacheKeyOf(text: string, accent: PronounceAccent): string {
  return `${accent}:${text.toLowerCase()}`
}

function getCachedAudioUrl(key: string): string | null {
  const hit = audioUrlCache.get(key)
  if (!hit) return null
  // LRU 刷新
  audioUrlCache.delete(key)
  audioUrlCache.set(key, hit)
  return hit
}

function setCachedAudioUrl(key: string, url: string): void {
  if (audioUrlCache.has(key)) {
    audioUrlCache.delete(key)
  } else if (audioUrlCache.size >= AUDIO_URL_CACHE_MAX) {
    const oldestKey = audioUrlCache.keys().next().value
    if (oldestKey !== undefined) {
      audioUrlCache.delete(oldestKey)
    }
  }
  audioUrlCache.set(key, url)
}

export function clearMemoryPronounceCache(): void {
  audioUrlCache.clear()
}

function notifyVoicesChanged(): void {
  for (const listener of voiceListeners) {
    try {
      listener()
    } catch {
      // 忽略订阅方异常
    }
  }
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
    notifyVoicesChanged()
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

export function subscribeVoices(cb: () => void): () => void {
  ensureVoicesListener()
  voiceListeners.add(cb)
  return () => {
    voiceListeners.delete(cb)
  }
}

/**
 * 为候选英语语音按口音（en-US / en-GB）打分，返回 -1 表示非英语语音或不符合本地要求。
 */
function scoreVoice(
  voice: SpeechSynthesisVoice,
  accent: PronounceAccent,
  localOnly: boolean
): number {
  if (localOnly && !voice.localService) return -1

  const lang = normalizeLang(voice.lang)
  const name = voice.name.toLowerCase()
  const isEnglish = lang === 'en' || lang.startsWith('en-')
  if (!isEnglish) return -1

  const isExactUS = lang === 'en-us' || lang.startsWith('en-us-')
  const isNamedUS = /\bunited states\b|\bus english\b|\(us\)|\bamerican\b/.test(name)
  const isExactGB = lang === 'en-gb' || lang.startsWith('en-gb-')
  const isNamedGB =
    /\bunited kingdom\b|\buk english\b|\(uk\)|\bbritish\b|\bgreat britain\b/.test(name)

  let score = 0
  if (accent === 'us') {
    if (isExactUS) score += 1000
    else if (isNamedUS) score += 850
    else score += 100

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
      if (/\b(zira|david|mark)\b/.test(name)) score += 210
    }
  } else {
    if (isExactGB) score += 1000
    else if (isNamedGB) score += 850
    else score += 100

    if (isExactGB || isNamedGB) {
      if (name.includes('natural')) score += 360
      if (
        /\b(sonia|ryan|libby|maisie|abbi|alfie|bella|elliot|ethan|hollie|noah|oliver|olivia|thomas)\b/.test(
          name
        )
      ) {
        score += 280
      }
      if (name.includes('google uk english')) score += 260
      if (/\b(daniel|kate|serena|hazel|george|susan)\b/.test(name)) score += 210
    }
  }

  if (voice.localService) score += 50
  if (voice.default) score += 10

  return score
}

/**
 * 列出系统可用的英语语音；若传入口音且存在对应地区语音，则优先返回该地区语音。
 */
export function listEnglishVoices(accent?: PronounceAccent): SpeechSynthesisVoice[] {
  ensureVoicesListener()
  const voices = refreshVoicesCache()
  const english = voices.filter((v) => {
    const lang = normalizeLang(v.lang)
    return lang === 'en' || lang.startsWith('en-')
  })

  if (!accent) {
    return [...english].sort((a, b) => a.name.localeCompare(b.name, 'en'))
  }

  const dialectMatched = english.filter((v) => {
    const lang = normalizeLang(v.lang)
    const name = v.name.toLowerCase()
    if (accent === 'us') {
      return (
        lang === 'en-us' ||
        lang.startsWith('en-us-') ||
        /\bunited states\b|\bus english\b|\(us\)|\bamerican\b/.test(name)
      )
    }
    return (
      lang === 'en-gb' ||
      lang.startsWith('en-gb-') ||
      /\bunited kingdom\b|\buk english\b|\(uk\)|\bbritish\b|\bgreat britain\b/.test(name)
    )
  })

  const pool = dialectMatched.length > 0 ? dialectMatched : english
  return [...pool].sort((a, b) => scoreVoice(b, accent, false) - scoreVoice(a, accent, false))
}

function pickBestVoice(
  voices: readonly SpeechSynthesisVoice[],
  accent: PronounceAccent,
  preferredVoiceURI?: string,
  localOnly = false
): SpeechSynthesisVoice | null {
  const preferred = preferredVoiceURI?.trim()
  if (preferred) {
    const matched = voices.find((v) => v.voiceURI === preferred || v.name === preferred)
    if (matched && (!localOnly || matched.localService)) {
      return matched
    }
  }

  let best: SpeechSynthesisVoice | null = null
  let bestScore = -1
  for (const voice of voices) {
    const s = scoreVoice(voice, accent, localOnly)
    if (s > bestScore) {
      bestScore = s
      best = voice
    }
  }
  return best
}

function clearSafetyGuard(): void {
  if (safetyGuardTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(safetyGuardTimer)
    safetyGuardTimer = null
  }
}

function armSafetyGuard(text: string, requestSeq: number): void {
  clearSafetyGuard()
  if (typeof window === 'undefined') return
  const timeoutMs = Math.min(
    PLAYBACK_GUARD_MAX_MS,
    Math.max(PLAYBACK_GUARD_MIN_MS, text.length * 220)
  )
  safetyGuardTimer = window.setTimeout(() => {
    safetyGuardTimer = null
    if (requestSeq !== speakRequestSeq) return
    stopPronunciation()
  }, timeoutMs)
}

function getSharedAudio(): HTMLAudioElement | null {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return null
  if (!sharedAudio) {
    sharedAudio = new Audio()
    sharedAudio.preload = 'auto'
  }
  return sharedAudio
}

function stopAudioElement(): void {
  if (!sharedAudio) return
  sharedAudio.onended = null
  sharedAudio.onerror = null
  try {
    sharedAudio.pause()
    sharedAudio.currentTime = 0
  } catch {
    // 忽略音频元素状态异常
  }
}

function waitVoicesReady(synth: SpeechSynthesis): Promise<void> {
  if (refreshVoicesCache().length > 0) return Promise.resolve()
  return new Promise((resolve) => {
    let settled = false
    const hasEventTarget = typeof synth.addEventListener === 'function'

    const finish = (): void => {
      if (settled) return
      settled = true
      window.clearTimeout(waitTimer)
      if (hasEventTarget) {
        try {
          synth.removeEventListener('voiceschanged', onVoicesReady)
        } catch {
          // ignore
        }
      }
      resolve()
    }

    const onVoicesReady = (): void => {
      if (refreshVoicesCache().length > 0) finish()
    }

    const waitTimer = window.setTimeout(finish, VOICES_WAIT_TIMEOUT_MS)
    if (hasEventTarget) {
      try {
        synth.addEventListener('voiceschanged', onVoicesReady)
      } catch {
        // ignore
      }
    }
  })
}

function waitMs(ms: number, requestSeq: number): Promise<boolean> {
  if (requestSeq !== speakRequestSeq) return Promise.resolve(false)
  return new Promise((resolve) => {
    const prevCancel = activeCancelHook
    const timer = window.setTimeout(() => {
      if (activeCancelHook === cancel) activeCancelHook = null
      resolve(requestSeq === speakRequestSeq)
    }, ms)
    const cancel = (): void => {
      window.clearTimeout(timer)
      if (activeCancelHook === cancel) activeCancelHook = null
      resolve(false)
    }
    prevCancel?.()
    activeCancelHook = cancel
  })
}

function playAudioUrlOnce(
  audioUrl: string,
  rate: number,
  requestSeq: number
): Promise<'ok' | 'error' | 'aborted'> {
  if (requestSeq !== speakRequestSeq) return Promise.resolve('aborted')
  const audio = getSharedAudio()
  if (!audio) return Promise.resolve('error')

  return new Promise((resolve) => {
    let settled = false
    const finish = (status: 'ok' | 'error' | 'aborted'): void => {
      if (settled) return
      settled = true
      audio.onended = null
      audio.onerror = null
      if (activeCancelHook === cancel) activeCancelHook = null
      resolve(status)
    }

    const cancel = (): void => {
      stopAudioElement()
      finish('aborted')
    }
    activeCancelHook?.()
    activeCancelHook = cancel

    stopAudioElement()
    audio.src = audioUrl
    audio.playbackRate = rate
    const pitchedAudio = audio as HTMLAudioElement & {
      preservesPitch?: boolean
      webkitPreservesPitch?: boolean
    }
    if ('preservesPitch' in pitchedAudio) {
      pitchedAudio.preservesPitch = true
    }
    if ('webkitPreservesPitch' in pitchedAudio) {
      pitchedAudio.webkitPreservesPitch = true
    }

    audio.onended = () => {
      finish(requestSeq === speakRequestSeq ? 'ok' : 'aborted')
    }
    audio.onerror = () => {
      finish(requestSeq === speakRequestSeq ? 'error' : 'aborted')
    }

    try {
      const playPromise = audio.play()
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {
          finish(requestSeq === speakRequestSeq ? 'error' : 'aborted')
        })
      }
    } catch {
      finish(requestSeq === speakRequestSeq ? 'error' : 'aborted')
    }
  })
}

async function playWebSpeechOnce(
  text: string,
  accent: PronounceAccent,
  rate: number,
  preferredVoiceURI: string | undefined,
  requestSeq: number,
  localFallbackOnly = false
): Promise<boolean> {
  if (requestSeq !== speakRequestSeq) return false
  const synth = getSynth()
  if (!synth) return false

  ensureVoicesListener()
  await waitVoicesReady(synth)
  if (requestSeq !== speakRequestSeq) return false

  const hadActiveSpeech = Boolean(synth.speaking || synth.pending)
  try {
    if (hadActiveSpeech) {
      synth.cancel()
    }
  } catch {
    // 忽略 cancel 异常
  }

  if (hadActiveSpeech) {
    const ok = await waitMs(CANCEL_SETTLE_DELAY_MS, requestSeq)
    if (!ok) return false
  }

  const voices = refreshVoicesCache()
  const voice = pickBestVoice(voices, accent, preferredVoiceURI, localFallbackOnly)
  const targetLang = accent === 'uk' ? 'en-GB' : 'en-US'

  return new Promise<boolean>((resolve) => {
    if (requestSeq !== speakRequestSeq) {
      resolve(false)
      return
    }

    let settled = false
    const utterance = new SpeechSynthesisUtterance(text)
    utterance.lang = targetLang
    utterance.rate = rate
    utterance.pitch = 1
    utterance.volume = 1
    if (voice) {
      utterance.voice = voice
      const vLang = normalizeLang(voice.lang)
      const prefix = accent === 'uk' ? 'en-gb' : 'en-us'
      utterance.lang = vLang.startsWith(prefix) ? voice.lang : targetLang
    }

    const finish = (ok: boolean): void => {
      if (settled) return
      settled = true
      if (activeUtterance === utterance) activeUtterance = null
      if (activeCancelHook === cancel) activeCancelHook = null
      resolve(ok)
    }

    const cancel = (): void => {
      try {
        if (synth.speaking || synth.pending) {
          synth.cancel()
        }
      } catch {
        // ignore
      }
      finish(false)
    }
    activeCancelHook?.()
    activeCancelHook = cancel

    activeUtterance = utterance

    utterance.onend = () => {
      finish(requestSeq === speakRequestSeq)
    }

    utterance.onerror = (ev) => {
      const errCode = (ev as SpeechSynthesisErrorEvent | undefined)?.error
      if (requestSeq !== speakRequestSeq || errCode === 'canceled' || errCode === 'interrupted') {
        finish(false)
        return
      }
      if (!localFallbackOnly && voice && !voice.localService) {
        void playWebSpeechOnce(text, accent, rate, undefined, requestSeq, true).then(finish)
        return
      }
      finish(false)
    }

    try {
      if (synth.paused) {
        synth.resume()
      }
      synth.speak(utterance)
    } catch {
      finish(false)
    }
  })
}

async function resolveOnlineAudioUrl(
  text: string,
  accent: PronounceAccent
): Promise<string | null> {
  if (text.length > ONLINE_TEXT_MAX_LEN) return null
  const key = cacheKeyOf(text, accent)
  const cached = getCachedAudioUrl(key)
  if (cached) return cached

  const resolver = typeof window !== 'undefined' ? window.api?.vocab?.resolvePronunciation : undefined
  if (!resolver) return null

  try {
    const res = await resolver({ text, accent })
    if (res?.audioUrl) {
      setCachedAudioUrl(key, res.audioUrl)
      return res.audioUrl
    }
  } catch {
    // 主进程解析异常静默回退
  }
  return null
}

async function runPlaybackSequence(
  text: string,
  kind: 'word' | 'sentence',
  options: SpeakOptions
): Promise<void> {
  const settings = useSettingsStore.getState()
  const accent: PronounceAccent = options.accent ?? settings.vocabPronounceAccent
  const engine: PronounceEngineMode = options.engine ?? settings.vocabPronounceEngine
  const rate = clampRate(options.rate ?? settings.vocabPronounceRate)
  const repeat: 1 | 2 | 3 = options.repeat ?? (kind === 'sentence' ? 1 : settings.vocabPronounceRepeat)
  const preferredVoiceURI =
    options.voiceURI ??
    (accent === 'uk' ? settings.vocabPronounceVoiceUK : settings.vocabPronounceVoiceUS)

  // 中断先前正在执行的序列
  const requestSeq = ++speakRequestSeq
  activeCancelHook?.()
  activeCancelHook = null
  activeUtterance = null
  stopAudioElement()

  const synth = getSynth()
  try {
    if (synth && (synth.speaking || synth.pending)) {
      synth.cancel()
    }
  } catch {
    // ignore
  }

  setForegroundAudioActive('speech', true)
  setPlaybackState({ playing: true, text, accent, kind })
  armSafetyGuard(text, requestSeq)

  let resolvedUrl: string | null = null
  let audioFailed = false

  try {
    for (let i = 0; i < repeat; i += 1) {
      if (requestSeq !== speakRequestSeq) return

      armSafetyGuard(text, requestSeq)
      let playedViaAudio = false

      if (engine === 'hybrid' && !audioFailed && text.length <= ONLINE_TEXT_MAX_LEN) {
        if (!resolvedUrl) {
          resolvedUrl = await resolveOnlineAudioUrl(text, accent)
          if (requestSeq !== speakRequestSeq) return
        }
        if (resolvedUrl) {
          const status = await playAudioUrlOnce(resolvedUrl, rate, requestSeq)
          if (status === 'aborted' || requestSeq !== speakRequestSeq) return
          if (status === 'ok') {
            playedViaAudio = true
          } else {
            audioFailed = true
            audioUrlCache.delete(cacheKeyOf(text, accent))
            resolvedUrl = null
          }
        } else {
          audioFailed = true
        }
      }

      if (!playedViaAudio) {
        const speechOk = await playWebSpeechOnce(
          text,
          accent,
          rate,
          preferredVoiceURI,
          requestSeq
        )
        if (!speechOk && requestSeq !== speakRequestSeq) return
      }

      if (i < repeat - 1) {
        const continued = await waitMs(REPEAT_GAP_MS, requestSeq)
        if (!continued) return
      }
    }
  } finally {
    if (requestSeq === speakRequestSeq) {
      clearSafetyGuard()
      setPlaybackState(IDLE_STATE)
      setForegroundAudioActive('speech', false)
    }
  }
}

function shouldSkipByDedupe(dedupeKey?: string): boolean {
  if (!dedupeKey) return false
  const now = Date.now()
  if (dedupeKey === lastAutoKey && now - lastAutoAt < AUTO_DEDUPE_WINDOW_MS) {
    return true
  }
  lastAutoKey = dedupeKey
  lastAutoAt = now
  return false
}

/** 立即停止当前或排队中的单词/例句发音，并确保白噪音闪避状态归位 */
export function stopPronunciation(): void {
  speakRequestSeq += 1
  clearSafetyGuard()
  activeCancelHook?.()
  activeCancelHook = null
  activeUtterance = null
  lastAutoKey = ''
  lastAutoAt = 0
  stopAudioElement()
  setPlaybackState(IDLE_STATE)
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

/** 播放英文单词或短语发音（默认跟随全局口音、音源、语速与连播设置） */
export function speakWord(rawText: string, options: SpeakOptions = {}): void {
  const text = normalizeText(rawText)
  if (!text) return
  if (shouldSkipByDedupe(options.dedupeKey)) return
  void runPlaybackSequence(text, 'word', options)
}

/** 播放英文例句（默认单遍，遵循全局口音、音源与语速设置） */
export function speakSentence(sentence: string, options: SpeakOptions = {}): void {
  const text = normalizeText(sentence)
  if (!text) return
  if (shouldSkipByDedupe(options.dedupeKey)) return
  void runPlaybackSequence(text, 'sentence', { repeat: 1, ...options })
}

/** 向后兼容导出：播放单词发音（默认跟随全局设置，可传 accent 覆盖） */
export function speakUSWord(rawText: string, options: SpeakUSOptions = {}): void {
  speakWord(rawText, options)
}

/** 静默预取接下来将遇到的词条音频（仅 hybrid 模式生效，最多 6 条） */
export function prefetchWords(words: string[], accent?: PronounceAccent): void {
  const settings = useSettingsStore.getState()
  if (settings.vocabPronounceEngine !== 'hybrid') return

  const targetAccent = accent ?? settings.vocabPronounceAccent
  const prefetcher =
    typeof window !== 'undefined' ? window.api?.vocab?.prefetchPronunciations : undefined
  if (!prefetcher) return

  const pending: string[] = []
  const seen = new Set<string>()
  for (const raw of words) {
    const normalized = normalizeText(raw)
    if (!normalized || normalized.length > ONLINE_TEXT_MAX_LEN) continue
    const key = cacheKeyOf(normalized, targetAccent)
    if (seen.has(key) || audioUrlCache.has(key)) continue
    seen.add(key)
    pending.push(normalized)
    if (pending.length >= 6) break
  }

  if (pending.length === 0) return
  void prefetcher({ texts: pending, accent: targetAccent }).catch(() => {})
}

/** 提前预热 voices 列表（可在进入词汇页面时调用，减少首次播报延迟） */
export function warmupUSVoices(): void {
  ensureVoicesListener()
}
