import { join } from 'node:path'

/**
 * 素材根目录解析 —— 只允许主进程使用（会访问 electron）。
 *
 * - 打包后：`<userData>/assets`，素材由导入向导挂载，不打进安装包
 * - 开发期：`<appPath>/assets/raw/cet6`
 *
 * 这里用惰性 require 而不是顶层 `import { app } from 'electron'`：
 * scripts/ 下的导入脚本会在纯 Node（tsx）里引用 Repository，
 * 而 Repository 需要拼绝对路径。纯 Node 下 `require('electron')` 拿到的是
 * 可执行文件路径字符串，没有 app 属性，此时退化为 cwd 相对路径。
 */
function loadElectronApp(): { isPackaged: boolean; getAppPath(): string; getPath(name: 'userData'): string } | null {
  try {
    const mod = require('electron') as { app?: unknown } | undefined
    const app = mod?.app as
      | { isPackaged: boolean; getAppPath(): string; getPath(name: 'userData'): string }
      | undefined
    return app ?? null
  } catch {
    return null
  }
}

let cached: string | null = null

export function getAssetsRoot(): string {
  if (cached) return cached

  const app = loadElectronApp()
  if (app) {
    cached = app.isPackaged
      ? join(app.getPath('userData'), 'assets')
      : join(app.getAppPath(), 'assets', 'raw', 'cet6')
    return cached
  }

  cached = join(process.cwd(), 'assets', 'raw', 'cet6')
  return cached
}
