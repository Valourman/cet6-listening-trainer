import { app, BrowserWindow, shell } from 'electron'
import { join } from 'node:path'
import { getDb } from './db'
import { registerAllIpc } from './ipc'
import {
  registerAudioProtocolHandler,
  registerAudioSchemePrivileges
} from './protocol/audio.protocol'

// 必须在 app ready 之前登记：Chromium 只在启动早期接受 scheme 权限声明
registerAudioSchemePrivileges()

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
      sandbox: true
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

app.whenReady().then(() => {
  // 先建连接跑迁移，再注册 IPC / 建窗口：渲染进程一挂载就会调 paper:list
  try {
    getDb()
  } catch (error) {
    console.error('[main] 数据库初始化失败，应用以降级模式启动：', error)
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
