#!/usr/bin/env node
/**
 * 从既有 app.asar（构建产物，内含转码前的原始音频）中恢复指定音频到 assets/raw。
 *
 * 用法：node scripts/audio/restore-from-asar.mjs <asar 路径> <asar 内相对路径> <落地绝对路径>
 * 例：node scripts/audio/restore-from-asar.mjs release/latest/win-unpacked/resources/app.asar \
 *        assets/raw/cet4/2025-06/set1.m4a assets/raw/cet4/2025-06/set1.m4a
 */
import { writeFileSync, mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { extractFile, listPackage } from '@electron/asar'

const [, , archiveArg, innerArg, outArg] = process.argv
if (!archiveArg || !innerArg || !outArg) {
  console.error('用法：node scripts/audio/restore-from-asar.mjs <asar> <innerPath> <outPath>')
  process.exit(1)
}

const archive = resolve(archiveArg)
const outPath = resolve(outArg)

// asar 内部路径在不同 API 里形式不一致（listPackage 用反斜杠、extractFile 用正斜杠），
// 所以这里逐个候选尝试，谁成功用谁，而不是先按 available 判断。
const normalized = innerArg.replace(/^[\\/]+/, '').split('/').join('\\')
const candidates = [
  innerArg,
  normalized,
  `\\${normalized}`,
  `/${normalized.split('\\').join('/')}`,
  normalized.split('\\').join('/')
]
const available = new Set(listPackage(archive))

function existsInListing(p) {
  return available.has(p) || available.has(p.replace(/\//g, '\\')) || available.has(`\\${p.replace(/^[\\/]+/, '')}`)
}

let hit = null
let buf = null
for (const candidate of candidates) {
  if (!existsInListing(candidate)) continue
  try {
    buf = extractFile(archive, candidate)
    hit = candidate
    break
  } catch {
    // 该形式被 extractFile 拒绝，换下一个
  }
}

if (!hit || !buf) {
  console.error(`[restore] 归档内未找到：${innerArg}`)
  console.error('[restore] 可用的同类条目示例：')
  console.error(
    [...available]
      .filter((p) => /\.(m4a|mp3|opus)$/.test(p))
      .slice(0, 5)
      .join('\n')
  )
  process.exit(2)
}

mkdirSync(dirname(outPath), { recursive: true })
writeFileSync(outPath, buf)
console.log(`[restore] 已恢复 ${hit} → ${outPath}（${(buf.length / (1024 * 1024)).toFixed(2)} MB）`)
