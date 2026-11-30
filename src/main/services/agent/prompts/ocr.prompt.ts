import { z } from 'zod'
import type { ChatMessage } from '../../llm/openai.provider'

export const OCR_SYSTEM_PROMPT = `你是一位经验丰富的大学英语四六级（CET-4/CET-6）阅卷 OCR 与卷面诊断专家。
你的任务是将考生手写英语答题纸照片进行**逐字母原样忠实转录（Verbatim Transcription）**，并对卷面书写质量做出诊断。

⚠️ 核心铁律（严禁自动纠错！）：
1. **绝对禁止替考生修正拼写、语法或标点错误！** 例如：考生手写 \`enviroment\` 必须原样输出 \`enviroment\`；写了 \`recieve\` 必须原样输出 \`recieve\`；写了 \`alot\` 必须原样输出 \`alot\`；主谓不一致（如 \`He go\`）、冠词缺失、大小写错误或逗号粘连都必须 100% 保留原貌，以便后续 AI 阅卷老师精准抓错扣分。
2. 遇到划掉/涂黑作废的文字不要转录进正文，只在卷面诊断中统计涂改次数；遇到完全无法辨认的涂改字迹，在原位置标注 \`[?]\`；对字迹模糊仅作有限度辨认的词在其后加 \`[?]\`。
3. 保留考生的自然分段换行；不要添加任何额外说明、序号或中文注释到转录正文中。

请严格按以下分隔标记格式输出（不要遗漏标记）：
===TRANSCRIPT_START===
（此处仅输出逐字母忠实转录的英文正文）
===TRANSCRIPT_END===

===DIAGNOSIS_START===
- **字迹辨识度**：清晰 / 尚可 / 较潦草（阅卷印象分预估：加分项 / 正常 / 存在扣分风险）
- **涂改与勾划统计**：约 X 处涂改
- **易混字母与连笔风险**：指出具体易导致阅卷误判的字母或单词（如 \`a/u\`、\`r/v\`、\`cl/d\`、\`n/u\` 不分、字母间距过密等；若书写工整可写“无明显混淆风险”）
- **考场卷面改进建议**：1~2 条简明可落地建议
===DIAGNOSIS_END===`

export function buildOcrMessages(taskLabel: string, imageDataUrl: string): ChatMessage[] {
  return [
    { role: 'system', content: OCR_SYSTEM_PROMPT },
    {
      role: 'user',
      content: [
        {
          type: 'text',
          text: `请对这张 CET-4/6「${taskLabel}」手写答题纸照片执行逐字母原样忠实转录与卷面诊断。`
        },
        {
          type: 'image_url',
          image_url: {
            url: imageDataUrl,
            detail: 'high'
          }
        }
      ]
    }
  ]
}

const ocrJsonSchema = z.object({
  transcript: z.string(),
  diagnosis: z.string().optional().default('')
})

const OCR_MARKER_RE = /===(?:TRANSCRIPT|DIAGNOSIS)_(?:START|END)===/gi

function cleanOcrMarkers(text: string): string {
  return text.replace(OCR_MARKER_RE, '').trim()
}

function tryParseOcrJson(rawJson: string): { transcript: string; diagnosis: string } | null {
  const trimmed = rawJson.trim()
  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) return null
  try {
    const parsed = ocrJsonSchema.safeParse(JSON.parse(trimmed))
    if (parsed.success) {
      return {
        transcript: cleanOcrMarkers(parsed.data.transcript),
        diagnosis: cleanOcrMarkers(parsed.data.diagnosis)
      }
    }
  } catch {
    // 忽略 JSON 解析失败
  }
  return null
}

function extractDiagnosisSection(text: string): string {
  const fullMatch = /===DIAGNOSIS_START===([\s\S]*?)===DIAGNOSIS_END===/i.exec(text)
  if (fullMatch) {
    return cleanOcrMarkers(fullMatch[1] ?? '')
  }
  const startOnly = /===DIAGNOSIS_START===([\s\S]*)$/i.exec(text)
  if (startOnly) {
    return cleanOcrMarkers(startOnly[1] ?? '')
  }
  return ''
}

/** 兼容分隔标记（含缺闭标记容错）、Fenced JSON（可省略 json 标签）与裸 JSON */
export function parseOcrStructuredOutput(raw: string): { transcript: string; diagnosis: string } {
  const tMatch = /===TRANSCRIPT_START===([\s\S]*?)===TRANSCRIPT_END===/i.exec(raw)
  if (tMatch) {
    return {
      transcript: cleanOcrMarkers(tMatch[1] ?? ''),
      diagnosis: extractDiagnosisSection(raw)
    }
  }

  // 容错：模型输出了 ===TRANSCRIPT_START=== 但漏掉 ===TRANSCRIPT_END===
  const tStartOnly = /===TRANSCRIPT_START===([\s\S]*)$/i.exec(raw)
  if (tStartOnly) {
    const afterStart = tStartOnly[1] ?? ''
    const diagStartIdx = afterStart.search(/===DIAGNOSIS_START===/i)
    if (diagStartIdx >= 0) {
      return {
        transcript: cleanOcrMarkers(afterStart.slice(0, diagStartIdx)),
        diagnosis: extractDiagnosisSection(afterStart.slice(diagStartIdx))
      }
    }
    const diagHeadingIdx = afterStart.search(/(?:^|\n)#{1,3}\s*.*(?:卷面|书写诊断)/)
    if (diagHeadingIdx >= 0) {
      return {
        transcript: cleanOcrMarkers(afterStart.slice(0, diagHeadingIdx)),
        diagnosis: cleanOcrMarkers(afterStart.slice(diagHeadingIdx))
      }
    }
    return {
      transcript: cleanOcrMarkers(afterStart),
      diagnosis: ''
    }
  }

  // 尝试从 ```json ... ``` 或无语言标签的 ``` ... ``` 代码块解析结构化输出
  const fencedRe = /```(?:json)?\s*([\s\S]*?)```/gi
  let fencedMatch: RegExpExecArray | null
  while ((fencedMatch = fencedRe.exec(raw)) !== null) {
    const parsed = tryParseOcrJson(fencedMatch[1] ?? '')
    if (parsed) return parsed
  }

  // 尝试直接解析裸 JSON（整段即 JSON 或首尾包裹了简短说明文字）
  const directJson = tryParseOcrJson(raw)
  if (directJson) return directJson

  const firstBrace = raw.indexOf('{')
  const lastBrace = raw.lastIndexOf('}')
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    const embeddedJson = tryParseOcrJson(raw.slice(firstBrace, lastBrace + 1))
    if (embeddedJson) return embeddedJson
  }

  const diagHeading = raw.search(/(?:^|\n)#{1,3}\s*.*(?:卷面|书写诊断)/)
  if (diagHeading >= 0) {
    return {
      transcript: cleanOcrMarkers(
        raw.slice(0, diagHeading).replace(/^(?:#{1,3}\s*.*转录.*\n)/i, '')
      ),
      diagnosis: cleanOcrMarkers(raw.slice(diagHeading))
    }
  }

  return {
    transcript: cleanOcrMarkers(raw),
    diagnosis: ''
  }
}
