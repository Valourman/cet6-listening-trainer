import { BrowserWindow } from 'electron'
import { z } from 'zod'
import { IPC } from '../../shared/ipc-channels'
import { applyTitleBarOverlay, OPAQUE_HEX_COLOR_RE } from '../utils/titlebar-overlay'
import { typedValidatedHandle } from './helpers'

const opaqueHexColorSchema = z
  .string()
  .trim()
  .regex(OPAQUE_HEX_COLOR_RE, '颜色必须为 6 位不透明十六进制 #rrggbb')

const titleBarOverlaySyncSchema = z.object({
  color: opaqueHexColorSchema,
  symbolColor: opaqueHexColorSchema,
  backgroundColor: opaqueHexColorSchema.optional(),
  height: z.number().finite().optional()
})

export function registerWindowIpc(): void {
  typedValidatedHandle(
    IPC.WINDOW_SET_TITLEBAR_OVERLAY,
    titleBarOverlaySyncSchema,
    '同步标题栏覆盖层外观参数不合法',
    (input, event) => {
      const win = BrowserWindow.fromWebContents(event.sender)
      if (!win || win.isDestroyed()) return
      applyTitleBarOverlay(win, input)
    },
    'UNKNOWN'
  )
}
