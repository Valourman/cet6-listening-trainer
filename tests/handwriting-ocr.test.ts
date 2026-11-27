import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import type Database from 'better-sqlite3'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { openDatabase } from '../src/main/db/client'
import { runMigrations } from '../src/main/db/migrator'
import { createSettingsRepository } from '../src/main/db/repositories/settings.repository'
import { parseHandwritingOcrOutput } from '../src/main/services/agent/handwriting-ocr.service'

describe('Phase 1 手写 OCR 与多模态配置测试', () => {
  let tmpDir: string
  let db: Database.Database

  beforeAll(() => {
    tmpDir = mkdtempSync(join(tmpdir(), 'cet6-p1-ocr-'))
    db = openDatabase(join(tmpDir, 'test.db'))
    runMigrations(db, resolve('src/main/db/migrations'))
  })

  afterAll(() => {
    try {
      db.close()
    } finally {
      rmSync(tmpDir, { recursive: true, force: true })
    }
  })

  it('parseHandwritingOcrOutput 原样保留拼写错误并分离卷面诊断', () => {
    const raw = `===TRANSCRIPT_START===
Nowdays, enviroment protection is very importent for us.
===TRANSCRIPT_END===

===DIAGNOSIS_START===
- **字迹辨识度**：尚可
- **涂改与勾划统计**：约 2 处涂改
===DIAGNOSIS_END===`

    const parsed = parseHandwritingOcrOutput(raw)
    expect(parsed.transcript).toBe('Nowdays, enviroment protection is very importent for us.')
    expect(parsed.diagnosis).toContain('字迹辨识度')
    expect(parsed.diagnosis).toContain('涂改')
  })

  it('getVisionAiCredentials 独立配置优先，留空复用主配置且密钥脱敏', () => {
    const repo = createSettingsRepository(db)
    repo.setAiConfig({
      baseUrl: 'https://api.deepseek.com/v1',
      apiKey: 'sk-main-1234567890',
      model: 'deepseek-chat',
      visionModel: 'Qwen/Qwen2.5-VL-72B-Instruct',
      visionBaseUrl: 'https://api.siliconflow.cn/v1',
      visionApiKey: 'sk-vis-abcdef1234'
    })

    const pub = repo.getPublicAiConfig()
    expect(pub.visionModel).toBe('Qwen/Qwen2.5-VL-72B-Instruct')
    expect(pub.visionBaseUrl).toBe('https://api.siliconflow.cn/v1')
    expect(pub.hasVisionKey).toBe(true)
    expect(pub.maskedVisionKey).toBe('sk-****1234')

    const creds = repo.getVisionAiCredentials()
    expect(creds.model).toBe('Qwen/Qwen2.5-VL-72B-Instruct')
    expect(creds.baseUrl).toBe('https://api.siliconflow.cn/v1')
    expect(creds.apiKey).toBe('sk-vis-abcdef1234')
    expect(creds.usesDedicatedVision).toBe(true)

    // 清空独立密钥后回落复用主密钥
    repo.setAiConfig({ visionApiKey: '' })
    expect(repo.getVisionAiCredentials().apiKey).toBe('sk-main-1234567890')
  })
})
