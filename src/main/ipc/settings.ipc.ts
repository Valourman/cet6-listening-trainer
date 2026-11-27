import { ipcMain } from 'electron'
import { z } from 'zod'
import { IPC } from '../../shared/ipc-channels'
import { settingsRepo } from '../db/repositories/settings.repository'
import { guard, ipcFail } from '../utils/errors'
import type { AiConfigInput } from '../../shared/types/domain'

/**
 * `settings:set` 的直写白名单。
 *
 * 只有不需要额外处理（加密、净化、类型转换）的键才允许走这条通用通道：
 * `ai.apiKey` 必须经 `settings:setAiConfig` 的 encryptSecret 路径落库，
 * 否则渲染层可写入明文密钥，也能塞任意 key 把 settings 表当键值存储用。
 */
const DIRECT_WRITABLE_KEYS = new Set([
  'ai.baseUrl',
  'ai.model',
  'ai.temperature',
  'ai.visionModel',
  'ai.visionBaseUrl',
  'vocab.activeBook',
  'vocab.dailyNewLimit'
])
const UI_KEY_PREFIX = 'ui.'

function assertValidHttpUrl(raw: string, fieldName: string): void {
  const trimmed = raw.trim()
  if (!trimmed) return
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    ipcFail('VALIDATION', `${fieldName} 不是合法的 URL`)
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    ipcFail('VALIDATION', `${fieldName} 仅支持 http/https 协议`)
  }
}

const aiConfigInputSchema = z.object({
  baseUrl: z.string().optional(),
  apiKey: z.string().optional(),
  model: z.string().optional(),
  temperature: z.number().finite().min(0).max(2).optional(),
  visionModel: z.string().optional(),
  visionBaseUrl: z.string().optional(),
  visionApiKey: z.string().optional()
})

function assertReadableSetting(key: unknown): asserts key is string {
  if (typeof key !== 'string' || key.length === 0) {
    ipcFail('VALIDATION', 'settings:get 需要非空字符串 key')
  }
  if (key === 'ai.apiKey' || key === 'ai.visionApiKey') {
    ipcFail('VALIDATION', `${key} 不允许直读，请使用 settings:getPublicAiConfig`)
  }
}

function assertWritableSetting(key: string, value: unknown): void {
  if (typeof key !== 'string' || key.length === 0) {
    ipcFail('VALIDATION', 'settings:set 需要非空字符串 key')
  }
  if (key === 'ai.apiKey' || key === 'ai.visionApiKey') {
    ipcFail('VALIDATION', `${key} 不允许直写，请使用 settings:setAiConfig`)
  }
  const isUiKey = key.startsWith(UI_KEY_PREFIX) && key.length > UI_KEY_PREFIX.length
  if (!DIRECT_WRITABLE_KEYS.has(key) && !isUiKey) {
    ipcFail('VALIDATION', `不允许写入设置项：${key}`)
  }
  if (typeof value !== 'string') {
    ipcFail('VALIDATION', `设置项 ${key} 的值必须是字符串`)
  }
  if (key === 'ai.baseUrl' || key === 'ai.visionBaseUrl') {
    assertValidHttpUrl(value, key)
  }
}

export function registerSettingsIpc(): void {
  ipcMain.handle(IPC.SETTINGS_GET, (_e, raw: { key?: unknown } | undefined) =>
    guard(() => {
      assertReadableSetting(raw?.key)
      return settingsRepo.get(raw.key)
    })
  )

  ipcMain.handle(IPC.SETTINGS_SET, (_e, raw: unknown) =>
    guard(() => {
      if (!raw || typeof raw !== 'object') {
        ipcFail('VALIDATION', 'settings:set 需要包含 key 与 value 的对象')
      }
      const { key, value } = raw as { key?: unknown; value?: unknown }
      if (typeof key !== 'string') {
        ipcFail('VALIDATION', 'settings:set 需要非空字符串 key')
      }
      assertWritableSetting(key, value)
      settingsRepo.set(key, value as string)
    })
  )

  ipcMain.handle(IPC.SETTINGS_GET_PUBLIC_AI_CONFIG, () =>
    guard(() => settingsRepo.getPublicAiConfig())
  )

  ipcMain.handle(IPC.SETTINGS_SET_AI_CONFIG, (_e, raw: unknown) =>
    guard(() => {
      const parsed = aiConfigInputSchema.safeParse(raw)
      if (!parsed.success) {
        ipcFail('VALIDATION', 'AI 配置参数不合法')
      }
      const input: AiConfigInput = parsed.data
      if (input.baseUrl !== undefined) {
        assertValidHttpUrl(input.baseUrl, 'baseUrl')
      }
      if (input.visionBaseUrl !== undefined) {
        assertValidHttpUrl(input.visionBaseUrl, 'visionBaseUrl')
      }
      settingsRepo.setAiConfig(input)
      return settingsRepo.getPublicAiConfig()
    })
  )
}
