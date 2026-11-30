import { BrowserWindow, ipcMain } from 'electron'
import { IPC, IPC_EVENTS } from '../../shared/ipc-channels'
import type { UpdateStatus } from '../../shared/types/domain'
import { guard, guardAsync } from '../utils/errors'
import {
  checkForUpdates,
  downloadUpdate,
  initUpdateService,
  installUpdate
} from '../services/updater/updater.service'

export function registerUpdateIpc(): void {
  const broadcast = (status: UpdateStatus): void => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) win.webContents.send(IPC_EVENTS.UPDATE_STATUS, status)
    }
  }

  ipcMain.handle(IPC.UPDATE_CHECK, () =>
    guardAsync(async () => {
      initUpdateService({ onStatus: broadcast })
      return checkForUpdates()
    }, 'UPSTREAM')
  )

  ipcMain.handle(IPC.UPDATE_DOWNLOAD, () =>
    guardAsync(async () => {
      initUpdateService({ onStatus: broadcast })
      return downloadUpdate()
    }, 'UPSTREAM')
  )

  ipcMain.handle(IPC.UPDATE_INSTALL, () =>
    guard(() => {
      installUpdate()
    }, 'UPSTREAM')
  )
}
