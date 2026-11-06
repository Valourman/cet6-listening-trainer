/**
 * 音频脚本共用的路径解析。
 *
 * 原始素材：assets/raw/cet6/<YYYY-MM>/set<N>.m4a
 * 处理产物：assets/processed/<YYYY-MM>/set<N>.mp3
 *           assets/processed/<YYYY-MM>/set<N>.peaks.json
 */
import { mkdirSync } from 'node:fs'
import { basename, dirname, extname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = fileURLToPath(new URL('.', import.meta.url))

export const PROJECT_ROOT = resolve(here, '../..')
export const RAW_ROOT = join(PROJECT_ROOT, 'assets/raw/cet6')
export const PROCESSED_ROOT = join(PROJECT_ROOT, 'assets/processed')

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
 * .../raw/cet6/2023-06/set1.m4a → { yearMonth: '2023-06', fileStem: 'set1', outDir: .../processed/2023-06 }
 */
export function resolvePaperDir(srcPath: string): PaperDir {
  const abs = resolve(srcPath)
  const stem = basename(abs, extname(abs))
  const parent = basename(dirname(abs))
  if (!/^\d{4}-\d{2}$/.test(parent)) {
    throw new Error(`无法从路径推断年月目录（父目录应形如 2023-06）：${abs}`)
  }
  const outDir = join(PROCESSED_ROOT, parent)
  mkdirSync(outDir, { recursive: true })
  return { yearMonth: parent, fileStem: stem, outDir }
}

/** 处理产物路径，如 .../processed/2023-06/set1.mp3 */
export function processedAudioPath(srcPath: string): string {
  const { outDir, fileStem } = resolvePaperDir(srcPath)
  return join(outDir, `${fileStem}.mp3`)
}

/** 波形峰值路径，如 .../processed/2023-06/set1.peaks.json */
export function peaksPath(srcPath: string): string {
  const { outDir, fileStem } = resolvePaperDir(srcPath)
  return join(outDir, `${fileStem}.peaks.json`)
}
