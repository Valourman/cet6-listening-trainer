import type Database from 'better-sqlite3'
import { getDb } from '../index'
import { encryptSecret, decryptSecret, maskApiKey } from '../../utils/secure-storage'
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

export function createSettingsRepository(db: Database.Database): SettingsRepository {
  return {
    get(key: string): string | null {
      const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as
        { value: string } | undefined
      return row ? row.value : null
    },

    set(key: string, value: string): void {
      const now = new Date().toISOString()
      db.prepare(
        `INSERT INTO settings (key, value, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
      ).run(key, value, now)
    },

    getPublicAiConfig(): AiPublicConfig {
      const baseUrl = this.get('ai.baseUrl') || DEFAULT_BASE_URL
      const model = this.get('ai.model') || DEFAULT_MODEL
      const tempStr = this.get('ai.temperature')
      const temperature = tempStr ? parseFloat(tempStr) : DEFAULT_TEMP

      const rawKeyCipher = this.get('ai.apiKey')
      const apiKey = rawKeyCipher ? decryptSecret(rawKeyCipher) : ''
      const hasKey = apiKey.trim().length > 0
      const maskedKey = hasKey ? maskApiKey(apiKey) : ''

      const visionModel = this.get('ai.visionModel') || ''
      const visionBaseUrl = this.get('ai.visionBaseUrl') || ''
      const rawVisionCipher = this.get('ai.visionApiKey')
      const visionApiKey = rawVisionCipher ? decryptSecret(rawVisionCipher) : ''
      const hasVisionKey = visionApiKey.trim().length > 0
      const maskedVisionKey = hasVisionKey ? maskApiKey(visionApiKey) : ''

      return {
        baseUrl,
        hasKey,
        maskedKey,
        model,
        temperature: isNaN(temperature) ? DEFAULT_TEMP : temperature,
        visionModel,
        visionBaseUrl,
        hasVisionKey,
        maskedVisionKey
      }
    },

    setAiConfig(input: AiConfigInput): void {
      if (input.baseUrl !== undefined) {
        this.set('ai.baseUrl', input.baseUrl.trim().replace(/\/+$/, ''))
      }
      if (input.model !== undefined) {
        this.set('ai.model', input.model.trim())
      }
      if (input.temperature !== undefined) {
        this.set('ai.temperature', String(input.temperature))
      }
      if (input.apiKey !== undefined) {
        const sanitized = cleanApiKey(input.apiKey)
        if (sanitized.length > 0) {
          this.set('ai.apiKey', encryptSecret(sanitized))
        } else {
          db.prepare('DELETE FROM settings WHERE key = ?').run('ai.apiKey')
        }
      }
      if (input.visionModel !== undefined) {
        const trimmed = input.visionModel.trim()
        if (trimmed) {
          this.set('ai.visionModel', trimmed)
        } else {
          db.prepare('DELETE FROM settings WHERE key = ?').run('ai.visionModel')
        }
      }
      if (input.visionBaseUrl !== undefined) {
        const trimmed = input.visionBaseUrl.trim().replace(/\/+$/, '')
        if (trimmed) {
          this.set('ai.visionBaseUrl', trimmed)
        } else {
          db.prepare('DELETE FROM settings WHERE key = ?').run('ai.visionBaseUrl')
        }
      }
      if (input.visionApiKey !== undefined) {
        const sanitized = cleanApiKey(input.visionApiKey)
        if (sanitized.length > 0) {
          this.set('ai.visionApiKey', encryptSecret(sanitized))
        } else {
          db.prepare('DELETE FROM settings WHERE key = ?').run('ai.visionApiKey')
        }
      }
    },

    getAiCredentials(): {
      baseUrl: string
      apiKey: string
      model: string
      temperature: number
    } {
      const baseUrl = this.get('ai.baseUrl') || DEFAULT_BASE_URL
      const model = this.get('ai.model') || DEFAULT_MODEL
      const tempStr = this.get('ai.temperature')
      const temperature = tempStr ? parseFloat(tempStr) : DEFAULT_TEMP

      const rawKeyCipher = this.get('ai.apiKey')
      const apiKey = rawKeyCipher ? decryptSecret(rawKeyCipher) : ''

      return {
        baseUrl,
        apiKey,
        model,
        temperature: isNaN(temperature) ? DEFAULT_TEMP : temperature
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

let singleton: SettingsRepository | null = null

function repo(): SettingsRepository {
  singleton ??= createSettingsRepository(getDb())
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
