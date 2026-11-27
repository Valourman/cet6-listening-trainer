#!/usr/bin/env node
/**
 * 拉取 123xzw999/cet4-exam-quiz 与 123xzw999/cet6-exam-quiz 原始试卷 JSON 缓存至 .tmp/reading-raw/。
 * 已存在且非空的缓存文件自动跳过，支持断点续传。
 *
 * 用法：
 *   node scripts/ingest/fetch-reading.mjs [--force]
 */
import { execSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import https from 'node:https'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(__dirname, '../..')
const RAW_CACHE_DIR = join(ROOT, '.tmp', 'reading-raw')

const FORCE = process.argv.includes('--force')

let GITHUB_TOKEN = ''
try {
  GITHUB_TOKEN = execSync('gh auth token', { stdio: ['ignore', 'pipe', 'ignore'] })
    .toString()
    .trim()
} catch {
  // ignore
}

function fetchText(urlPath) {
  return new Promise((resolvePromise, rejectPromise) => {
    function get(reqUrl, headers) {
      const parsed = new URL(reqUrl)
      https
        .get(
          {
            hostname: parsed.hostname,
            path: parsed.pathname + parsed.search,
            headers
          },
          (res) => {
            if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
              const nextUrl = res.headers.location
              const nextHeaders = nextUrl.includes('github.com')
                ? headers
                : { 'User-Agent': 'Node.js' }
              return get(nextUrl, nextHeaders)
            }
            if (res.statusCode !== 200) {
              return rejectPromise(new Error(`HTTP ${res.statusCode}: ${res.statusMessage}`))
            }
            let data = ''
            res.on('data', (chunk) => (data += chunk))
            res.on('end', () => resolvePromise(data))
          }
        )
        .on('error', rejectPromise)
    }

    const initialUrl = urlPath.startsWith('http')
      ? urlPath
      : `https://api.github.com/${urlPath.replace(/^\//, '')}`
    const headers = {
      'User-Agent': 'Node.js',
      Accept: 'application/vnd.github.v3.raw'
    }
    if (GITHUB_TOKEN) headers.Authorization = `token ${GITHUB_TOKEN}`
    get(initialUrl, headers)
  })
}

async function fetchRepo(level, repo, globalVarName) {
  const outDir = join(RAW_CACHE_DIR, level.toLowerCase())
  mkdirSync(outDir, { recursive: true })

  console.log(`[fetch-reading] 获取 ${repo} 文件清单...`)
  const listRaw = await fetchText(`repos/${repo}/contents/data/papers`)
  const files = JSON.parse(listRaw).filter((f) => f.name.endsWith('.js'))
  console.log(`[fetch-reading] ${level}: 共发现 ${files.length} 个文件`)

  let downloaded = 0
  let skipped = 0
  let failed = 0

  for (const f of files) {
    const jsonName = f.name.replace(/\.js$/, '.json')
    const targetPath = join(outDir, jsonName)
    if (!FORCE && existsSync(targetPath) && statSync(targetPath).size > 200) {
      skipped += 1
      continue
    }

    try {
      const rawJs = await fetchText(`repos/${repo}/contents/data/papers/${f.name}`)
      const sandbox = { window: {} }
      vm.runInNewContext(rawJs, sandbox)
      const map =
        sandbox.window[globalVarName] ||
        sandbox.window.__CET4_PAPERS ||
        sandbox.window.__CET6_PAPERS
      const key = f.name.replace(/\.js$/, '')
      const paper = map?.[key] ?? (map ? Object.values(map)[0] : null)
      if (!paper) throw new Error(`未解析到试卷对象 ${key}`)

      writeFileSync(targetPath, JSON.stringify(paper, null, 2), 'utf8')
      downloaded += 1
    } catch (err) {
      failed += 1
      console.warn(
        `[fetch-reading] 跳过失败文件 ${level}/${f.name}: ${err instanceof Error ? err.message : String(err)}`
      )
    }
  }

  console.log(
    `[fetch-reading] ${level} 完成：新下载 ${downloaded}，缓存复用 ${skipped}，失败 ${failed}`
  )
}

async function main() {
  await fetchRepo('CET4', '123xzw999/cet4-exam-quiz', '__CET4_PAPERS')
  await fetchRepo('CET6', '123xzw999/cet6-exam-quiz', '__CET6_PAPERS')
}

main().catch((err) => {
  console.error('[fetch-reading] 致命错误：', err)
  process.exit(1)
})
