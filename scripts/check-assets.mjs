#!/usr/bin/env node
/**
 * 打包前置校验：确认两个级别的音频素材都在。
 *
 * 背景：`electron-builder.yml` 的 `files` 会把 `assets/raw/{cet4,cet6}/**` 打进 app.asar。
 * 素材目录缺失或为空时 electron-builder 不会报错，只会静默产出「没有音频」的安装包，
 * 装完才发现播放页全空。这个脚本让 `dist:win` 在构建前就失败。
 *
 * 用法：node scripts/check-assets.mjs
 * 退出码：0 = 两个级别都有素材；1 = 有目录缺失或为空。
 */
import { closeSync, existsSync, openSync, readdirSync, readSync, statSync } from 'node:fs'
import { dirname, extname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const PROJECT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const LEVELS = ['cet4', 'cet6']
const AUDIO_EXTENSIONS = new Set(['.m4a', '.mp3', '.opus'])

/** 校验 SQLite 文件头（18/19 字节均为 2 代表 WAL 模式，只读目录打开易崩溃） */
function checkSeedDatabase(problems) {
  const seedPath = join(PROJECT_ROOT, 'resources', 'seed.db')
  if (!existsSync(seedPath)) {
    problems.push('缺失种子库：resources/seed.db（打包态新用户启动需要随包题库）')
    return
  }
  const st = statSync(seedPath)
  if (st.size < 100) {
    problems.push(`种子库异常过小：resources/seed.db (${st.size} bytes)`)
    return
  }
  const walPath = `${seedPath}-wal`
  if (existsSync(walPath) && statSync(walPath).size > 0) {
    problems.push(
      '检测到非空 resources/seed.db-wal，请先执行 PRAGMA wal_checkpoint(TRUNCATE); PRAGMA journal_mode=DELETE; 并清理 -wal/-shm'
    )
  }
  const header = Buffer.alloc(20)
  const fd = openSync(seedPath, 'r')
  try {
    readSync(fd, header, 0, 20, 0)
  } finally {
    closeSync(fd)
  }
  if (header.subarray(0, 16).toString('utf8') !== 'SQLite format 3\0') {
    problems.push('resources/seed.db 不是合法的 SQLite 3 文件')
    return
  }
  if (header[18] === 2 || header[19] === 2) {
    problems.push(
      'resources/seed.db 仍处于 WAL 模式，只读安装目录启动将崩溃；请先执行 PRAGMA journal_mode=DELETE; VACUUM;'
    )
  }
}

/** 递归统计目录下 .m4a / .mp3 / .opus 文件数（大小写不敏感，跳过其他一切文件） */
function countAudioFiles(dir) {
  let count = 0
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = join(dir, entry.name)
    if (entry.isDirectory()) {
      count += countAudioFiles(fullPath)
    } else if (entry.isFile() && AUDIO_EXTENSIONS.has(extname(entry.name).toLowerCase())) {
      count += 1
    }
  }
  return count
}

/** 校验内置白噪音目录存在且至少含 1 个 .opus 音频 */
function checkAmbientAssets(problems) {
  const ambientDir = join(PROJECT_ROOT, 'assets', 'ambient')
  if (!existsSync(ambientDir)) {
    problems.push('缺失内置白噪音目录：assets/ambient')
    return 0
  }
  const opusCount = readdirSync(ambientDir, { withFileTypes: true }).filter(
    (entry) => entry.isFile() && extname(entry.name).toLowerCase() === '.opus'
  ).length
  if (opusCount === 0) {
    problems.push('内置白噪音目录为空：assets/ambient（期望至少 1 个 .opus 文件）')
    return 0
  }
  return opusCount
}

const counts = {}
const problems = []

for (const level of LEVELS) {
  const absoluteDir = join(PROJECT_ROOT, 'assets', 'raw', level)
  const displayDir = relative(PROJECT_ROOT, absoluteDir).split('\\').join('/')

  if (!existsSync(absoluteDir)) {
    problems.push(`缺失目录：${displayDir}`)
    continue
  }

  const count = countAudioFiles(absoluteDir)
  if (count === 0) {
    problems.push(`目录内无音频：${displayDir}（期望至少 1 个 .m4a / .mp3 / .opus，递归统计）`)
    continue
  }
  counts[level] = count
}

const ambientCount = checkAmbientAssets(problems)
checkSeedDatabase(problems)

if (problems.length > 0) {
  for (const problem of problems) {
    console.error(`[check-assets] ${problem}`)
  }
  console.error('[check-assets] 期望：assets/raw/cet4、assets/raw/cet6 与 assets/ambient 均存在且含音频文件')
  console.error('[check-assets] 打包中止：缺素材会产出没有音频的安装包')
  process.exit(1)
}

console.log(
  `${LEVELS.map((level) => `${level}: ${counts[level]} 个`).join(' / ')} / ambient: ${ambientCount} 个`
)
process.exit(0)
