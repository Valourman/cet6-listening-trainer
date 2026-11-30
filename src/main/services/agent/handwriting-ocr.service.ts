import type { WtOcrImageInput, WtOcrImageResult } from '../../../shared/types/domain'
import { settingsRepo } from '../../db/repositories/settings.repository'
import { completeChat, isLocalEndpoint } from '../llm/openai.provider'
import { registerAbortController, releaseAbortController } from './agent-runtime'
import { buildOcrMessages, parseOcrStructuredOutput } from './prompts/ocr.prompt'

const MAX_OCR_IMAGE_BYTES = 10 * 1024 * 1024

const DATA_URL_RE = /^data:image\/(?:jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=\s]+)$/i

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

const VISION_SIZE_OR_LIMIT_RE =
  /\b(?:size|limit|too large|exceed(?:ed|s)?|payload|max(?:imum)?|bytes?|mb|resolution|dimensions?|pixel|quota|rate|balance|token)\b/i

const VISION_NOT_SUPPORTED_RE =
  /(?:does not support (?:image|vision|multimodal)|not support(?:ed)?[\s\w]*(?:image|vision|multimodal)|unsupported[\s\w]*(?:image_url|vision|multimodal)|unknown variant [`'"]?image_url|invalid[\s\w]*image_url|model is not (?:a )?(?:vision|multimodal)|cannot (?:process|read) images?|content\b[^.\n]{0,30}\bmust be a string|(?:image_url|vision|multimodal)[\s\w]*(?:not support|unsupported|not allowed|invalid))/i

function isKnownTextOnlyModel(model: string): boolean {
  const m = model.trim()
  if (!m) return false
  const baseName = (m.split('/').pop() ?? m).trim()
  if (!baseName) return false
  if (MULTIMODAL_MODEL_RE.test(m) || MULTIMODAL_MODEL_RE.test(baseName)) return false
  return KNOWN_TEXT_ONLY_MODELS.some((re) => re.test(baseName))
}

function detectImageMagic(buf: Buffer): 'jpeg' | 'png' | 'webp' | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'jpeg'
  }
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'png'
  }
  if (
    buf.length >= 12 &&
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return 'webp'
  }
  return null
}

function validateAndNormalizeImageDataUrl(rawDataUrl: string): string {
  const trimmed = rawDataUrl.trim()
  const matched = DATA_URL_RE.exec(trimmed)
  if (!matched?.[1]) {
    throw new Error('[VALIDATION] 仅支持 JPEG / PNG / WebP 格式的图片 Data URL')
  }

  const cleanBase64 = matched[1].replace(/\s+/g, '')
  if (!cleanBase64 || cleanBase64.length % 4 === 1) {
    throw new Error('[VALIDATION] 图片 Base64 编码损坏或为空')
  }

  const estimatedBytes = Math.floor((cleanBase64.length * 3) / 4)
  if (estimatedBytes > MAX_OCR_IMAGE_BYTES + 4) {
    throw new Error('[VALIDATION] 图片体积超过 10MB 上限，请压缩后再上传')
  }

  const decoded = Buffer.from(cleanBase64, 'base64')
  if (decoded.length === 0) {
    throw new Error('[VALIDATION] 图片数据为空或已损坏')
  }
  if (decoded.length > MAX_OCR_IMAGE_BYTES) {
    throw new Error('[VALIDATION] 图片体积超过 10MB 上限，请压缩后再上传')
  }

  const magicFormat = detectImageMagic(decoded)
  if (!magicFormat) {
    throw new Error('[VALIDATION] 图片内容校验失败：文件头不是有效的 JPEG / PNG / WebP 图像')
  }

  return `data:image/${magicFormat};base64,${cleanBase64}`
}

function buildVisionNotSupportedError(model: string): Error {
  return new Error(
    `[VISION_NOT_SUPPORTED] 当前模型「${model}」不支持图像识别。请打开右上角「模型与设置 → 手写识图视觉模型（可选）」，填写支持识图的模型（推荐硅基流动 Qwen/Qwen2.5-VL-72B-Instruct 或智谱 glm-4v-flash）。`
  )
}

export function parseHandwritingOcrOutput(raw: string): { transcript: string; diagnosis: string } {
  return parseOcrStructuredOutput(raw)
}

export async function recognizeHandwritingImage(
  input: WtOcrImageInput
): Promise<WtOcrImageResult> {
  const dataUrl = validateAndNormalizeImageDataUrl(input.imageDataUrl)

  const creds = settingsRepo.getVisionAiCredentials()
  if (!creds.apiKey && !isLocalEndpoint(creds.baseUrl)) {
    throw new Error('[NO_API_KEY] 未配置 API Key，请先点击右上角「模型与设置」填写密钥')
  }

  if (isKnownTextOnlyModel(creds.model)) {
    throw buildVisionNotSupportedError(creds.model)
  }

  const taskLabel = input.taskType === 'translation' ? '英语段落翻译（汉译英）' : '英语作文（Writing）'
  const messages = buildOcrMessages(taskLabel, dataUrl)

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
      timeoutMs: 75_000,
      maxRetries: 2,
      signal: controller?.signal
    })
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    if (!VISION_SIZE_OR_LIMIT_RE.test(msg) && VISION_NOT_SUPPORTED_RE.test(msg)) {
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
