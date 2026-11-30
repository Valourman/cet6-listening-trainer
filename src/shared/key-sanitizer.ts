/**
 * API Key 与请求参数清洗、智能容错及服务商识别工具
 */

export interface ApiKeyInspectResult {
  cleaned: string
  hadModifications: boolean
  removedBearer: boolean
  removedQuotes: boolean
  removedZeroWidth: boolean
  removedWhitespace: boolean
  warning?: string
}

const QUOTE_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ['"', '"'],
  ["'", "'"],
  ['`', '`'],
  ['“', '”'],
  ['‘', '’']
]

/**
 * 移除 ASCII 控制字符（U+0000–U+001F, U+007F），避免构造 HTTP Header 时抛出 TypeError。
 * 当 `preserveWhitespace` 为 true 时保留 `\t`、`\n`、`\r`，便于前缀正则先按空白分割。
 */
function stripAsciiControlChars(input: string, preserveWhitespace = false): string {
  let out = ''
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i)
    const isCtrl = code <= 0x1f || code === 0x7f
    if (isCtrl) {
      if (preserveWhitespace && (code === 0x09 || code === 0x0a || code === 0x0d)) {
        out += input[i]
      }
      continue
    }
    out += input[i]
  }
  return out
}

function stripOuterQuotePairs(input: string): string {
  let value = input
  for (const [open, close] of QUOTE_PAIRS) {
    if (value.length >= 2 && value.startsWith(open) && value.endsWith(close)) {
      value = value.slice(1, -1)
    }
  }
  return value
}

/**
 * 彻底清洗用户复制粘贴的 API 密钥，移除常见的格式污染：
 * 1. 前置命令/环境变量声明：如 export DEEPSEEK_API_KEY=..., API_KEY=...
 * 2. HTTP 协议前缀：如 Authorization: Bearer ..., Bearer ...
 * 3. 包裹的单双引号、反引号、中文引号：“...”、‘...’（含嵌套如 export API_KEY="Bearer sk-..."）
 * 4. 零宽字符、BOM（U+200B/U+200C/U+200D/U+FEFF 等）与 ASCII 控制字符（U+0000–U+001F, U+007F）
 * 5. 全角空格、不换行空格（U+3000/U+00A0）及换行符
 */
export function cleanApiKey(raw: string): string {
  if (!raw) return ''

  // 1. 先剔除零宽字符、BOM 与非空白 ASCII 控制字符，保留空白供前缀分隔匹配
  let key = raw.replace(/[\u200B-\u200D\uFEFF\u200E\u200F\u00AD]/g, '')
  key = stripAsciiControlChars(key, true)

  // 2. 循环剥离外层成对引号与 export / *_KEY= / Authorization: / Bearer 前缀，直至收敛
  for (let pass = 0; pass < 16; pass++) {
    const prev = key
    key = key.replace(/^[\s\u3000\u00A0]+|[\s\u3000\u00A0]+$/g, '')
    key = stripOuterQuotePairs(key)
    key = key.replace(/^[\s\u3000\u00A0]+|[\s\u3000\u00A0]+$/g, '')
    key = key.replace(/^(?:export[\s\u3000\u00A0]+)?[a-zA-Z0-9_]*key[\s\u3000\u00A0]*[:=][\s\u3000\u00A0]*/i, '')
    key = key.replace(/^export[\s\u3000\u00A0]+/i, '')
    key = key.replace(/^authorization[\s\u3000\u00A0]*:[\s\u3000\u00A0]*/i, '')
    key = key.replace(/^bearer[\s\u3000\u00A0]+/i, '')
    if (key === prev) break
  }

  // 3. 去除首尾及内部无意复制的空白符、换行符（包含全角空格 U+3000、不换行空格 U+00A0）
  key = key.replace(/[\s\u3000\u00A0\r\n\t]/g, '')

  // 4. 彻底剔除所有残余 ASCII 控制字符与不成对首尾引号
  key = stripAsciiControlChars(key, false)
  key = key.replace(/^["'`“”‘’]+|["'`“”‘’]+$/g, '')

  return key
}

/**
 * 分析用户输入的 API Key 并给出诊断与清洗后的值
 */
export function inspectApiKey(raw: string): ApiKeyInspectResult {
  const trimmed = raw.trim()
  const removedBearer = /(?:^|["'`“”‘’\s:=])bearer[\s\u3000\u00A0]+/i.test(trimmed)
  const removedQuotes = /^["'`“”‘’]|["'`“”‘’]$/.test(trimmed)
  const removedZeroWidth = /[\u200B-\u200D\uFEFF\u200E\u200F\u00AD]/.test(raw)
  const removedWhitespace = /[\s\u3000\u00A0\r\n\t]/.test(raw)

  const cleaned = cleanApiKey(raw)
  const hadModifications = raw !== cleaned

  let warning: string | undefined
  if (removedBearer) {
    warning = '已自动为您移除多余的 Bearer 前缀'
  } else if (removedQuotes) {
    warning = '已自动为您移除多余的包裹引号'
  } else if (removedZeroWidth) {
    warning = '已自动为您剔除不可见的零宽空白字符'
  }

  return {
    cleaned,
    hadModifications,
    removedBearer,
    removedQuotes,
    removedZeroWidth,
    removedWhitespace,
    warning
  }
}

/**
 * 友好化 401 认证失败等典型 API 错误信息，给出明确的排查指引
 */
export function formatApiErrorMessage(
  status: number,
  rawMessage: string,
  baseUrl?: string
): string {
  if (status === 401) {
    let guide = 'API 密钥认证失败（HTTP 401：密钥无效或未授权）。'
    const lower = rawMessage.toLowerCase()
    const urlLower = (baseUrl || '').toLowerCase()

    if (
      lower.includes('api key') ||
      lower.includes('authentication') ||
      lower.includes('invalid')
    ) {
      if (urlLower.includes('deepseek.com')) {
        guide +=
          '\n【排查建议】当前接口为 DeepSeek 官方，请确认：' +
          '\n1. 填入的是 DeepSeek 官方控制台生成的密钥，而非硅基流动、阿里云百炼或 OpenAI 密钥；' +
          '\n2. 若您使用的是第三方代理或聚合平台（如硅基流动），请在上方切换对应的接口地址；' +
          '\n3. 确认密钥未在服务商控制台被停用或删除。'
      } else {
        guide +=
          '\n【排查建议】请确认当前填写的密钥属于所选服务商，且在控制台处于启用状态且账户有余额。'
      }
    }
    return `${guide}\n（服务商返回：${rawMessage}）`
  }

  if (status === 404) {
    return `接口地址不存在（HTTP 404）。请检查 Base URL 是否正确（服务商返回：${rawMessage}）`
  }

  if (status === 429) {
    return `请求过于频繁或账户额度耗尽（HTTP 429）。请检查账户余额或稍后重试。（服务商返回：${rawMessage}）`
  }

  if (status === 500 || status === 502 || status === 503 || status === 504) {
    return `模型服务端暂时不可用或网关超时，请稍后重试（HTTP ${status}${rawMessage ? `：${rawMessage}` : ''}）`
  }

  return `HTTP ${status}: ${rawMessage}`
}
