import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

/**
 * 素材根目录解析 —— 只允许主进程使用（会访问 electron）。
 *
 * 智能寻径顺序（优先取真实存在的目录）：
 * 1. 用户数据目录：`<userData>/assets`（用于用户自定义导入/挂载）
 * 2. 安装包资源目录：`process.resourcesPath/assets`（随包分发的静态素材）
 * 3. 安装目录同级：`<exeDir>/assets` 或 `<exeDir>/resources/assets`
 * 4. 开发目录：`<appPath>/assets/raw/cet6`
 * 5. 本地工程回退目录：`D:/22588/Projects/cet6-listening-trainer/assets/raw/cet6` 或 `cwd/assets/raw/cet6`
 */
function loadElectronApp(): {
  isPackaged: boolean
  getAppPath(): string
  getPath(name: 'userData' | 'exe'): string
} | null {
  try {
    const mod = require('electron') as { app?: unknown } | undefined
    const app = mod?.app as
      | { isPackaged: boolean; getAppPath(): string; getPath(name: 'userData' | 'exe'): string }
      | undefined
    return app ?? null
  } catch {
    return null
  }
}

let cached: string | null = null

export function getAssetsRoot(): string {
  if (cached && existsSync(cached)) return cached

  const app = loadElectronApp()
  const candidates: string[] = []

  if (app) {
    // 1. userData
    candidates.push(join(app.getPath('userData'), 'assets'))

    // 2. 打包分发的 resources 目录
    if (typeof process !== 'undefined' && process.resourcesPath) {
      candidates.push(join(process.resourcesPath, 'assets'))
    }

    // 3. exe 所在目录
    try {
      const exeDir = dirname(app.getPath('exe'))
      candidates.push(join(exeDir, 'resources', 'assets'))
      candidates.push(join(exeDir, 'assets'))
    } catch {
      // ignore
    }

    // 4. appPath
    candidates.push(join(app.getAppPath(), 'assets', 'raw', 'cet6'))
  }

  // 5. 工作区与本地主机仓库路径
  candidates.push(join(process.cwd(), 'assets', 'raw', 'cet6'))
  candidates.push(resolve(process.cwd(), '../../..', 'assets', 'raw', 'cet6'))
  candidates.push('D:/22588/Projects/cet6-listening-trainer/assets/raw/cet6')

  for (const dir of candidates) {
    if (existsSync(dir)) {
      cached = dir
      return dir
    }
  }

  const fallback = app
    ? join(app.getPath('userData'), 'assets')
    : join(process.cwd(), 'assets', 'raw', 'cet6')
  cached = fallback
  return fallback
}

export function getAllowedAssetsRoots(): string[] {
  const roots = new Set<string>()
  const app = loadElectronApp()

  if (app) {
    roots.add(join(app.getPath('userData'), 'assets'))
    if (typeof process !== 'undefined' && process.resourcesPath) {
      roots.add(join(process.resourcesPath, 'assets'))
    }
    try {
      const exeDir = dirname(app.getPath('exe'))
      roots.add(join(exeDir, 'resources', 'assets'))
      roots.add(join(exeDir, 'assets'))
    } catch {
      // ignore
    }
    roots.add(join(app.getAppPath(), 'assets', 'raw', 'cet6'))
  }

  roots.add(join(process.cwd(), 'assets', 'raw', 'cet6'))
  roots.add(resolve(process.cwd(), '../../..', 'assets', 'raw', 'cet6'))
  roots.add('D:/22588/Projects/cet6-listening-trainer/assets/raw/cet6')
  roots.add(getAssetsRoot())

  return Array.from(roots).filter((p) => existsSync(p))
}
