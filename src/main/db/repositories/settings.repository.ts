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

      return {
        baseUrl,
        hasKey,
        maskedKey,
        model,
        temperature: isNaN(temperature) ? DEFAULT_TEMP : temperature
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
  getAiCredentials: () => repo().getAiCredentials()
}
