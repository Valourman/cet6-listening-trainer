import { app, BrowserWindow, ipcMain, shell } from 'electron'
import { join } from 'node:path'
import { existsSync } from 'node:fs'
import { IPC } from '../shared/ipc-channels'
import type { AppHealth } from '../shared/types/domain'

/** 素材根目录：开发期指向仓库内 assets/raw/cet6，打包后指向用户数据目录 */
const ASSETS_ROOT = app.isPackaged
  ? join(app.getPath('userData'), 'assets')
  : join(app.getAppPath(), 'assets', 'raw', 'cet6')

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 1024,
    minHeight: 680,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: '#f7f8fa',
    title: 'CET6 听力训练',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  })

  win.on('ready-to-show', () => win.show())

  win.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url)
    return { action: 'deny' }
  })

  const rendererUrl = process.env['ELECTRON_RENDERER_URL']
  if (rendererUrl) {
    void win.loadURL(rendererUrl)
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

function registerIpc(): void {
  ipcMain.handle(IPC.APP_HEALTH, (): AppHealth => {
    return {
      ok: true,
      appVersion: app.getVersion(),
      electronVersion: process.versions.electron,
      nodeVersion: process.versions.node,
      platform: process.platform,
      dbReady: false,
      paperCount: 0,
      assetsRoot: ASSETS_ROOT,
      assetsRootExists: existsSync(ASSETS_ROOT),
      timestamp: new Date().toISOString()
    }
  })
}

app.whenReady().then(() => {
  registerIpc()
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
