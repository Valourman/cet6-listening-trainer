/**
 * 按「卷号」重跑句级时间戳对齐（复用已有 ASR 缓存，不重新转写）。
 *
 * `align-timestamps.ts` 的 CLI 要手工喂两个路径，换个卷就得自己拼目录；
 * 这个入口按 `--paper` 推导路径，方便对单套反复重跑。
 *
 * 用法：
 *   npx tsx scripts/ingest/align-run.ts --paper 2021-12-set1
 *   npx tsx scripts/ingest/align-run.ts --paper 2021-12-set1 --asr <path> --out <path>
 *
 * 读 `assets/raw/cet6/_parsed/<key>.json` 的 transcripts
 * 读 `assets/processed/<YYYY-MM>/set<N>.asr.json` 的 words
 * 写 `assets/processed/<YYYY-MM>/set<N>.aligned.json`
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import {
  buildAlignedPayload,
  formatAlignSummary,
  type AsrPayload,
  type ParsedPaper,
} from './align-timestamps'

const ROOT = fileURLToPath(new URL('../../', import.meta.url))
const PARSED_DIR = join(ROOT, 'assets', 'raw', 'cet6', '_parsed')
const PROCESSED_DIR = join(ROOT, 'assets', 'processed')

/** `2021-12-set1` → { dir: '2021-12', file: 'set1' } */
export function parsePaperKey(key: string): { dir: string; file: string } {
  const match = /^(\d{4}-\d{2})-set(\d+)$/.exec(key.trim())
  if (match === null) {
    throw new Error(`卷号格式不对：${key}（应形如 2021-12-set1）`)
  }
  return { dir: match[1], file: `set${match[2]}` }
}

function readArg(argv: string[], name: string): string | undefined {
  const index = argv.findIndex((arg) => arg === name)
  if (index < 0) return undefined
  const value = argv[index + 1]
  if (value === undefined || value.startsWith('-')) {
    throw new Error(`${name} 后面缺少路径`)
  }
  return value
}

function main(): void {
  const argv = process.argv.slice(2)
  const paperKey = readArg(argv, '--paper')

  if (paperKey === undefined) {
    console.error('用法：npx tsx scripts/ingest/align-run.ts --paper 2021-12-set1 [--asr <path>] [--out <path>]')
    process.exitCode = 1
    return
  }

  let paths: { dir: string; file: string }
  try {
    paths = parsePaperKey(paperKey)
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
    return
  }

  const parsedPath = join(PARSED_DIR, `${paperKey}.json`)
  const asrPath = readArg(argv, '--asr') ?? join(PROCESSED_DIR, paths.dir, `${paths.file}.asr.json`)
  const outPath = readArg(argv, '--out') ?? join(PROCESSED_DIR, paths.dir, `${paths.file}.aligned.json`)

  if (!existsSync(parsedPath)) {
    console.error(`找不到解析结果：${parsedPath}（先跑 npx tsx scripts/ingest/index.ts）`)
    process.exitCode = 1
    return
  }
  if (!existsSync(asrPath)) {
    console.error(`找不到 ASR 缓存：${asrPath}`)
    process.exitCode = 1
    return
  }

  const parsed = JSON.parse(readFileSync(parsedPath, 'utf8')) as ParsedPaper
  const asr = JSON.parse(readFileSync(asrPath, 'utf8')) as AsrPayload

  if (!Array.isArray(asr.words) || asr.words.length === 0) {
    console.error(`ASR 文件里没有 words 字段，需要带词级时间戳重跑：${asrPath}`)
    process.exitCode = 1
    return
  }
  if (parsed.transcripts.length === 0) {
    console.error(`解析结果里没有原文句子：${parsedPath}`)
    process.exitCode = 1
    return
  }

  const result = buildAlignedPayload(parsed, asr)
  writeFileSync(outPath, `${JSON.stringify(result.payload, null, 1)}\n`, 'utf8')

  for (const line of formatAlignSummary(`${paperKey}（${parsed.transcripts.length} 句）`, result)) {
    console.log(line)
  }
  console.log(`  输出 ${outPath}`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main()
}
