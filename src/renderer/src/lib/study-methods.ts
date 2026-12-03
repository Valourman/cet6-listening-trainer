import type {
  SrsCurvePreset,
  VocabOrderPolicy,
  VocabQueuePolicy,
  VocabRequeuePolicy,
  VocabStudyMethod,
  WordbookCardMode,
  WordbookStudyMode
} from '@shared/types/domain'

export const DEFAULT_STUDY_METHOD_ID = 'preset-balanced'
export const MAX_CUSTOM_STUDY_METHODS = 12
export const MAX_STUDY_METHOD_NAME_LENGTH = 24
export const MAX_STUDY_METHOD_DESC_LENGTH = 120
export const DEFAULT_STUDY_SESSION_SIZE = 25
export const MIN_STUDY_SESSION_SIZE = 5
export const MAX_STUDY_SESSION_SIZE = 100

export const WORD_CARD_MODES: readonly WordbookCardMode[] = [
  'flashcard',
  'choice',
  'spelling',
  'reverse_choice',
  'listen_choice',
  'context_cloze'
] as const

export const STUDY_MODES: readonly WordbookStudyMode[] = [...WORD_CARD_MODES, 'mixed'] as const

export const PRESET_STUDY_METHODS: readonly VocabStudyMethod[] = [
  {
    id: 'preset-balanced',
    name: '均衡精研',
    description: '标准记忆曲线配合词卡回想，高频词优先，错词当场末尾复现巩固。',
    isPreset: true,
    mode: 'flashcard',
    mixedModes: ['flashcard', 'choice', 'listen_choice', 'spelling'],
    orderPolicy: 'freq_desc',
    queuePolicy: 'review_first',
    sessionSize: 25,
    srsPreset: 'standard',
    requeuePolicy: 'end_of_session',
    autoAddWrongToPersonal: true,
    autoAdvanceOnCorrect: false,
    showPhoneticOnFront: true,
    showExampleOnFront: false
  },
  {
    id: 'preset-listening',
    name: '听力磨耳流',
    description: '隐藏音标与拼写提示，专注听音辨义训练，艾宾浩斯节奏错词即刻重练。',
    isPreset: true,
    mode: 'listen_choice',
    mixedModes: ['listen_choice', 'spelling'],
    orderPolicy: 'freq_desc',
    queuePolicy: 'review_first',
    sessionSize: 20,
    srsPreset: 'ebbinghaus',
    requeuePolicy: 'immediate',
    autoAddWrongToPersonal: true,
    autoAdvanceOnCorrect: false,
    showPhoneticOnFront: false,
    showExampleOnFront: false
  },
  {
    id: 'preset-progressive',
    name: '四步渐进闯关',
    description: '识记词卡、听音选义、释义选词、拼写输出交替穿插，多维强化记忆。',
    isPreset: true,
    mode: 'mixed',
    mixedModes: ['flashcard', 'listen_choice', 'reverse_choice', 'spelling'],
    orderPolicy: 'freq_desc',
    queuePolicy: 'interleave',
    sessionSize: 20,
    srsPreset: 'ebbinghaus',
    requeuePolicy: 'immediate',
    autoAddWrongToPersonal: true,
    autoAdvanceOnCorrect: false,
    showPhoneticOnFront: true,
    showExampleOnFront: false
  },
  {
    id: 'preset-sprint',
    name: '考前极速冲刺',
    description: '大组量快节奏四选一刷词，答对自动切题，考前密集加固核心词义。',
    isPreset: true,
    mode: 'choice',
    mixedModes: ['choice', 'reverse_choice'],
    orderPolicy: 'freq_desc',
    queuePolicy: 'review_first',
    sessionSize: 40,
    srsPreset: 'sprint',
    requeuePolicy: 'end_of_session',
    autoAddWrongToPersonal: true,
    autoAdvanceOnCorrect: true,
    showPhoneticOnFront: true,
    showExampleOnFront: false
  }
] as const

export const STUDY_MODE_META: Record<
  WordbookStudyMode,
  { label: string; shortLabel: string; description: string }
> = {
  flashcard: {
    label: '记忆卡片',
    shortLabel: '词卡',
    description: '看英文主动回想释义，结合自我掌握度评级'
  },
  choice: {
    label: '看词选义',
    shortLabel: '英→中',
    description: '给出英文单词，从四个中文释义中快速辨析'
  },
  reverse_choice: {
    label: '看义选词',
    shortLabel: '中→英',
    description: '给出中文释义，逆向匹配对应的英文词条'
  },
  listen_choice: {
    label: '听音选义',
    shortLabel: '听选',
    description: '先听标准发音再选词义，强化听力辨音反应'
  },
  spelling: {
    label: '拼写默写',
    shortLabel: '拼写',
    description: '依据释义与发音拼写完整单词，夯实写作拼写'
  },
  context_cloze: {
    label: '语境填空',
    shortLabel: '语境',
    description: '结合真题例句语境补全目标词，无例句时自动回退选义'
  },
  mixed: {
    label: '多维混合',
    shortLabel: '混合',
    description: '按所选题型池轮转或混合出题，立体检验掌握度'
  }
}

export const ORDER_POLICY_OPTIONS: readonly {
  value: VocabOrderPolicy
  label: string
  description: string
}[] = [
  { value: 'freq_desc', label: '考频优先', description: '优先抽取真题高频核心词' },
  { value: 'sequential', label: '词表顺序', description: '按词书原定编排顺序依次学习' },
  { value: 'hard_first', label: '薄弱优先', description: '优先安排错误多或记忆难度高的词' },
  { value: 'random', label: '随机打乱', description: '随机抽取词条，避免固定顺序记忆惯性' }
] as const

export const QUEUE_POLICY_OPTIONS: readonly {
  value: VocabQueuePolicy
  label: string
  description: string
}[] = [
  { value: 'review_first', label: '先复习后新词', description: '先清空到期复习词，再补充新词' },
  { value: 'interleave', label: '新旧穿插', description: '复习词与新词交替穿插，保持新鲜感' },
  { value: 'new_first', label: '先新词后复习', description: '优先学习当日新词，再完成到期复习' },
  { value: 'review_only', label: '仅复习到期词', description: '本轮不引入新词，专注巩固到期记忆' },
  { value: 'new_only', label: '仅学新词', description: '暂不安排复习，专注扩充新词汇量' }
] as const

export const SRS_PRESET_OPTIONS: readonly {
  value: SrsCurvePreset
  label: string
  description: string
}[] = [
  { value: 'standard', label: '标准 SM-2', description: '经典间隔重复节奏（1 → 6 天起跳）' },
  { value: 'ebbinghaus', label: '艾宾浩斯', description: '前密后疏（1 → 2 → 4 → 7 → 15 天）' },
  { value: 'sprint', label: '考前冲刺', description: '更短复习回访间隔，适合考前高频过词' },
  { value: 'relaxed', label: '长线轻松', description: '拉长熟悉词间隔，降低日常复习负担' }
] as const

export const REQUEUE_POLICY_OPTIONS: readonly {
  value: VocabRequeuePolicy
  label: string
  description: string
}[] = [
  { value: 'end_of_session', label: '本轮末尾重练', description: '答错或遗忘的词移至当前队列末尾再练' },
  { value: 'immediate', label: '立即再练一次', description: '错词紧邻后移少量题位快速复现纠偏' },
  { value: 'none', label: '仅交由间隔调度', description: '本轮不重排，按记忆曲线安排下次复习' }
] as const

const PRESET_ID_SET = new Set(PRESET_STUDY_METHODS.map((m) => m.id))

export function isPresetStudyMethodId(id: string): boolean {
  return PRESET_ID_SET.has(id)
}

export function isWordbookCardMode(val: unknown): val is WordbookCardMode {
  return typeof val === 'string' && (WORD_CARD_MODES as readonly string[]).includes(val)
}

export function isWordbookStudyMode(val: unknown): val is WordbookStudyMode {
  return typeof val === 'string' && (STUDY_MODES as readonly string[]).includes(val)
}

export function isOrderPolicy(val: unknown): val is VocabOrderPolicy {
  return val === 'freq_desc' || val === 'sequential' || val === 'random' || val === 'hard_first'
}

export function isQueuePolicy(val: unknown): val is VocabQueuePolicy {
  return (
    val === 'review_first' ||
    val === 'new_first' ||
    val === 'interleave' ||
    val === 'review_only' ||
    val === 'new_only'
  )
}

export function isSrsCurvePreset(val: unknown): val is SrsCurvePreset {
  return val === 'standard' || val === 'ebbinghaus' || val === 'sprint' || val === 'relaxed'
}

export function isRequeuePolicy(val: unknown): val is VocabRequeuePolicy {
  return val === 'immediate' || val === 'end_of_session' || val === 'none'
}

export function clampStudySessionSize(raw: unknown, fallback = DEFAULT_STUDY_SESSION_SIZE): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return fallback
  const rounded = Math.round(raw)
  if (rounded < MIN_STUDY_SESSION_SIZE) return MIN_STUDY_SESSION_SIZE
  if (rounded > MAX_STUDY_SESSION_SIZE) return MAX_STUDY_SESSION_SIZE
  return rounded
}

export function sanitizeStudyMethodName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!trimmed) return null
  return trimmed.slice(0, MAX_STUDY_METHOD_NAME_LENGTH)
}

function sanitizeMixedModes(raw: unknown): WordbookCardMode[] {
  if (!Array.isArray(raw)) return ['flashcard', 'choice']
  const seen = new Set<WordbookCardMode>()
  const result: WordbookCardMode[] = []
  for (const item of raw) {
    if (isWordbookCardMode(item) && !seen.has(item)) {
      seen.add(item)
      result.push(item)
    }
  }
  return result.length > 0 ? result : ['flashcard', 'choice']
}

export function normalizeStudyMethod(
  input: Partial<VocabStudyMethod> & { id: string; name: string }
): VocabStudyMethod {
  const cleanName = sanitizeStudyMethodName(input.name) ?? '自定义方案'
  const cleanDesc =
    typeof input.description === 'string'
      ? input.description.trim().slice(0, MAX_STUDY_METHOD_DESC_LENGTH)
      : ''

  return {
    id: input.id.trim(),
    name: cleanName,
    description: cleanDesc,
    isPreset: Boolean(input.isPreset),
    mode: isWordbookStudyMode(input.mode) ? input.mode : 'flashcard',
    mixedModes: sanitizeMixedModes(input.mixedModes),
    orderPolicy: isOrderPolicy(input.orderPolicy) ? input.orderPolicy : 'freq_desc',
    queuePolicy: isQueuePolicy(input.queuePolicy) ? input.queuePolicy : 'review_first',
    sessionSize: clampStudySessionSize(input.sessionSize, DEFAULT_STUDY_SESSION_SIZE),
    srsPreset: isSrsCurvePreset(input.srsPreset) ? input.srsPreset : 'standard',
    requeuePolicy: isRequeuePolicy(input.requeuePolicy) ? input.requeuePolicy : 'end_of_session',
    autoAddWrongToPersonal:
      typeof input.autoAddWrongToPersonal === 'boolean' ? input.autoAddWrongToPersonal : true,
    autoAdvanceOnCorrect:
      typeof input.autoAdvanceOnCorrect === 'boolean' ? input.autoAdvanceOnCorrect : false,
    showPhoneticOnFront:
      typeof input.showPhoneticOnFront === 'boolean' ? input.showPhoneticOnFront : true,
    showExampleOnFront:
      typeof input.showExampleOnFront === 'boolean' ? input.showExampleOnFront : false,
    ...(typeof input.createdAt === 'string' && input.createdAt.trim()
      ? { createdAt: input.createdAt }
      : {}),
    ...(typeof input.updatedAt === 'string' && input.updatedAt.trim()
      ? { updatedAt: input.updatedAt }
      : {})
  }
}

export function sanitizeCustomStudyMethods(raw: unknown): VocabStudyMethod[] {
  if (!Array.isArray(raw)) return []
  const seenIds = new Set<string>()
  const result: VocabStudyMethod[] = []
  const now = new Date().toISOString()

  for (const item of raw) {
    if (result.length >= MAX_CUSTOM_STUDY_METHODS) break
    if (!item || typeof item !== 'object') continue
    const candidate = item as Record<string, unknown>
    const id = typeof candidate.id === 'string' ? candidate.id.trim() : ''
    if (!id || isPresetStudyMethodId(id) || seenIds.has(id)) continue
    const name = sanitizeStudyMethodName(candidate.name)
    if (!name) continue
    seenIds.add(id)

    const normalized = normalizeStudyMethod({
      ...(candidate as Partial<VocabStudyMethod>),
      id,
      name,
      isPreset: false,
      createdAt:
        typeof candidate.createdAt === 'string' && candidate.createdAt.trim()
          ? candidate.createdAt
          : now,
      updatedAt:
        typeof candidate.updatedAt === 'string' && candidate.updatedAt.trim()
          ? candidate.updatedAt
          : now
    })
    result.push(normalized)
  }

  return result
}

export function resolveActiveStudyMethod(
  activeId: string,
  customMethods: readonly VocabStudyMethod[]
): VocabStudyMethod {
  const trimmed = typeof activeId === 'string' ? activeId.trim() : ''
  if (trimmed) {
    const preset = PRESET_STUDY_METHODS.find((m) => m.id === trimmed)
    if (preset) return preset
    const custom = customMethods.find((m) => m.id === trimmed)
    if (custom) return custom
  }
  return PRESET_STUDY_METHODS[0]
}
