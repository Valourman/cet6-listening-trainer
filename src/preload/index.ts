import { contextBridge, ipcRenderer } from 'electron'
import { IPC } from '../shared/ipc-channels'
import type { AppHealth } from '../shared/types/domain'

/**
 * 渲染进程可见的唯一外部能力面。
 * 原则：只暴露具名方法，绝不透出 ipcRenderer 本体或 Node 能力。
 */
const api = {
  health: (): Promise<AppHealth> => ipcRenderer.invoke(IPC.APP_HEALTH)
}

export type PreloadApi = typeof api

contextBridge.exposeInMainWorld('api', api)
