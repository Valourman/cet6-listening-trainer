import { app, BrowserWindow, nativeTheme, shell } from 'electron'
import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { getDb } from './db'
import { registerAllIpc } from './ipc'
import {
  registerAudioProtocolHandler,
  registerAudioSchemePrivileges
} from './protocol/audio.protocol'
import { stopLanUploadSession } from './services/handwriting/lan-upload.service'

// 必须在 app ready 之前登记：Chromium 只在启动早期接受 scheme 权限声明
registerAudioSchemePrivileges()

const TITLE_BAR_OVERLAY_HEIGHT = 47

function getWindowBackgroundColor(isDark: boolean): string {
  return isDark ? '#110e0a' : '#f9f6f1'
}

function getTitleBarOverlay(isDark: boolean): Electron.TitleBarOverlay {
  return {
    color: isDark ? '#00000000' : '#ffffff00',
    symbolColor: '#787672',
    height: TITLE_BAR_OVERLAY_HEIGHT
  }
}

function resolveWindowIcon(): string | undefined {
  const iconFile = process.platform === 'win32' ? 'icon.ico' : 'icon.png'
  const candidates = app.isPackaged
    ? [join(process.resourcesPath, 'resources', iconFile)]
    : [join(app.getAppPath(), 'resources', iconFile), join(process.cwd(), 'resources', iconFile)]
  return candidates.find((p) => existsSync(p))
}

function createWindow(): void {
  const isDark = nativeTheme.shouldUseDarkColors
  const icon = resolveWindowIcon()
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 1024,
    minHeight: 680,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: getWindowBackgroundColor(isDark),
    titleBarStyle: 'hidden',
    titleBarOverlay: getTitleBarOverlay(isDark),
    title: '声墨四六级',
    ...(icon ? { icon } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })

  const onThemeUpdated = (): void => {
    if (win.isDestroyed()) return
    const dark = nativeTheme.shouldUseDarkColors
    win.setBackgroundColor(getWindowBackgroundColor(dark))
    win.setTitleBarOverlay(getTitleBarOverlay(dark))
  }

  nativeTheme.on('updated', onThemeUpdated)
  win.on('closed', () => {
    nativeTheme.removeListener('updated', onThemeUpdated)
  })

  win.on('ready-to-show', () => win.show())

  win.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const parsed = new URL(url)
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        void shell.openExternal(url)
      }
    } catch {
      // 非法 URL 一律拒绝外部打开
    }
    return { action: 'deny' }
  })

  const rendererUrl = process.env['ELECTRON_RENDERER_URL']
  if (rendererUrl) {
    void win.loadURL(rendererUrl)
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

app.whenReady().then(() => {
  // 先建连接跑迁移，再注册 IPC / 建窗口：渲染进程一挂载就会调 paper:list
  try {
    getDb()
  } catch (error) {
    console.error('[main] 数据库初始化失败，应用以降级模式启动：', error)
  }

  // 先建好用户素材目录：任何一次 getAssetRoots() 之前它都已存在，
  // 这样根集合在进程内保持不变，getAssetRoots 才能安全缓存。
  try {
    mkdirSync(join(app.getPath('userData'), 'assets'), { recursive: true })
  } catch (error) {
    console.error('[main] 创建用户素材目录失败：', error)
  }

  registerAllIpc()
  registerAudioProtocolHandler()
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on('will-quit', () => {
  stopLanUploadSession()
})
