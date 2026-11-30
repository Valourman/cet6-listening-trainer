import { z } from 'zod'

export { stripGradingMetaBlock } from '../../../shared/grading-meta-strip'

/**
 * 写译 AI 批改的分值协议。
 *
 * 老做法是靠正则从 Markdown 里抓 `/ 106.5` 或 `/ 15`，模型换个换行或加个粗体就抓不到，
 * 直接导致 710 分合分失败。现在要求模型在正文末尾输出一个 Fenced JSON 元数据块：
 *
 * ```json
 * { "score106": 85.2, "raw15": 12, "dimensions": { "accuracy": 88, "grammar": 82 } }
 * ```
 *
 * 主进程先严格按 zod 校验该块（`extractGradingMeta`），失败再退回旧正则
 * （`extractEstimatedScore`），两层兜底保证「合分零丢分」。
 */

function optionalNumericScore(max: number) {
  return z.preprocess((val) => {
    if (val === undefined || val === null) return undefined
    if (typeof val === 'number') return val
    if (typeof val === 'string') {
      const trimmed = val.trim()
      if (!trimmed) return undefined
      return Number(trimmed)
    }
    return val
  }, z.number().finite().min(0).max(max).optional())
}

const gradingMetaSchema = z
  .object({
    score106: optionalNumericScore(106.5),
    raw15: optionalNumericScore(15),
    comment: z.string().max(500).optional()
  })
  .refine((d) => d.score106 !== undefined || d.raw15 !== undefined, {
    message: '评分元数据必须至少包含 score106 或 raw15'
  })

export type GradingMeta = z.infer<typeof gradingMetaSchema>

const FENCED_BLOCK_RE = /```(?:json)?\s*([\s\S]*?)```/gi

function tryParseJsonBlock(raw: string): unknown | null {
  const trimmed = raw.trim()
  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) return null
  try {
    return JSON.parse(trimmed)
  } catch {
    return null
  }
}

/** 从批改正文中收集全部 fenced 代码块并倒序匹配首个通过 zod 严格校验的 JSON 元数据；没有则返回 null */
export function extractGradingMeta(markdown: string): GradingMeta | null {
  FENCED_BLOCK_RE.lastIndex = 0
  const blocks: string[] = []
  let match: RegExpExecArray | null
  while ((match = FENCED_BLOCK_RE.exec(markdown)) !== null) {
    if (match[1]) blocks.push(match[1])
  }
  for (let i = blocks.length - 1; i >= 0; i--) {
    const parsed = tryParseJsonBlock(blocks[i]!)
    if (!parsed) continue
    const result = gradingMetaSchema.safeParse(parsed)
    if (result.success) return result.data
  }
  return null
}

/** 元数据块 → 106.5 分制分值（优先 score106，其次 raw15 折算） */
export function metaToScaledScore(meta: GradingMeta | null): number | null {
  if (!meta) return null
  if (typeof meta.score106 === 'number') {
    return Math.round(meta.score106 * 10) / 10
  }
  if (typeof meta.raw15 === 'number') {
    return Math.round(((meta.raw15 / 15) * 106.5) * 10) / 10
  }
  return null
}

/** 追加到写译批改 System Prompt 末尾，强制模型输出机器可读元数据块 */
export const GRADING_META_INSTRUCTION = `

### 5. 【机器可读评分元数据（必须输出）】
在正文**最末尾**追加一个 JSON 代码块，字段如下（不得增删字段名、不得写注释）：
\`\`\`json
{"score106": 85.2, "raw15": 12}
\`\`\`
- \`score106\`：106.5 分制估算总分（保留一位小数，0–106.5）。
- \`raw15\`：对应的原始 15 分档位（0–15，允许一位小数）。
两个字段必须与正文第 1 行给出的估算分完全一致。`
