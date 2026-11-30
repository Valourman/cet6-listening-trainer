/**
 * 写译 AI 批改「机器可读评分元数据块」清洗与分值提取共享工具（主/渲染进程共用）。
 *
 * 约定：
 * - Prompt 要求模型在正文最末尾输出：
 *   ### 5. 【机器可读评分元数据（必须输出）】
 *   ```json
 *   {"score106": 85.2, "raw15": 12}
 *   ```
 * - 后端解析分值落库前，以及前端流式展示/历史回显/复制/导出前，统一调用
 *   `stripGradingMetaBlock()` 剥离该机器段落，绝不把内部 JSON 裸露给考生。
 */

const META_HEADING_RE =
  /\n*#{1,6}\s*(?:\d+[.、．]\s*)?【?机器可读评分元数据[^\n]*[\s\S]*$/
const STREAMING_PARTIAL_HEADING_RE =
  /\n*#{1,6}\s*(?:\d+[.、．]\s*)?【?机器可读评分[^\n]*$/
const TRAILING_SCORE_FENCE_RE =
  /\n*```(?:json)?\s*\{\s*"(?:score106|raw15)"[\s\S]*?```\s*$/i
const TRAILING_OPEN_SCORE_FENCE_RE =
  /\n*```(?:json)?\s*(?:\{\s*"(?:score106|raw15)"[\s\S]*)?$/i

/**
 * 剥离写译批改正文末尾的机器可读评分元数据标题段及 JSON 代码块。
 * @param markdown 原始批改 Markdown 文本
 * @param options.streaming 流式阶段设为 true，额外截断末尾尚未闭合的元数据标题/代码块前缀
 */
export function stripGradingMetaBlock(
  markdown: string,
  options: { streaming?: boolean } = {}
): string {
  if (!markdown) return ''
  let text = markdown.replace(/\r\n/g, '\n')

  // 1. 优先裁掉显式「机器可读评分元数据」标题及之后全部内容
  if (META_HEADING_RE.test(text)) {
    text = text.replace(META_HEADING_RE, '')
  }

  // 2. 若模型省略了标题、仅在文末输出了含 score106/raw15 的 fenced 代码块，一并剥离
  if (TRAILING_SCORE_FENCE_RE.test(text)) {
    text = text.replace(TRAILING_SCORE_FENCE_RE, '')
  }

  // 3. 流式输出中途：隐藏正在逐字吐出的元数据标题行或未闭合 JSON 代码块
  if (options.streaming) {
    if (STREAMING_PARTIAL_HEADING_RE.test(text)) {
      text = text.replace(STREAMING_PARTIAL_HEADING_RE, '')
    }
    const openFenceMatch = TRAILING_OPEN_SCORE_FENCE_RE.exec(text)
    if (openFenceMatch && openFenceMatch[0].includes('score106')) {
      text = text.slice(0, openFenceMatch.index)
    } else if (/\n*```(?:json)?\s*\{\s*"?(?:sc|sco|scor|score|score1|score10|ra|raw|raw1)?$/i.test(text)) {
      text = text.replace(
        /\n*```(?:json)?\s*\{\s*"?(?:sc|sco|scor|score|score1|score10|ra|raw|raw1)?$/i,
        ''
      )
    }
  }

  return text.trimEnd()
}

/**
 * 前后端共享的 106.5 分制估算分提取器（优先 JSON 元数据倒序匹配，兜底 Markdown 正则）。
 * 保证主进程落库分值与前端顶部估算分徽章口径 100% 一致。
 */
export function extractScoreFromGradingText(text: string): number | null {
  if (!text) return null

  // 1. 收集全部 fenced 代码块并倒序匹配（避免被正文前面的示例 JSON 截胡）
  const fencedRe = /```(?:json)?\s*([\s\S]*?)```/gi
  const blocks: string[] = []
  let m: RegExpExecArray | null
  while ((m = fencedRe.exec(text)) !== null) {
    if (m[1]) blocks.push(m[1].trim())
  }
  for (let i = blocks.length - 1; i >= 0; i--) {
    const raw = blocks[i]!
    if (!raw.startsWith('{') || !raw.endsWith('}')) continue
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>
      if (!parsed || typeof parsed !== 'object') continue
      const s106 = toFiniteNumber(parsed.score106)
      if (s106 !== null && s106 >= 0 && s106 <= 106.5) {
        return Math.round(s106 * 10) / 10
      }
      const r15 = toFiniteNumber(parsed.raw15)
      if (r15 !== null && r15 >= 0 && r15 <= 15) {
        return Math.round(((r15 / 15) * 106.5) * 10) / 10
      }
    } catch {
      // ignore non-json block
    }
  }

  // 2. 正则兜底：106.5 分制
  const direct =
    /(\d{1,3}(?:\.\d+)?)\s*(?:分)?\s*[/／]\s*106\.5/i.exec(text) ??
    /(?:估算总分|估算分|得分|折合|总分)[^0-9\n]{0,12}(\d{1,3}(?:\.\d+)?)\s*(?:分)?\s*(?:[/／]\s*106\.5|（\s*满分\s*106\.5)?/i.exec(
      text
    )
  if (direct) {
    const val = Number(direct[1])
    if (Number.isFinite(val) && val >= 0 && val <= 106.5) {
      return Math.round(val * 10) / 10
    }
  }

  // 3. 正则兜底：原始 15 分制折算
  const raw15 = /(\d{1,2}(?:\.\d+)?)\s*(?:分)?\s*[/／]\s*15(?:\.0)?\b/i.exec(text)
  if (raw15) {
    const val = Number(raw15[1])
    if (Number.isFinite(val) && val >= 0 && val <= 15) {
      return Math.round(((val / 15) * 106.5) * 10) / 10
    }
  }

  return null
}

function toFiniteNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value.trim())
    if (Number.isFinite(n)) return n
  }
  return null
}
