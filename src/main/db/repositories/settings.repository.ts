import type Database from 'better-sqlite3'
import { getDb } from '../index'
import {
  encryptSecret,
  decryptSecret,
  getSecretStorageMode,
  maskApiKey
} from '../../utils/secure-storage'
import { ipcFail } from '../../utils/errors'
import { cleanApiKey } from '../../../shared/key-sanitizer'
import type { AiConfigInput, AiPublicConfig } from '../../../shared/types/domain'

export interface SettingsRepository {
  get(key: string): string | null
  set(key: string, value: string): void
  getPublicAiConfig(): AiPublicConfig
  setAiConfig(input: AiConfigInput): void
  getAiCredentials(): {
    baseUrl: string
    apiKey: string
    model: string
    temperature: number
  }
  getVisionAiCredentials(): {
    baseUrl: string
    apiKey: string
    model: string
    temperature: number
    usesDedicatedVision: boolean
  }
}

const DEFAULT_BASE_URL = 'https://api.deepseek.com/v1'
const DEFAULT_MODEL = 'deepseek-chat'
const DEFAULT_TEMP = 0.3

function assertValidTemperature(value: number): void {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 2) {
    ipcFail('VALIDATION', 'temperature 必须是 0 到 2 之间的有限数字')
  }
}

function parseTemperatureOrDefault(raw: string | null): number {
  if (!raw) return DEFAULT_TEMP
  const parsed = Number(raw)
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 2) return DEFAULT_TEMP
  return parsed
}

export function createSettingsRepository(db: Database.Database): SettingsRepository {
  const selectStmt = db.prepare<[string], { value: string }>(
    'SELECT value FROM settings WHERE key = ?'
  )
  const upsertStmt = db.prepare<[string, string, string]>(
    `INSERT INTO settings (key, value, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
  )
  const deleteStmt = db.prepare<[string]>('DELETE FROM settings WHERE key = ?')

  function setValue(key: string, value: string): void {
    if (key === 'ai.temperature') {
      const trimmed = value.trim()
      if (!trimmed) {
        ipcFail('VALIDATION', 'temperature 必须是 0 到 2 之间的有限数字')
      }
      assertValidTemperature(Number(trimmed))
    }
    upsertStmt.run(key, value, new Date().toISOString())
  }

  return {
    get(key: string): string | null {
      const row = selectStmt.get(key)
      return row ? row.value : null
    },

    set(key: string, value: string): void {
      setValue(key, value)
    },

    getPublicAiConfig(): AiPublicConfig {
      const baseUrl = this.get('ai.baseUrl') || DEFAULT_BASE_URL
      const model = this.get('ai.model') || DEFAULT_MODEL
      const temperature = parseTemperatureOrDefault(this.get('ai.temperature'))

      const rawKeyCipher = this.get('ai.apiKey')
      const apiKey = rawKeyCipher ? decryptSecret(rawKeyCipher) : ''
      const hasKey = apiKey.trim().length > 0
      const maskedKey = hasKey ? maskApiKey(apiKey) : ''
      const keyStorageMode = hasKey ? getSecretStorageMode(rawKeyCipher) : 'none'

      const visionModel = this.get('ai.visionModel') || ''
      const visionBaseUrl = this.get('ai.visionBaseUrl') || ''
      const rawVisionCipher = this.get('ai.visionApiKey')
      const visionApiKey = rawVisionCipher ? decryptSecret(rawVisionCipher) : ''
      const hasVisionKey = visionApiKey.trim().length > 0
      const maskedVisionKey = hasVisionKey ? maskApiKey(visionApiKey) : ''
      const visionKeyStorageMode = hasVisionKey
        ? getSecretStorageMode(rawVisionCipher)
        : 'none'

      return {
        baseUrl,
        hasKey,
        maskedKey,
        keyStorageMode,
        model,
        temperature,
        visionModel,
        visionBaseUrl,
        hasVisionKey,
        maskedVisionKey,
        visionKeyStorageMode
      }
    },

    setAiConfig(input: AiConfigInput): void {
      if (input.temperature !== undefined) {
        assertValidTemperature(input.temperature)
      }

      const applyTx = db.transaction(() => {
        if (input.baseUrl !== undefined) {
          setValue('ai.baseUrl', input.baseUrl.trim().replace(/\/+$/, ''))
        }
        if (input.model !== undefined) {
          setValue('ai.model', input.model.trim())
        }
        if (input.temperature !== undefined) {
          setValue('ai.temperature', String(input.temperature))
        }
        if (input.apiKey !== undefined) {
          const sanitized = cleanApiKey(input.apiKey)
          if (sanitized.length > 0) {
            setValue('ai.apiKey', encryptSecret(sanitized))
          } else {
            deleteStmt.run('ai.apiKey')
          }
        }
        if (input.visionModel !== undefined) {
          const trimmed = input.visionModel.trim()
          if (trimmed) {
            setValue('ai.visionModel', trimmed)
          } else {
            deleteStmt.run('ai.visionModel')
          }
        }
        if (input.visionBaseUrl !== undefined) {
          const trimmed = input.visionBaseUrl.trim().replace(/\/+$/, '')
          if (trimmed) {
            setValue('ai.visionBaseUrl', trimmed)
          } else {
            deleteStmt.run('ai.visionBaseUrl')
          }
        }
        if (input.visionApiKey !== undefined) {
          const sanitized = cleanApiKey(input.visionApiKey)
          if (sanitized.length > 0) {
            setValue('ai.visionApiKey', encryptSecret(sanitized))
          } else {
            deleteStmt.run('ai.visionApiKey')
          }
        }
      })

      applyTx()
    },

    getAiCredentials(): {
      baseUrl: string
      apiKey: string
      model: string
      temperature: number
    } {
      const baseUrl = this.get('ai.baseUrl') || DEFAULT_BASE_URL
      const model = this.get('ai.model') || DEFAULT_MODEL
      const temperature = parseTemperatureOrDefault(this.get('ai.temperature'))

      const rawKeyCipher = this.get('ai.apiKey')
      const apiKey = rawKeyCipher ? decryptSecret(rawKeyCipher) : ''

      return {
        baseUrl,
        apiKey,
        model,
        temperature
      }
    },

    getVisionAiCredentials(): {
      baseUrl: string
      apiKey: string
      model: string
      temperature: number
      usesDedicatedVision: boolean
    } {
      const base = this.getAiCredentials()
      const visionModel = (this.get('ai.visionModel') || '').trim()
      const visionBaseUrl = (this.get('ai.visionBaseUrl') || '').trim()
      const rawVisionCipher = this.get('ai.visionApiKey')
      const visionApiKey = rawVisionCipher ? decryptSecret(rawVisionCipher).trim() : ''

      const usesDedicatedVision = Boolean(visionModel || visionBaseUrl || visionApiKey)
      return {
        baseUrl: visionBaseUrl || base.baseUrl,
        apiKey: visionApiKey || base.apiKey,
        model: visionModel || base.model,
        temperature: base.temperature,
        usesDedicatedVision
      }
    }
  }
}

let cachedDb: Database.Database | null = null
let singleton: SettingsRepository | null = null

function repo(): SettingsRepository {
  const currentDb = getDb()
  if (!singleton || cachedDb !== currentDb) {
    cachedDb = currentDb
    singleton = createSettingsRepository(currentDb)
  }
  return singleton
}

export const settingsRepo: SettingsRepository = {
  get: (k) => repo().get(k),
  set: (k, v) => repo().set(k, v),
  getPublicAiConfig: () => repo().getPublicAiConfig(),
  setAiConfig: (i) => repo().setAiConfig(i),
  getAiCredentials: () => repo().getAiCredentials(),
  getVisionAiCredentials: () => repo().getVisionAiCredentials()
}
