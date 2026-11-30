#!/usr/bin/env node
/**
 * 音频素材完整性体检：核对 resources/seed.db 里登记的所有音频，在 assets/raw 下
 * 是否能按「原扩展名」或「同名 .opus」命中。用于降码率转码后的回归验证。
 *
 * 用法：node scripts/audio/check-audio-coverage.mjs
 * 退出码：0 = 全部命中；1 = 有缺失。
 */
import { existsSync, readdirSync, statSync } from 'node:fs'
import { extname, join, resolve } from 'node:path'
import Database from 'better-sqlite3'

const ROOT = resolve(import.meta.dirname, '../..')
const SEED = join(ROOT, 'resources', 'seed.db')

if (!existsSync(SEED)) {
  console.error(`[coverage] 未找到种子库：${SEED}`)
  process.exit(1)
}

const db = new Database(SEED, { readonly: true })
const rows = db
  .prepare(
    `SELECT p.level AS level, a.file_path AS file_path, a.duration_ms AS duration_ms
       FROM audio_assets a
       JOIN papers p ON p.id = a.paper_id
      ORDER BY p.level, a.file_path`
  )
  .all()
db.close()

let missing = 0
let totalBytes = 0
const missingList = []

for (const row of rows) {
  const levelDir = join(ROOT, 'assets', 'raw', String(row.level).toLowerCase())
  const exact = join(levelDir, row.file_path)
  const ext = extname(row.file_path)
  const opusCandidate = join(levelDir, row.file_path.slice(0, row.file_path.length - ext.length) + '.opus')

  const hit = existsSync(exact) ? exact : existsSync(opusCandidate) ? opusCandidate : null
  if (!hit) {
    missing += 1
    missingList.push(`${row.level}/${row.file_path}`)
    continue
  }
  totalBytes += statSync(hit).size
}

// 顺带统计磁盘上未被 seed.db 引用的散落音频与同名多格式并存（避免重复打进 app.asar）
const referencedBases = new Set(
  rows.map((r) => `${String(r.level).toLowerCase()}/${String(r.file_path).replace(/\\/g, '/').replace(/\.[^.]+$/, '')}`)
)
const stray = []
const byBase = new Map()
for (const level of ['cet4', 'cet6']) {
  const dir = join(ROOT, 'assets', 'raw', level)
  if (!existsSync(dir)) continue
  const walk = (d) => {
    for (const entry of readdirSync(d, { withFileTypes: true })) {
      const full = join(d, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (/\.(m4a|mp3|opus)$/i.test(entry.name)) {
        const rel = `${level}/${full.slice(join(ROOT, 'assets', 'raw', level).length + 1).replace(/\\/g, '/')}`
        const base = rel.replace(/\.[^.]+$/, '')
        const list = byBase.get(base) ?? []
        list.push(rel)
        byBase.set(base, list)
        if (!referencedBases.has(base)) stray.push(rel)
      }
    }
  }
  walk(dir)
}
const duplicates = [...byBase.values()].filter((list) => list.length > 1)

console.log(`[coverage] seed.db 登记音频 ${rows.length} 个，磁盘命中 ${rows.length - missing} 个，合计 ${(totalBytes / (1024 * 1024)).toFixed(2)} MB`)
if (duplicates.length > 0) {
  console.warn(`[coverage] 警告：发现 ${duplicates.length} 组同名多格式音频并存（会重复打进安装包）：${duplicates.slice(0, 5).map((g) => g.join(' + ')).join('; ')}`)
}
if (stray.length > 0) {
  console.log(`[coverage] 未被 seed.db 引用的散落音频 ${stray.length} 个：${stray.slice(0, 5).join(', ')}${stray.length > 5 ? ' …' : ''}`)
}
if (missing > 0) {
  console.error(`[coverage] 缺失 ${missing} 个：`)
  for (const m of missingList.slice(0, 20)) console.error(`  - ${m}`)
  process.exit(1)
}
console.log('[coverage] OK：全部音频均可解析（原扩展名或 .opus 兜底）')
