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
import { existsSync, readdirSync } from 'node:fs'
import { dirname, extname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const PROJECT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const LEVELS = ['cet4', 'cet6']
const AUDIO_EXTENSIONS = new Set(['.m4a', '.mp3'])

/** 递归统计目录下 .m4a / .mp3 文件数（大小写不敏感，跳过其他一切文件） */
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
    problems.push(`目录内无音频：${displayDir}（期望至少 1 个 .m4a / .mp3，递归统计）`)
    continue
  }
  counts[level] = count
}

if (problems.length > 0) {
  for (const problem of problems) {
    console.error(`[check-assets] ${problem}`)
  }
  console.error('[check-assets] 期望：assets/raw/cet4 与 assets/raw/cet6 均存在且各含音频文件')
  console.error('[check-assets] 打包中止：缺素材会产出没有音频的安装包')
  process.exit(1)
}

console.log(LEVELS.map((level) => `${level}: ${counts[level]} 个`).join(' / '))
process.exit(0)
