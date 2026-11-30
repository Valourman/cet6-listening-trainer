import { ipcMain, shell } from 'electron'
import { existsSync, mkdirSync } from 'node:fs'
import { IPC } from '../../shared/ipc-channels'
import { ambientService } from '../services/media/ambient.service'
import { IpcFailure, guard, ipcFail } from '../utils/errors'
import { getUserAmbientDir, invalidateAmbientRoots } from '../utils/paths'

export function registerAmbientIpc(): void {
  ipcMain.handle(IPC.AMBIENT_LIST, () => guard(() => ambientService.listTracks(), 'UNKNOWN'))

  ipcMain.handle(IPC.AMBIENT_OPEN_FOLDER, async () => {
    try {
      const userDir = getUserAmbientDir()
      if (!existsSync(userDir)) {
        mkdirSync(userDir, { recursive: true })
      }
      const openError = await shell.openPath(userDir)
      if (openError) {
        ipcFail('UNKNOWN', `打开白噪音目录失败：${openError}`)
      }
      invalidateAmbientRoots()
      return { path: userDir }
    } catch (error) {
      if (error instanceof IpcFailure) throw error
      const message = error instanceof Error ? error.message : String(error)
      ipcFail('UNKNOWN', `打开白噪音目录失败：${message}`)
    }
  })
}
