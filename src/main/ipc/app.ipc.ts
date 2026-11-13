import { app, ipcMain, shell } from 'electron'
import { mkdirSync } from 'node:fs'
import { existsSync } from 'node:fs'
import { IPC } from '../../shared/ipc-channels'
import type { AppHealth } from '../../shared/types/domain'
import { getDb } from '../db'
import { getAssetsRoot } from '../utils/paths'
import { guard } from '../utils/errors'

/**
 * 环境自检通道。
 *
 * dbReady 是真实探测：能查到 papers 表才算就绪（迁移失败时 getDb() 会抛，
 * 这里吞掉并降级为 false，避免自检本身把窗口搞挂）。
 */
function readPaperCount(): number | null {
  try {
    const row = getDb().prepare('SELECT COUNT(*) AS count FROM papers').get() as {
      count: number
    }
    return row.count
  } catch (error) {
    console.error('[ipc] 数据库自检失败：', error)
    return null
  }
}

export function registerAppIpc(): void {
  ipcMain.handle(IPC.APP_HEALTH, () =>
    guard((): AppHealth => {
      const paperCount = readPaperCount()
      const assetsRoot = getAssetsRoot()

      return {
        ok: true,
        appVersion: app.getVersion(),
        electronVersion: process.versions.electron,
        nodeVersion: process.versions.node,
        platform: process.platform,
        dbReady: paperCount !== null,
        paperCount: paperCount ?? 0,
        assetsRoot,
        assetsRootExists: existsSync(assetsRoot),
        timestamp: new Date().toISOString()
      }
    })
  )

  ipcMain.handle(IPC.APP_OPEN_ASSETS_FOLDER, () =>
    guard(async () => {
      const assetsRoot = getAssetsRoot()
      if (!existsSync(assetsRoot)) {
        mkdirSync(assetsRoot, { recursive: true })
      }
      await shell.openPath(assetsRoot)
      return { path: assetsRoot }
    })
  )
}
