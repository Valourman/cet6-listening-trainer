/**
 * 音频脚本共用的路径解析。
 *
 * 目录按考试级别隔离（`--level`，默认 cet6）：
 * 原始素材：assets/raw/<level>/<YYYY-MM>/set<N>.m4a
 * 处理产物：assets/processed/<level>/<YYYY-MM>/set<N>.mp3
 *           assets/processed/<level>/<YYYY-MM>/set<N>.peaks.json
 *
 * 级别必须进产物路径：cet4 与 cet6 存在同月同套（2023-06/set1），
 * 不分级会让后跑的级别直接覆盖前一个级别的产物。
 *
 * 迁移提示：加级别段之前产出的 `assets/processed/<YYYY-MM>/` 需要一次性搬到
 * `assets/processed/cet6/<YYYY-MM>/`，否则按默认级别扫描的脚本看不到它们。
 */
import { mkdirSync } from 'node:fs'
import { basename, dirname, extname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = fileURLToPath(new URL('.', import.meta.url))

export const PROJECT_ROOT = resolve(here, '../..')
export const DEFAULT_LEVEL = 'cet6'

/** 'CET-4' / 'cet-4' / 'cet4' → 'cet4'；缺省取默认级别，无法识别直接报错 */
export function toAudioLevel(raw?: string | null): string {
  const value = (raw ?? DEFAULT_LEVEL).toLowerCase().replace(/[^a-z0-9]/g, '')
  if (value === 'cet4' || value === 'cet6') return value
  throw new Error(`不支持的级别：${raw}（仅支持 cet4 / cet6）`)
}

/** 原始素材根：assets/raw/<level> */
export function rawRoot(level?: string | null): string {
  return join(PROJECT_ROOT, 'assets/raw', toAudioLevel(level))
}

/** 处理产物根：assets/processed/<level> */
export function processedRoot(level?: string | null): string {
  return join(PROJECT_ROOT, 'assets/processed', toAudioLevel(level))
}

/** 默认级别的根，保留给还没接 `--level` 的调用点 */
export const RAW_ROOT = rawRoot()
export const PROCESSED_ROOT = processedRoot()

/** 从 `.../raw/cet4/2023-06/set1.m4a` 反推级别；路径里没有级别段时用默认级别 */
export function inferLevel(srcPath: string): string {
  const matched = /[\\/]raw[\\/](cet[46])[\\/]/i.exec(srcPath)
  return matched ? toAudioLevel(matched[1]) : DEFAULT_LEVEL
}

/** 直接执行该脚本时返回 true，被 import 时返回 false */
export function isMainModule(metaUrl: string): boolean {
  const entry = process.argv[1]
  if (!entry) return false
  try {
    return metaUrl === pathToFileURL(resolve(entry)).href
  } catch {
    return false
  }
}

export interface PaperDir {
  /** 形如 2023-06 */
  yearMonth: string
  /** 形如 set1 / set1_SA */
  fileStem: string
  outDir: string
}

/**
 * 由原始文件路径推断输出目录。
 * .../raw/cet6/2023-06/set1.m4a → { yearMonth: '2023-06', fileStem: 'set1', outDir: .../processed/cet6/2023-06 }
 *
 * 未显式传 level 时按源文件所在级别推断，避免把 cet4 的产物写进 cet6 目录。
 */
export function resolvePaperDir(srcPath: string, level?: string | null): PaperDir {
  const abs = resolve(srcPath)
  const stem = basename(abs, extname(abs))
  const parent = basename(dirname(abs))
  if (!/^\d{4}-\d{2}$/.test(parent)) {
    throw new Error(`无法从路径推断年月目录（父目录应形如 2023-06）：${abs}`)
  }
  const outDir = join(processedRoot(level ?? inferLevel(abs)), parent)
  mkdirSync(outDir, { recursive: true })
  return { yearMonth: parent, fileStem: stem, outDir }
}

/** 处理产物路径，如 .../processed/cet6/2023-06/set1.mp3 */
export function processedAudioPath(srcPath: string, level?: string | null): string {
  const { outDir, fileStem } = resolvePaperDir(srcPath, level)
  return join(outDir, `${fileStem}.mp3`)
}

/** 波形峰值路径，如 .../processed/cet6/2023-06/set1.peaks.json */
export function peaksPath(srcPath: string, level?: string | null): string {
  const { outDir, fileStem } = resolvePaperDir(srcPath, level)
  return join(outDir, `${fileStem}.peaks.json`)
}
