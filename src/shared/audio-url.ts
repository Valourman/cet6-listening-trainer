/**
 * 本地音频自定义协议的 URL 约定 —— 主进程与渲染进程共用这一份，避免两边各拼一次。
 *
 * 形如：cet6-audio://local/?p=<encodeURIComponent(绝对路径)>
 * 路径放 query 而非 path：URL 规范化会改写 Windows 盘符、反斜杠和 %2F，
 * 而 query 参数原样保留，解析端 `searchParams.get('p')` 拿到的一定是原字符串。
 */

export const AUDIO_SCHEME = 'cet6-audio'

const AUDIO_HOST = 'local'

export function buildAudioUrl(absolutePath: string): string {
  return `${AUDIO_SCHEME}://${AUDIO_HOST}/?p=${encodeURIComponent(absolutePath)}`
}
