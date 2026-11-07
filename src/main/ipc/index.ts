import { registerAppIpc } from './app.ipc'
import { registerAttemptIpc } from './attempt.ipc'
import { registerPaperIpc } from './paper.ipc'
import { registerStatsIpc } from './stats.ipc'
import { registerWrongBookIpc } from './wrongbook.ipc'

/**
 * IPC 注册总入口。新增领域时在 docs/03 登记通道，然后在这里挂上对应的 registerXxxIpc()。
 */
export function registerAllIpc(): void {
  registerAppIpc()
  registerPaperIpc()
  registerAttemptIpc()
  registerWrongBookIpc()
  registerStatsIpc()
}
