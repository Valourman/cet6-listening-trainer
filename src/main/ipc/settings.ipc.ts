import { ipcMain } from 'electron'
import { IPC } from '../../shared/ipc-channels'
import { settingsRepo } from '../db/repositories/settings.repository'
import { guard } from '../utils/errors'
import type { AiConfigInput } from '../../shared/types/domain'

export function registerSettingsIpc(): void {
  ipcMain.handle(IPC.SETTINGS_GET, (_e, { key }: { key: string }) =>
    guard(() => settingsRepo.get(key))
  )

  ipcMain.handle(IPC.SETTINGS_SET, (_e, { key, value }: { key: string; value: string }) =>
    guard(() => settingsRepo.set(key, value))
  )

  ipcMain.handle(IPC.SETTINGS_GET_PUBLIC_AI_CONFIG, () =>
    guard(() => settingsRepo.getPublicAiConfig())
  )

  ipcMain.handle(IPC.SETTINGS_SET_AI_CONFIG, (_e, input: AiConfigInput) =>
    guard(() => {
      settingsRepo.setAiConfig(input)
      return settingsRepo.getPublicAiConfig()
    })
  )
}
