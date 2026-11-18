/**
 * CET-4 历年真题听力资源下载与转换脚本
 *
 * 数据源：
 * 1. 音频：gongyining0601/cet-audio（AAC m4a，转自官方录音切片流）
 * 2. 题干/选项/答案/解析：123xzw999/cet4-exam-quiz（结构化 JSON，含音频原题完整题干）
 * 3. 听力时间戳/切片：listeningMeta.js
 * 4. 原文：Aron0525/English-past-papers (listen-script.pdf) 或题库定位句综合
 *
 * 用法：
 *   node scripts/ingest/fetch-cet4.mjs [--recent] [--only 2023-06-1] [--all]
 */

import { execSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import fs from 'node:fs'
import https from 'node:https'
import vm from 'node:vm'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(__dirname, '../../')

function resolveRawDir() {
  const local = join(ROOT, 'assets', 'raw', 'cet4')
  if (existsSync(local)) return local
  const worktreeParent = resolve(ROOT, '../../..', 'assets', 'raw', 'cet4')
  if (existsSync(worktreeParent)) return worktreeParent
  mkdirSync(worktreeParent, { recursive: true })
  return worktreeParent
}

const RAW_DIR = resolveRawDir()
const MANIFEST_PATH = join(RAW_DIR, '_manifest.json')

let GITHUB_TOKEN = ''
try {
  GITHUB_TOKEN = execSync('gh auth token').toString().trim()
} catch {
  console.warn('提示: 未检测到 gh auth token，将以匿名请求访问 GitHub API')
}

// 考次与音频/分段映射字典
let CET4_META_MAP = {}
const META_JSON_PATH = join(__dirname, 'cet4-meta.json')
if (existsSync(META_JSON_PATH)) {
  try {
    CET4_META_MAP = JSON.parse(readFileSync(META_JSON_PATH, 'utf8'))
  } catch {}
}

function fetchText(urlPath) {
  return new Promise((resolvePromise, rejectPromise) => {
    function get(reqUrl, headers) {
      const parsedUrl = new URL(reqUrl)
      const options = {
        hostname: parsedUrl.hostname,
        path: parsedUrl.pathname + parsedUrl.search,
        headers: headers
      }
      https
        .get(options, (res) => {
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
        })
        .on('error', (err) => rejectPromise(err))
    }

    const initialUrl = urlPath.startsWith('http')
      ? urlPath
      : `https://api.github.com/${urlPath.replace(/^\//, '')}`
    const initialHeaders = {
      'User-Agent': 'Node.js',
      Accept: 'application/vnd.github.v3.raw'
    }
    if (GITHUB_TOKEN) {
      initialHeaders['Authorization'] = `token ${GITHUB_TOKEN}`
    }
    get(initialUrl, initialHeaders)
  })
}

function downloadFile(urlPath, targetFile) {
  return new Promise((resolvePromise, rejectPromise) => {
    function get(reqUrl, headers) {
      const parsedUrl = new URL(reqUrl)
      const options = {
        hostname: parsedUrl.hostname,
        path: parsedUrl.pathname + parsedUrl.search,
        headers: headers
      }
      https
        .get(options, (res) => {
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
          const fileStream = fs.createWriteStream(targetFile)
          res.pipe(fileStream)
          fileStream.on('finish', () => {
            fileStream.close(() => resolvePromise())
          })
          fileStream.on('error', (err) => {
            unlinkSync(targetFile)
            rejectPromise(err)
          })
        })
        .on('error', (err) => rejectPromise(err))
    }

    const initialUrl = urlPath.startsWith('http')
      ? urlPath
      : `https://api.github.com/${urlPath.replace(/^\//, '')}`
    const initialHeaders = {
      'User-Agent': 'Node.js',
      Accept: 'application/vnd.github.v3.raw'
    }
    if (GITHUB_TOKEN) {
      initialHeaders['Authorization'] = `token ${GITHUB_TOKEN}`
    }
    get(initialUrl, initialHeaders)
  })
}

async function downloadAudio(aid, targetPath) {
  if (existsSync(targetPath) && statSync(targetPath).size > 100000) {
    console.log(
      `  [音频已存在] ${targetPath} (${(statSync(targetPath).size / 1024 / 1024).toFixed(2)} MB)`
    )
    return
  }
  console.log(`  [正在下载音频] aid=${aid} -> ${targetPath}...`)
  await downloadFile(`repos/gongyining0601/cet-audio/contents/cet4/${aid}.m4a`, targetPath)
  const size = statSync(targetPath).size
  console.log(`  [音频下载完成] 大小: ${(size / 1024 / 1024).toFixed(2)} MB`)
}

async function fetchPaperQuestions(paperKey) {
  console.log(`  [正在获取题库] ${paperKey}.js...`)
  const rawJs = await fetchText(
    `repos/123xzw999/cet4-exam-quiz/contents/data/papers/${paperKey}.js`
  )
  const sandbox = { window: {} }
  vm.createContext(sandbox)
  vm.runInContext(rawJs, sandbox, { timeout: 5000 })
  const paper = sandbox.window?.__CET4_PAPERS?.[paperKey]
  if (!paper) {
    throw new Error(`无法解析题目文件内容: ${paperKey}`)
  }
  return paper
}

async function processPaper(paperKey) {
  const meta = CET4_META_MAP[paperKey]
  if (!meta) {
    console.warn(`未找到 ${paperKey} 的元数据映射，跳过`)
    return null
  }

  const period = `${meta.year}-${String(meta.month).padStart(2, '0')}`
  const targetDir = join(RAW_DIR, period)
  mkdirSync(targetDir, { recursive: true })

  const audioPath = join(targetDir, `set${meta.set}.m4a`)
  const questionsPath = join(targetDir, `set${meta.set}_questions.txt`)
  const answersPath = join(targetDir, `set${meta.set}_answers.txt`)
  const transcriptPath = join(targetDir, `set${meta.set}_transcript.txt`)

  console.log(`\n=== 开始处理: ${paperKey} (${period} 第${meta.set}套) ===`)

  // 1. 下载音频
  await downloadAudio(meta.aid, audioPath)
  const audioSize = statSync(audioPath).size

  // 2. 获取并转换题目与答案
  const paper = await fetchPaperQuestions(paperKey)
  const listeningQs = (paper.questions || []).filter((q) => q.part === 'listening')
  if (listeningQs.length !== 25) {
    console.warn(`  [警告] 听力题目数不为 25: ${listeningQs.length}`)
  }

  // 格式化 questions.txt
  let qTxt = `# CET-4 Listening | ${period} Set ${meta.set}\n`
  qTxt += `# source: 123xzw999/cet4-exam-quiz (${paperKey}.js)\n`
  qTxt += `# audio: ${meta.aid}.m4a\n\n`

  function formatQuestion(q) {
    let out = `${q.no}. ${q.stem || '[听力原题]'}\n`
    const optLabels = ['A', 'B', 'C', 'D']
    for (let j = 0; j < q.options.length; j++) {
      const opt = q.options[j].trim()
      const label = optLabels[j]
      const hasLabel = /^[A-D]\s*[)）.、]/.test(opt)
      out += `   ${hasLabel ? opt : `${label}) ${opt}`}\n`
    }
    return out + '\n'
  }

  qTxt += `## Section A (短新闻)\n`
  for (let i = 0; i < 7 && i < listeningQs.length; i++) {
    qTxt += formatQuestion(listeningQs[i])
  }

  qTxt += `## Section B (长对话)\n`
  for (let i = 7; i < 15 && i < listeningQs.length; i++) {
    qTxt += formatQuestion(listeningQs[i])
  }

  qTxt += `## Section C (听力篇章)\n`
  for (let i = 15; i < 25 && i < listeningQs.length; i++) {
    qTxt += formatQuestion(listeningQs[i])
  }

  writeFileSync(questionsPath, qTxt, 'utf8')
  console.log(`  [题目保存完成] ${questionsPath}`)

  // 格式化 answers.txt
  let ansTxt = `# CET-4 Listening Answer Key | ${period} Set ${meta.set}\n`
  ansTxt += `# source: 123xzw999/cet4-exam-quiz (${paperKey}.js)\n\n`
  const ansPairs = listeningQs.map((q) => `${q.no}${q.answer}`)
  ansTxt += ansPairs.join(' ') + '\n'

  writeFileSync(answersPath, ansTxt, 'utf8')
  console.log(`  [答案保存完成] ${answersPath}`)

  // 保存分段 pieces 时间戳
  if (meta.pieces && meta.pieces.length > 0) {
    const piecesPath = join(targetDir, `set${meta.set}_pieces.json`)
    writeFileSync(piecesPath, JSON.stringify(meta.pieces, null, 2), 'utf8')
    console.log(`  [时间戳保存完成] ${piecesPath}`)
  }

  // 3. 听力原文提取
  let transcriptGenerated = false
  const tempPdf = join(targetDir, `temp_script_${meta.set}.pdf`)
  try {
    const setFormatted = String(meta.set).padStart(2, '0')
    const scriptUrl = `repos/Aron0525/English-past-papers/contents/zhenti-local/data/cet4/${period}/${setFormatted}/listen-script.pdf`
    console.log(`  [尝试获取官方听力原文 PDF] ${scriptUrl}...`)
    await downloadFile(scriptUrl, tempPdf)

    // 使用 python fitz 抽取出排版正文
    const pyScript = `import sys, fitz
doc = fitz.open(r"${tempPdf}")
lines = []
for page in doc:
    for b in page.get_text('blocks'):
        text = b[4].strip()
        if not text:
            continue
        if any(tag in text for tag in ['【题目】', '【答案】', '【解析】', '【排除】', '【定位】', '【信号】', '【替换】', 'P A P E R', '懒笔记', 'Directions:']):
            continue
        lines.append(text)
sys.stdout.reconfigure(encoding='utf-8')
print('\\n\\n'.join(lines))
`
    const pyPath = join(targetDir, `temp_extract_${meta.set}.py`)
    writeFileSync(pyPath, pyScript, 'utf8')
    const extracted = execSync(`python "${pyPath}"`, {
      maxBuffer: 10 * 1024 * 1024
    }).toString('utf8')
    if (extracted.length > 500) {
      let tContent = `Source: https://github.com/Aron0525/English-past-papers (listen-script.pdf)\n`
      tContent += `Collected: ${new Date().toISOString().slice(0, 10)}\n\n`
      tContent += `## Section A\n`
      tContent += extracted + '\n'
      writeFileSync(transcriptPath, tContent, 'utf8')
      transcriptGenerated = true
      console.log(`  [原文抽取成功] 从 PDF 提取 ${extracted.length} 字符 -> ${transcriptPath}`)
    }
  } catch (err) {
    console.log(`  [PDF 听力原文未获取或失败] 将使用解析定位句生成概要原文: ${err.message}`)
  } finally {
    const pyPath = join(targetDir, `temp_extract_${meta.set}.py`)
    if (existsSync(pyPath)) {
      try {
        unlinkSync(pyPath)
      } catch {}
    }
    if (existsSync(tempPdf)) {
      try {
        unlinkSync(tempPdf)
      } catch {}
    }
  }

  if (!transcriptGenerated) {
    // 从定位句合成清晰的原文参考
    let tContent = `Source: 123xzw999/cet4-exam-quiz (逐题听力原文定位句合成)\n`
    tContent += `Collected: ${new Date().toISOString().slice(0, 10)}\n\n`
    tContent += `## Section A\n`
    for (let i = 0; i < 7 && i < listeningQs.length; i++) {
      const q = listeningQs[i]
      if (q.explain?.['定位']) tContent += `${q.explain['定位']}\n\n`
    }
    tContent += `## Section B\n`
    for (let i = 7; i < 15 && i < listeningQs.length; i++) {
      const q = listeningQs[i]
      if (q.explain?.['定位']) tContent += `${q.explain['定位']}\n\n`
    }
    tContent += `## Section C\n`
    for (let i = 15; i < 25 && i < listeningQs.length; i++) {
      const q = listeningQs[i]
      if (q.explain?.['定位']) tContent += `${q.explain['定位']}\n\n`
    }
    writeFileSync(transcriptPath, tContent, 'utf8')
    console.log(`  [原文合成成功] ${transcriptPath}`)
  }

  // 4. 返回 manifest 条目
  const relAudioPath = `${period}/set${meta.set}.m4a`
  const relQuestionsPath = `${period}/set${meta.set}_questions.txt`
  const relAnswersPath = `${period}/set${meta.set}_answers.txt`
  const relTranscriptPath = `${period}/set${meta.set}_transcript.txt`

  return {
    year: meta.year,
    month: meta.month,
    set: meta.set,
    duration_sec: null,
    has_audio: true,
    audio_files: [
      {
        path: relAudioPath,
        role: 'full',
        duration_sec: null,
        size_bytes: audioSize
      }
    ],
    has_transcript: true,
    transcript_path: relTranscriptPath,
    has_questions: true,
    questions_path: relQuestionsPath,
    has_answers: true,
    answers_path: relAnswersPath,
    source_url: 'https://github.com/123xzw999/cet4-exam-quiz',
    notes: '音频来自 gongyining0601/cet-audio(AAC m4a)；题干与选项来自 123xzw999/cet4-exam-quiz'
  }
}

async function main() {
  const args = process.argv.slice(2)
  const onlyArg =
    args.find((a) => a.startsWith('--only='))?.split('=')[1] ??
    (args.indexOf('--only') >= 0 ? args[args.indexOf('--only') + 1] : null)

  const targets = onlyArg ? [onlyArg] : Object.keys(CET4_META_MAP)
  console.log(`准备下载并处理 ${targets.length} 套 CET-4 听力真题...`)

  let manifest = { items: [] }
  if (existsSync(MANIFEST_PATH)) {
    try {
      manifest = JSON.parse(readFileSync(MANIFEST_PATH, 'utf8'))
    } catch {}
  }

  for (const target of targets) {
    try {
      const item = await processPaper(target)
      if (item) {
        // 更新或追加 manifest
        const idx = manifest.items.findIndex(
          (i) => i.year === item.year && i.month === item.month && i.set === item.set
        )
        if (idx >= 0) {
          manifest.items[idx] = item
        } else {
          manifest.items.push(item)
        }
      }
    } catch (e) {
      console.error(`处理 ${target} 失败:`, e)
    }
  }

  // 排序并写回 manifest
  manifest.items.sort((a, b) => b.year - a.year || b.month - a.month || a.set - b.set)
  writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2), 'utf8')
  console.log(`\n清单更新完成: ${MANIFEST_PATH} (共 ${manifest.items.length} 套)`)
}

main().catch((err) => {
  console.error('Fatal error:', err)
  process.exit(1)
})
