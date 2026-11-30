import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import type Database from 'better-sqlite3'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { openDatabase } from '../src/main/db/client'
import { runMigrations } from '../src/main/db/migrator'
import { createAiAnalysisRepository } from '../src/main/db/repositories/ai-analysis.repository'
import { createStatsRepository } from '../src/main/db/repositories/stats.repository'
import { createWrongBookRepository } from '../src/main/db/repositories/wrongbook.repository'
import { isLocalEndpoint } from '../src/main/services/llm/openai.provider'
import { derivePromptVersion } from '../src/main/services/agent/prompts/version'
import { parseOcrStructuredOutput } from '../src/main/services/agent/prompts/ocr.prompt'
import { extractGradingMeta } from '../src/main/services/agent/grading-meta'
import { extractScoreWithMetaFallback } from '../src/main/services/agent/writing-translation-ai.service'
import { resolveAssetFile } from '../src/main/utils/paths'

describe('综合优化关键能力验证（Phase 0–3）', () => {
  let tmpDir: string
  let db: Database.Database

  beforeAll(() => {
    tmpDir = mkdtempSync(join(tmpdir(), 'cet6-opt-test-'))
    db = openDatabase(join(tmpDir, 'opt.db'))
    runMigrations(db, resolve('src/main/db/migrations'))
  })

  afterAll(() => {
    try {
      db.close()
    } finally {
      rmSync(tmpDir, { recursive: true, force: true })
    }
  })

  it('derivePromptVersion 确定性且对模板改动敏感', () => {
    const v1 = derivePromptVersion('q', 'hello template')
    const v2 = derivePromptVersion('q', 'hello template')
    const v3 = derivePromptVersion('q', 'hello template v2')
    expect(v1).toBe(v2)
    expect(v1).not.toBe(v3)
    expect(v1.startsWith('q-')).toBe(true)
  })

  it('extractScoreWithMetaFallback 优先采用 zod 校验的 Fenced JSON，越界回退正则', () => {
    const withMeta = `【估算分：78.0 / 106.5】\n正文...\n\`\`\`json\n{"score106": 85.2, "raw15": 12}\n\`\`\``
    expect(extractGradingMeta(withMeta)?.score106).toBe(85.2)
    expect(extractScoreWithMetaFallback(withMeta)).toBe(85.2)

    const outOfRange = `【估算分：81.7 / 106.5】\n\`\`\`json\n{"score106": 999}\n\`\`\``
    expect(extractGradingMeta(outOfRange)).toBeNull()
    expect(extractScoreWithMetaFallback(outOfRange)).toBe(81.7)
  })

  it('parseOcrStructuredOutput 兼容分隔标记与 Fenced JSON 协议', () => {
    const jsonRaw = `\`\`\`json\n{"transcript":"He go to school.","diagnosis":"字迹清晰"}\n\`\`\``
    const parsed = parseOcrStructuredOutput(jsonRaw)
    expect(parsed.transcript).toBe('He go to school.')
    expect(parsed.diagnosis).toBe('字迹清晰')
  })

  it('isLocalEndpoint 精准识别本地模型服务放行无 Key 调用', () => {
    expect(isLocalEndpoint('http://127.0.0.1:11434/v1')).toBe(true)
    expect(isLocalEndpoint('http://localhost:1234/v1')).toBe(true)
    expect(isLocalEndpoint('http://[::1]:11434/v1')).toBe(true)
    expect(isLocalEndpoint('https://api.deepseek.com/v1')).toBe(false)
  })

  it('aiAnalysisRepo 支持跨模型缓存命中、体积统计、裁剪与清空', () => {
    const repo = createAiAnalysisRepository(db)
    repo.save('question', 9001, 'v1', 'deepseek-chat', '解析内容 A')
    repo.save('question', 9002, 'v1', 'gpt-4o-mini', '解析内容 B')
    repo.save('question', 9003, 'v1', 'qwen-plus', '解析内容 C')

    const hit = repo.findAnyModelWithMeta('question', 9002, 'v1')
    expect(hit).toEqual({ content: '解析内容 B', model: 'gpt-4o-mini' })

    const stats = repo.getStats()
    expect(stats.count).toBe(3)
    expect(stats.byteSize).toBeGreaterThan(0)

    const pruned = repo.prune(2)
    expect(pruned).toBe(1)
    expect(repo.getStats().count).toBe(2)

    const cleared = repo.clearAll()
    expect(cleared).toBe(2)
    expect(repo.getStats().count).toBe(0)
  })

  it('wrongBookRepo.recordReview 写入 wrongbook_review 打卡并计入 streakDays', () => {
    const wb = createWrongBookRepository(db)
    const stats = createStatsRepository(db)
    wb.recordReview({ subject: 'listening', count: 5, correctCount: 4, durationMs: 42_000 })

    const log = db
      .prepare(`SELECT kind, duration_ms FROM activity_log WHERE kind = 'wrongbook_review'`)
      .get() as { kind: string; duration_ms: number } | undefined
    expect(log).toEqual({ kind: 'wrongbook_review', duration_ms: 42_000 })

    const ov = stats.overview('all')
    expect(ov.streakDays).toBeGreaterThanOrEqual(1)
  })

  it('resolveAssetFile 支持 .m4a/.mp3 库路径向 .opus 转码文件的无缝兜底', () => {
    const assetRoot = join(tmpDir, 'assets-opus')
    mkdirSync(join(assetRoot, '2026-06'), { recursive: true })
    const opusFile = join(assetRoot, '2026-06', 'set1.opus')
    writeFileSync(opusFile, 'opus-dummy')

    expect(resolveAssetFile('2026-06/set1.m4a', 'CET6', [assetRoot])).toBe(opusFile)
    expect(resolveAssetFile('2026-06/set1.mp3', 'CET6', [assetRoot])).toBe(opusFile)
  })
})
