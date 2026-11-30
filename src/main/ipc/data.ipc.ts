import { BrowserWindow, ipcMain } from 'electron'
import { IPC } from '../../shared/ipc-channels'
import { guard, guardAsync } from '../utils/errors'
import {
  exportDatabaseBackup,
  exportVocabCsv,
  exportWrongBookMarkdown,
  importDatabaseBackup,
  relaunchApplication
} from '../services/data/backup.service'

export function registerDataIpc(): void {
  ipcMain.handle(IPC.DATA_EXPORT_BACKUP, (event) =>
    guardAsync(() => exportDatabaseBackup(BrowserWindow.fromWebContents(event.sender)), 'UNKNOWN')
  )

  ipcMain.handle(IPC.DATA_IMPORT_BACKUP, (event) =>
    guardAsync(() => importDatabaseBackup(BrowserWindow.fromWebContents(event.sender)), 'UNKNOWN')
  )

  ipcMain.handle(IPC.DATA_EXPORT_VOCAB_CSV, (event) =>
    guardAsync(() => exportVocabCsv(BrowserWindow.fromWebContents(event.sender)), 'UNKNOWN')
  )

  ipcMain.handle(IPC.DATA_EXPORT_WRONGBOOK_MD, (event) =>
    guardAsync(
      () => exportWrongBookMarkdown(BrowserWindow.fromWebContents(event.sender)),
      'UNKNOWN'
    )
  )

  ipcMain.handle(IPC.DATA_RELAUNCH, () =>
    guard(() => {
      setTimeout(() => relaunchApplication(), 150)
    }, 'UNKNOWN')
  )
}
