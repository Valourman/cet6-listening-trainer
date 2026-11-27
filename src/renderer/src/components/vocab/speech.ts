/** 浏览器原生离线英语朗读（优先匹配 en-US / en-GB 本地语音包） */
export function speakEnglishWord(text: string): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return
  try {
    window.speechSynthesis.cancel()
    const u = new SpeechSynthesisUtterance(text)
    const voices = window.speechSynthesis.getVoices?.() ?? []
    const preferred =
      voices.find((v) => v.lang === 'en-US' && v.localService) ??
      voices.find((v) => v.lang === 'en-GB' && v.localService) ??
      voices.find((v) => /^en[-_](US|GB)/i.test(v.lang)) ??
      voices.find((v) => /^en/i.test(v.lang))
    if (preferred) {
      u.voice = preferred
      u.lang = preferred.lang
    } else {
      u.lang = 'en-US'
    }
    u.rate = 0.95
    window.speechSynthesis.speak(u)
  } catch {
    // 忽略语音不可用环境
  }
}
