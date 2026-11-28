import type { WtOcrImageInput, WtOcrImageResult } from '../../../shared/types/domain'
import { settingsRepo } from '../../db/repositories/settings.repository'
import { completeChat, type ChatMessage } from '../llm/openai.provider'
import { registerAbortController, releaseAbortController } from './agent-runtime'

const KNOWN_TEXT_ONLY_MODELS = [
  /^deepseek-chat$/i,
  /^deepseek-reasoner$/i,
  /^deepseek-v3/i,
  /^deepseek-r1/i,
  /^moonshot-v1-/i,
  /^glm-4-flash$/i,
  /^qwen-plus$/i,
  /^qwen-turbo$/i
]

const MULTIMODAL_MODEL_RE =
  /(vl|vision|4v|4\.\d+v|glm-\d+(?:\.\d+)?v|4o|gemini|claude-(?:3|4|sonnet-4|opus-4|haiku-4)|gpt-(?:4o|4\.1|5)|(?:^|[/-])o4(?:-|$))/i

function isKnownTextOnlyModel(model: string): boolean {
  const m = model.trim()
  if (!m) return false
  if (MULTIMODAL_MODEL_RE.test(m)) return false
  return KNOWN_TEXT_ONLY_MODELS.some((re) => re.test(m))
}

function buildVisionNotSupportedError(model: string): Error {
  return new Error(
    `[VISION_NOT_SUPPORTED] 当前模型「${model}」不支持图像识别。请打开右上角「模型与设置 → 手写识图视觉模型（可选）」，填写支持识图的模型（推荐硅基流动 Qwen/Qwen2.5-VL-72B-Instruct 或智谱 glm-4v-flash）。`
  )
}

export function parseHandwritingOcrOutput(raw: string): { transcript: string; diagnosis: string } {
  const tMatch = /===TRANSCRIPT_START===([\s\S]*?)===TRANSCRIPT_END===/i.exec(raw)
  const dMatch = /===DIAGNOSIS_START===([\s\S]*?)===DIAGNOSIS_END===/i.exec(raw)

  if (tMatch) {
    return {
      transcript: tMatch[1]!.trim(),
      diagnosis: dMatch ? dMatch[1]!.trim() : ''
    }
  }

  // 兜底：若模型未严格包裹标签，尝试按“卷面”标题切分
  const diagHeading = raw.search(/(?:^|\n)#{1,3}\s*.*(?:卷面|书写诊断)/)
  if (diagHeading >= 0) {
    return {
      transcript: raw
        .slice(0, diagHeading)
        .replace(/^(?:#{1,3}\s*.*转录.*\n)/i, '')
        .trim(),
      diagnosis: raw.slice(diagHeading).trim()
    }
  }

  return {
    transcript: raw.trim(),
    diagnosis: ''
  }
}

export async function recognizeHandwritingImage(
  input: WtOcrImageInput
): Promise<WtOcrImageResult> {
  const dataUrl = input.imageDataUrl.trim()
  if (!/^data:image\/(?:jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i.test(dataUrl)) {
    throw new Error('[VALIDATION] 仅支持 JPEG / PNG / WebP 格式的图片 Data URL')
  }

  const creds = settingsRepo.getVisionAiCredentials()
  if (!creds.apiKey) {
    throw new Error('[NO_API_KEY] 未配置 API Key，请先点击右上角「模型与设置」填写密钥')
  }

  if (isKnownTextOnlyModel(creds.model)) {
    throw buildVisionNotSupportedError(creds.model)
  }

  const taskLabel = input.taskType === 'translation' ? '英语段落翻译（汉译英）' : '英语作文（Writing）'

  const systemPrompt = `你是一位经验丰富的大学英语四六级（CET-4/CET-6）阅卷 OCR 与卷面诊断专家。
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

  const messages: ChatMessage[] = [
    { role: 'system', content: systemPrompt },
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
            url: dataUrl,
            detail: 'high'
          }
        }
      ]
    }
  ]

  const requestId = input.requestId?.trim()
  const controller = requestId ? registerAbortController(requestId) : undefined

  let rawMarkdown: string
  try {
    rawMarkdown = await completeChat({
      baseUrl: creds.baseUrl,
      apiKey: creds.apiKey,
      model: creds.model,
      messages,
      temperature: 0.1,
      maxTokens: 4096,
      timeoutMs: 75_000,
      maxRetries: 2,
      signal: controller?.signal
    })
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    if (/(image_url|vision|multimodal|not support|unknown variant|invalid.*content)/i.test(msg)) {
      throw buildVisionNotSupportedError(creds.model)
    }
    throw err
  } finally {
    if (requestId && controller) {
      releaseAbortController(requestId, controller)
    }
  }

  const parsed = parseHandwritingOcrOutput(rawMarkdown)
  return {
    transcript: parsed.transcript,
    diagnosis: parsed.diagnosis,
    rawMarkdown,
    model: creds.model
  }
}
