import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import {
  getAssetRoots,
  invalidateAssetRoots,
  resolveAssetFile,
  toLevelDir
} from '../src/main/utils/paths'

describe('toLevelDir 级别归一化', () => {
  it('大小写与分隔符差异都归一为 cet4，无法识别返回 null', () => {
    expect(toLevelDir('CET4')).toBe('cet4')
    expect(toLevelDir('cet-4')).toBe('cet4')
    expect(toLevelDir('cet 4')).toBe('cet4')
    expect(toLevelDir('cet4')).toBe('cet4')
    expect(toLevelDir('')).toBeNull()
    expect(toLevelDir(null)).toBeNull()
    expect(toLevelDir('CET8')).toBeNull()
  })
})

describe('resolveAssetFile 路径解析', () => {
  let root: string

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'cet6-paths-'))
    mkdirSync(join(root, '2023-06'), { recursive: true })
    writeFileSync(join(root, '2023-06', 'set1.m4a'), 'fake-audio')
  })

  afterAll(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it('剥离前导斜杠：带斜杠与不带斜杠命中同一文件', () => {
    const withSlash = resolveAssetFile('/2023-06/set1.m4a', null, [root])
    const withoutSlash = resolveAssetFile('2023-06/set1.m4a', null, [root])
    expect(withSlash).not.toBeNull()
    expect(withSlash).toBe(withoutSlash)
    expect(withSlash).toBe(join(root, '2023-06', 'set1.m4a'))
  })

  it('空路径返回 null', () => {
    expect(resolveAssetFile('', null, [root])).toBeNull()
    expect(resolveAssetFile('/', null, [root])).toBeNull()
  })

  it('注入 roots 生效：命中存在的文件，不存在的返回 null', () => {
    expect(resolveAssetFile('2023-06/set1.m4a', null, [root])).toBe(
      join(root, '2023-06', 'set1.m4a')
    )
    expect(resolveAssetFile('2023-06/missing.m4a', null, [root])).toBeNull()
  })

  it('拒绝含 .. 段的相对路径（含反斜杠写法）', () => {
    const base = mkdtempSync(join(tmpdir(), 'cet6-escape-'))
    const assetRoot = join(base, 'roots')
    mkdirSync(join(assetRoot, 'a'), { recursive: true })
    // 真实存在的越界目标：没有守卫时 join(root,'../secret.mp3') 会被 existsSync 命中
    writeFileSync(join(base, 'secret.mp3'), 'secret')

    try {
      expect(resolveAssetFile('../secret.mp3', null, [assetRoot])).toBeNull()
      expect(resolveAssetFile('a/../../b.mp3', null, [assetRoot])).toBeNull()
      expect(resolveAssetFile('..\\secret.mp3', null, [assetRoot])).toBeNull()
      // 同一 root 下的正常路径不受影响
      expect(resolveAssetFile('a/../secret.mp3', null, [assetRoot])).toBeNull()
    } finally {
      rmSync(base, { recursive: true, force: true })
    }
  })
})

describe('getAssetRoots 级别隔离', () => {
  let base: string

  interface Fixture {
    appPath: string
    userData: string
    app: {
      isPackaged: boolean
      getAppPath(): string
      getPath(name: 'userData' | 'exe'): string
    }
  }

  /** 每个用例独立一套 app/userData 目录，避免互相污染 */
  function createFixture(tag: string): Fixture {
    const dir = join(base, tag)
    const appPath = join(dir, 'app')
    const userData = join(dir, 'userData')
    mkdirSync(appPath, { recursive: true })
    mkdirSync(userData, { recursive: true })
    return {
      appPath,
      userData,
      app: {
        isPackaged: true,
        getAppPath: () => appPath,
        getPath: (name) => (name === 'userData' ? userData : join(dir, 'app.exe'))
      }
    }
  }

  /** 只在指定级别目录下写一个音频文件 */
  function putBundledAudio(fixture: Fixture, level: 'cet4' | 'cet6'): void {
    const dir = join(fixture.appPath, 'assets', 'raw', level, '2023-06')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'set1.m4a'), level)
  }

  /**
   * 只保留 fixture 作用域内的候选根：cwd 回退根指向真实磁盘，
   * 会让结果依赖运行机器，这里显式排除。
   */
  function scopedRoots(level: string, fixture: Fixture): string[] {
    return getAssetRoots(level, fixture.app).filter((p) => p.startsWith(base))
  }

  beforeAll(() => {
    base = mkdtempSync(join(tmpdir(), 'cet6-levels-'))
  })

  afterAll(() => {
    rmSync(base, { recursive: true, force: true })
  })

  it('CET-4 在只有 CET-6 同名文件时返回 null', () => {
    const fixture = createFixture('cet4-missing')
    putBundledAudio(fixture, 'cet6')

    // 结构层面：CET-4 的候选根里没有任何以 cet6 结尾的目录（含 dev 块与 D:/ 回退块）
    const roots4 = getAssetRoots('CET4', fixture.app)
    expect(roots4).toContain(join(fixture.appPath, 'assets', 'raw', 'cet4'))
    expect(roots4.filter((p) => basename(p) === 'cet6')).toEqual([])
    expect(roots4).not.toContain(join(process.cwd(), 'assets', 'raw', 'cet6'))

    // 行为层面：磁盘上唯一的同名文件在 cet6 目录里，CET-4 必须解析不到
    expect(resolveAssetFile('2023-06/set1.m4a', 'CET4', scopedRoots('CET4', fixture))).toBeNull()
  })

  it('CET-6 在只有 CET-4 同名文件时返回 null（不对称性锁死）', () => {
    const fixture = createFixture('cet6-missing')
    putBundledAudio(fixture, 'cet4')

    const roots6 = getAssetRoots('CET6', fixture.app)
    expect(roots6).toContain(join(fixture.appPath, 'assets', 'raw', 'cet6'))
    expect(roots6.filter((p) => basename(p) === 'cet4')).toEqual([])
    expect(roots6).not.toContain(join(process.cwd(), 'assets', 'raw', 'cet4'))

    expect(resolveAssetFile('2023-06/set1.m4a', 'CET6', scopedRoots('CET6', fixture))).toBeNull()
  })

  it('用户目录下 cet4/ 与 cet6/ 各放同名文件时，两个级别各自命中且路径不同', () => {
    const fixture = createFixture('user-override')
    for (const lv of ['cet4', 'cet6'] as const) {
      const dir = join(fixture.userData, 'assets', lv, '2023-06')
      mkdirSync(dir, { recursive: true })
      writeFileSync(join(dir, 'set1.m4a'), `user-${lv}`)
    }

    const hit4 = resolveAssetFile('2023-06/set1.m4a', 'CET4', scopedRoots('CET4', fixture))
    const hit6 = resolveAssetFile('2023-06/set1.m4a', 'CET6', scopedRoots('CET6', fixture))

    expect(hit4).toBe(join(fixture.userData, 'assets', 'cet4', '2023-06', 'set1.m4a'))
    expect(hit6).toBe(join(fixture.userData, 'assets', 'cet6', '2023-06', 'set1.m4a'))
    expect(hit4).not.toBe(hit6)
  })
})

describe('getAssetRoots 打包态 / 开发态隔离', () => {
  afterEach(() => {
    delete process.env.CET6_DEV_ASSETS
  })

  /** 用户指定的打包态注入：随包素材在 app.asar 内，用户目录固定 */
  const packagedApp = {
    isPackaged: true,
    getAppPath: () => 'C:/app/resources/app.asar',
    getPath: () => 'C:/userData'
  }

  it('打包态：精确等于用户目录 + 安装目录，不含开发机源码树、不含 cet6 根', () => {
    const roots = getAssetRoots('CET4', packagedApp)
    const exeDir = dirname('C:/userData')

    expect(roots).toEqual([
      join('C:/userData', 'assets', 'cet4'),
      join('C:/userData', 'assets'),
      ...(process.resourcesPath ? [join(process.resourcesPath, 'assets')] : []),
      join(exeDir, 'resources', 'assets'),
      join(exeDir, 'assets'),
      join('C:/app/resources/app.asar', 'assets', 'raw', 'cet4')
    ])
    // 开发态三条根（cwd、cwd 上溯三级、旧硬编码 D:/22588）一条都不许出现
    expect(roots.some((p) => p.startsWith(process.cwd()))).toBe(false)
    expect(roots.some((p) => /22588/i.test(p))).toBe(false)
    expect(roots.filter((p) => basename(p) === 'cet6')).toEqual([])
  })

  /**
   * 开发态下 cwd 本身就是盘符绝对路径，所以「不含盘符路径」无法按字面成立；
   * 这里用精确 toEqual 锁死整个候选集合：任何与 cwd/userData 无关的硬编码根
   * （包括被删掉的两条 D:/22588 硬编码）都会让断言失败。
   */
  it('开发态：候选根全部由 cwd / userData 推导，不含旧硬编码路径', () => {
    delete process.env.CET6_DEV_ASSETS
    const devApp = {
      isPackaged: false,
      getAppPath: () => '/repo/app',
      getPath: (name: 'userData' | 'exe') =>
        name === 'userData' ? '/repo/userData' : '/repo/app.exe'
    }
    const cwd = 'D:/dev/sandbox/project'
    const cwdSpy = vi.spyOn(process, 'cwd').mockReturnValue(cwd)

    try {
      const roots = getAssetRoots('CET4', devApp)
      expect(roots).toEqual([
        join('/repo/userData', 'assets', 'cet4'),
        join('/repo/userData', 'assets'),
        join('/repo', 'resources', 'assets'),
        join('/repo', 'assets'),
        join('/repo/app', 'assets', 'raw', 'cet4'),
        join(cwd, 'assets', 'raw', 'cet4'),
        resolve(cwd, '../../..', 'assets', 'raw', 'cet4')
      ])
      expect(roots.some((p) => /22588/i.test(p))).toBe(false)
      // 级别硬边界：CET-4 的候选里不能混进 cet6 目录
      expect(roots.filter((p) => basename(p) === 'cet6')).toEqual([])
    } finally {
      cwdSpy.mockRestore()
    }
  })

  it('CET6_DEV_ASSETS 设置时作为候选根末位追加', () => {
    const devApp = {
      isPackaged: false,
      getAppPath: () => '/repo/app',
      getPath: (name: 'userData' | 'exe') =>
        name === 'userData' ? '/repo/userData' : '/repo/app.exe'
    }
    const devAssets = 'D:/dev/custom-assets'
    process.env.CET6_DEV_ASSETS = devAssets

    const roots = getAssetRoots('CET6', devApp)
    expect(roots[roots.length - 1]).toBe(resolve(devAssets))
    expect(roots.filter((p) => p === resolve(devAssets))).toHaveLength(1)
    // 排在末位意味着用户目录与随包素材仍优先
    expect(roots[0]).toBe(join('/repo/userData', 'assets', 'cet6'))
  })
})

describe('根目录缓存与失效', () => {
  afterEach(() => {
    delete process.env.CET6_DEV_ASSETS
    invalidateAssetRoots()
  })

  it('默认调用命中缓存：cwd 变化不影响结果，invalidate 后按新 cwd 重算', () => {
    const before = getAssetRoots('CET4')
    const cwdSpy = vi.spyOn(process, 'cwd').mockReturnValue(join(tmpdir(), 'cet6-cache-probe'))

    try {
      // 缓存命中：即使 cwd 变了，根列表不变
      expect(getAssetRoots('CET4')).toEqual(before)
      invalidateAssetRoots()
      expect(getAssetRoots('CET4')).not.toEqual(before)
    } finally {
      cwdSpy.mockRestore()
    }
  })

  it('existsSync 结果不缓存：同一 roots 下新建文件后立即可命中', () => {
    const dir = mkdtempSync(join(tmpdir(), 'cet6-cache-file-'))
    try {
      expect(resolveAssetFile('2023-06/set1.m4a', 'CET4', [dir])).toBeNull()
      mkdirSync(join(dir, '2023-06'), { recursive: true })
      writeFileSync(join(dir, '2023-06', 'set1.m4a'), 'fake-audio')
      expect(resolveAssetFile('2023-06/set1.m4a', 'CET4', [dir])).toBe(
        join(dir, '2023-06', 'set1.m4a')
      )
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
