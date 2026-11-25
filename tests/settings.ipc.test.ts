import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import type Database from 'better-sqlite3'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { openDatabase } from '../src/main/db/client'
import { runMigrations } from '../src/main/db/migrator'
import { IPC } from '../src/shared/ipc-channels'

/**
 * settings:set 白名单冒烟。
 *
 * 重点不是「能写」，而是「ai.apiKey 写不进去」——它必须走 settings:set-ai-config
 * 的加密路径，直写等于把明文密钥落库。
 */
describe('settings:set 键白名单', () => {
  let dir: string
  let db: Database.Database
  let handlers: Map<string, (event: unknown, raw: unknown) => unknown>

  const call = (key: string, value: unknown): unknown =>
    handlers.get(IPC.SETTINGS_SET)!(null, { key, value })

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'cet6-settings-ipc-'))
    db = openDatabase(join(dir, 'settings.db'))
    runMigrations(db, resolve('src/main/db/migrations'))

    handlers = new Map()
    vi.resetModules()
    vi.doMock('electron', () => ({
      ipcMain: {
        handle: (ch: string, fn: (event: unknown, raw: unknown) => unknown) => handlers.set(ch, fn)
      }
    }))
    vi.doMock('../src/main/db/index', () => ({ getDb: () => db }))
    const { registerSettingsIpc } = await import('../src/main/ipc/settings.ipc')
    registerSettingsIpc()
  })

  afterAll(() => {
    vi.doUnmock('electron')
    vi.doUnmock('../src/main/db/index')
    vi.resetModules()
    try {
      db.close()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('ai.apiKey 直写被拒，且不落库', () => {
    expect(() => call('ai.apiKey', 'sk-plain-text-key')).toThrow(/\[VALIDATION\]/)

    const row = db.prepare(`SELECT value FROM settings WHERE key = 'ai.apiKey'`).get()
    expect(row).toBeUndefined()
  })

  it('白名单内的键正常写入', () => {
    call('ai.baseUrl', 'https://api.example.com/v1')
    call('ai.model', 'demo-model')
    call('ai.temperature', '0.2')
    call('ui.theme', 'dark')

    const read = (key: string): string | undefined =>
      (
        db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as
          { value: string } | undefined
      )?.value

    expect(read('ai.baseUrl')).toBe('https://api.example.com/v1')
    expect(read('ai.model')).toBe('demo-model')
    expect(read('ai.temperature')).toBe('0.2')
    expect(read('ui.theme')).toBe('dark')
  })

  it('白名单外的键与非字符串值一律 [VALIDATION]', () => {
    expect(() => call('ai.apiKey.raw', 'x')).toThrow(/\[VALIDATION\]/)
    expect(() => call('db.path', '/tmp/x.db')).toThrow(/\[VALIDATION\]/)
    expect(() => call('ui.', 'x')).toThrow(/\[VALIDATION\]/)
    expect(() => call('ui.theme', 1)).toThrow(/\[VALIDATION\]/)
  })
})
