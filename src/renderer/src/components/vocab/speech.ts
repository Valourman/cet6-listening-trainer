import {
  speakUSWord,
  stopPronunciation,
  warmupUSVoices,
  type SpeakUSOptions
} from '../../lib/pronounce'

export { speakUSWord, stopPronunciation, warmupUSVoices, type SpeakUSOptions }

/** 兼容旧调用名：统一委托至可靠的美式发音（en-US）播放引擎 */
export function speakEnglishWord(text: string, options?: SpeakUSOptions): void {
  speakUSWord(text, options)
}
