import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { listAmbientTracks } from '../src/main/services/media/ambient.service'
import {
  getAllowedAssetsRoots,
  getAmbientRoots,
  getUserAmbientDir
} from '../src/main/utils/paths'

const tempDirs: string[] = []

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!
    rmSync(dir, { recursive: true, force: true })
  }
})

describe('getAmbientRoots 与 getUserAmbientDir', () => {
  it('打包态严格隔离 cwd，仅返回 userData/resources/exe/appPath 下的 ambient 目录', () => {
    const base = makeTempDir('cet6-ambient-pkg-')
    const userData = join(base, 'userData')
    const appPath = join(base, 'app.asar')
    const exePath = join(base, 'bin', 'vox-ink.exe')

    const mockApp = {
      isPackaged: true,
      getAppPath: () => appPath,
      getPath: (name: 'userData' | 'exe') => (name === 'userData' ? userData : exePath)
    }

    const roots = getAmbientRoots(mockApp)
    expect(getUserAmbientDir(mockApp)).toBe(join(userData, 'assets', 'ambient'))
    expect(roots[0]).toBe(join(userData, 'assets', 'ambient'))
    expect(roots).toContain(join(appPath, 'assets', 'ambient'))
    expect(roots).toContain(join(base, 'bin', 'resources', 'assets', 'ambient'))
    expect(roots).not.toContain(join(process.cwd(), 'assets', 'ambient'))
  })

  it('非打包态包含 cwd/assets/ambient 作为回退', () => {
    const base = makeTempDir('cet6-ambient-dev-')
    const mockApp = {
      isPackaged: false,
      getAppPath: () => join(base, 'app'),
      getPath: (name: 'userData' | 'exe') =>
        name === 'userData' ? join(base, 'userData') : join(base, 'electron.exe')
    }

    const roots = getAmbientRoots(mockApp)
    expect(roots).toContain(join(process.cwd(), 'assets', 'ambient'))
  })
})

describe('listAmbientTracks 扫描、映射与覆盖规则', () => {
  it('返回内置音轨中文映射并按序号排在用户自定义音轨之前', () => {
    const base = makeTempDir('cet6-ambient-scan-')
    const builtinDir = join(base, 'builtin')
    const userDir = join(base, 'user')
    mkdirSync(builtinDir, { recursive: true })
    mkdirSync(userDir, { recursive: true })

    writeFileSync(join(builtinDir, '04-exam-hall.opus'), 'opus')
    writeFileSync(join(builtinDir, '01-pink-noise.opus'), 'opus')
    writeFileSync(join(builtinDir, '02-light-rain.opus'), 'opus')
    writeFileSync(join(builtinDir, '03-study-room.opus'), 'opus')

    writeFileSync(join(userDir, '咖啡馆.mp3'), 'mp3')
    writeFileSync(join(userDir, '雨夜壁炉.wav'), 'wav')

    const result = listAmbientTracks({ builtinRoots: [builtinDir], userRoot: userDir })
    expect(result.userDir).toBe(userDir)
    expect(result.tracks.map((t) => [t.id, t.name, t.isCustom])).toEqual([
      ['01-pink-noise', '柔和粉噪', false],
      ['02-light-rain', '窗外细雨', false],
      ['03-study-room', '自习室底噪', false],
      ['04-exam-hall', '考场环境声', false],
      ['咖啡馆', '咖啡馆', true],
      ['雨夜壁炉', '雨夜壁炉', true]
    ])
    expect(result.tracks[0].audioUrl).toBe(
      `cet6-audio://local/?p=${encodeURIComponent(resolve(builtinDir, '01-pink-noise.opus'))}`
    )
  })

  it('用户目录存在同名 id 音频时覆盖内置音频源，保留内置排序位置并标记 isCustom=true', () => {
    const base = makeTempDir('cet6-ambient-override-')
    const builtinDir = join(base, 'builtin')
    const userDir = join(base, 'user')
    mkdirSync(builtinDir, { recursive: true })
    mkdirSync(userDir, { recursive: true })

    writeFileSync(join(builtinDir, '01-pink-noise.opus'), 'opus')
    writeFileSync(join(builtinDir, '02-light-rain.opus'), 'opus')
    writeFileSync(join(userDir, '02-light-rain.mp3'), 'custom-mp3')

    const result = listAmbientTracks({ builtinRoots: [builtinDir], userRoot: userDir })
    expect(result.tracks).toHaveLength(2)
    expect(result.tracks[1]).toMatchObject({
      id: '02-light-rain',
      name: '窗外细雨',
      fileName: '02-light-rain.mp3',
      isCustom: true,
      audioUrl: `cet6-audio://local/?p=${encodeURIComponent(resolve(userDir, '02-light-rain.mp3'))}`
    })
  })

  it('忽略非音频文件、隐藏文件、子目录与目录外符号链接', () => {
    const base = makeTempDir('cet6-ambient-filter-')
    const userDir = join(base, 'user')
    const subDir = join(userDir, 'nested')
    const outsideFile = join(base, 'secret.opus')
    mkdirSync(subDir, { recursive: true })

    writeFileSync(outsideFile, 'secret')
    writeFileSync(join(userDir, 'valid.m4a'), 'm4a')
    writeFileSync(join(userDir, 'readme.txt'), 'text')
    writeFileSync(join(userDir, 'meta.json'), '{}')
    writeFileSync(join(userDir, '.hidden.opus'), 'hidden')
    writeFileSync(join(subDir, 'inside-sub.opus'), 'sub')

    let symlinkCreated = false
    try {
      symlinkSync(outsideFile, join(userDir, 'escape-link.opus'), 'file')
      symlinkCreated = true
    } catch {
      // 无符号链接权限的环境跳过软链构造断言
    }

    const result = listAmbientTracks({ builtinRoots: [], userRoot: userDir })
    expect(result.tracks.map((t) => t.fileName)).toEqual(['valid.m4a'])
    if (symlinkCreated) {
      expect(result.tracks.some((t) => t.fileName === 'escape-link.opus')).toBe(false)
    }
  })

  it('内置 assets/ambient 存在 4 首 .opus 且被 getAllowedAssetsRoots 放行', () => {
    const repoAmbientDir = resolve(process.cwd(), 'assets', 'ambient')
    const allowed = getAllowedAssetsRoots().map((p) => resolve(p))
    expect(allowed).toContain(repoAmbientDir)

    const result = listAmbientTracks({
      builtinRoots: [repoAmbientDir],
      userRoot: makeTempDir('cet6-ambient-empty-user-')
    })
    expect(result.tracks.map((t) => [t.id, t.name, t.isCustom])).toEqual([
      ['01-pink-noise', '柔和粉噪', false],
      ['02-light-rain', '窗外细雨', false],
      ['03-study-room', '自习室底噪', false],
      ['04-exam-hall', '考场环境声', false]
    ])
  })
})
