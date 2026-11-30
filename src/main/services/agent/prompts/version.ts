import { createHash } from 'node:crypto'

/**
 * 基于 Prompt 模板正文 SHA-256 前 8 位自动派生版本标签（如 `q-explain-3f8a12c9`）。
 * 只要模板文字有改动，版本号自动递增失效旧缓存，避免「改词忘升版本号」。
 */
export function derivePromptVersion(prefix: string, ...templates: string[]): string {
  const hash = createHash('sha256').update(templates.join('\n---\n')).digest('hex').slice(0, 8)
  return `${prefix}-${hash}`
}
