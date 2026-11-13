import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import type Database from 'better-sqlite3'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { openDatabase } from '../src/main/db/client'
import { runMigrations } from '../src/main/db/migrator'
import { createSettingsRepository } from '../src/main/db/repositories/settings.repository'
import { createAiAnalysisRepository } from '../src/main/db/repositories/ai-analysis.repository'
import { encryptSecret, decryptSecret, maskApiKey } from '../src/main/utils/secure-storage'
import { normalizeBaseUrl, streamChat } from '../src/main/services/llm/openai.provider'

describe('M5 AI 助手单元测试', () => {
  let tmpDir: string
  let db: Database.Database

  beforeAll(() => {
    tmpDir = mkdtempSync(join(tmpdir(), 'cet6-test-m5-'))
    const dbPath = join(tmpDir, 'test-m5.db')
    db = openDatabase(dbPath)
    runMigrations(db, resolve('src/main/db/migrations'))
  })

  afterAll(() => {
    try {
      db.close()
    } finally {
      rmSync(tmpDir, { recursive: true, force: true })
    }
  })

  describe('1. 安全存储与脱敏', () => {
    it('加密与解密对称性', () => {
      const original = 'sk-test-secret-1234567890abcdef'
      const encrypted = encryptSecret(original)
      expect(encrypted).not.toBe(original)
      const decrypted = decryptSecret(encrypted)
      expect(decrypted).toBe(original)
    })

    it('空字符串保护', () => {
      expect(encryptSecret('')).toBe('')
      expect(decryptSecret('')).toBe('')
      expect(maskApiKey('')).toBe('')
    })

    it('API Key 掩码保护', () => {
      expect(maskApiKey('12345')).toBe('********')
      expect(maskApiKey('sk-12345678abcd')).toBe('sk-****abcd')
      expect(maskApiKey('sk-openai-key-99887766')).toBe('sk-****7766')
    })
  })

  describe('2. Settings 仓储', () => {
    it('读写基本设置与默认值', () => {
      const repo = createSettingsRepository(db)
      const def = repo.getPublicAiConfig()
      expect(def.baseUrl).toBe('https://api.deepseek.com/v1')
      expect(def.model).toBe('deepseek-chat')
      expect(def.hasKey).toBe(false)
      expect(def.maskedKey).toBe('')

      repo.setAiConfig({
        baseUrl: 'https://api.openai.com/v1/',
        model: 'gpt-4o-mini',
        apiKey: 'sk-proj-testkey12345678'
      })

      const updated = repo.getPublicAiConfig()
      expect(updated.baseUrl).toBe('https://api.openai.com/v1')
      expect(updated.model).toBe('gpt-4o-mini')
      expect(updated.hasKey).toBe(true)
      expect(updated.maskedKey).toBe('sk-****5678')

      const creds = repo.getAiCredentials()
      expect(creds.apiKey).toBe('sk-proj-testkey12345678')
      expect(creds.baseUrl).toBe('https://api.openai.com/v1')
    })

    it('传入空 apiKey 能够安全清空', () => {
      const repo = createSettingsRepository(db)
      repo.setAiConfig({ apiKey: '' })
      const conf = repo.getPublicAiConfig()
      expect(conf.hasKey).toBe(false)
      expect(conf.maskedKey).toBe('')
      expect(repo.getAiCredentials().apiKey).toBe('')
    })
  })

  describe('3. AI 解析缓存仓储', () => {
    it('错题解析与听力分析的缓存与版本隔离', () => {
      const repo = createAiAnalysisRepository(db)
      const targetId = 101
      const versionV1 = 'q-explain-v1'
      const model = 'deepseek-chat'
      const content = '## 考点解析\n选 C 的理由...'

      expect(repo.find('question', targetId, versionV1, model)).toBeNull()

      repo.save('question', targetId, versionV1, model, content)
      expect(repo.find('question', targetId, versionV1, model)).toBe(content)

      // 换个 model 应该未命中（隔离）
      expect(repo.find('question', targetId, versionV1, 'gpt-4o')).toBeNull()

      // 换个版本应该未命中
      expect(repo.find('question', targetId, 'q-explain-v2', model)).toBeNull()

      // 清理缓存
      repo.clearForTarget('question', targetId)
      expect(repo.find('question', targetId, versionV1, model)).toBeNull()
    })

    it('听力原文精讲 target_id 计算与缓存命中', () => {
      const repo = createAiAnalysisRepository(db)
      const paperId = 1
      const sectionA = 'A'
      const targetIdA = paperId * 100 + (sectionA.charCodeAt(0) - 64) // 101
      const targetIdB = paperId * 100 + ('B'.charCodeAt(0) - 64) // 102
      const promptVersion = 't-analyze-v1'
      const model = 'deepseek-chat'
      const content = '## 考点词汇精析\n1. comprehensive'

      expect(targetIdA).toBe(101)
      expect(targetIdB).toBe(102)

      expect(repo.find('transcript', targetIdA, promptVersion, model)).toBeNull()
      repo.save('transcript', targetIdA, promptVersion, model, content)
      expect(repo.find('transcript', targetIdA, promptVersion, model)).toBe(content)
      // 另一个 Section 未命中
      expect(repo.find('transcript', targetIdB, promptVersion, model)).toBeNull()
    })
  })

  describe('4. Provider 与流式协议', () => {
    it('normalizeBaseUrl 格式规范化', () => {
      expect(normalizeBaseUrl('https://api.deepseek.com/v1')).toBe(
        'https://api.deepseek.com/v1/chat/completions'
      )
      expect(normalizeBaseUrl('https://api.deepseek.com/v1/')).toBe(
        'https://api.deepseek.com/v1/chat/completions'
      )
      expect(normalizeBaseUrl('https://api.openai.com/v1/chat/completions')).toBe(
        'https://api.openai.com/v1/chat/completions'
      )
    })

    it('streamChat 解析 SSE 数据块并累加文本', async () => {
      const sseChunks = [
        'data: ' + JSON.stringify({ choices: [{ delta: { content: '这是' } }] }) + '\n\n',
        'data: ' + JSON.stringify({ choices: [{ delta: { content: '测试' } }] }) + '\n\n',
        'data: ' + JSON.stringify({ choices: [{ delta: { content: '解析' } }] }) + '\n\n',
        'data: [DONE]\n\n'
      ]

      const stream = new ReadableStream({
        start(controller) {
          for (const c of sseChunks) {
            controller.enqueue(new TextEncoder().encode(c))
          }
          controller.close()
        }
      })

      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        body: stream
      })
      vi.stubGlobal('fetch', mockFetch)

      const deltas: string[] = []
      const res = await streamChat({
        baseUrl: 'https://api.test.com/v1',
        apiKey: 'sk-mock-key',
        model: 'mock-model',
        messages: [{ role: 'user', content: 'hello' }],
        onChunk: (d) => deltas.push(d)
      })

      expect(res).toBe('这是测试解析')
      expect(deltas).toEqual(['这是', '测试', '解析'])

      vi.unstubAllGlobals()
    })
  })
})
