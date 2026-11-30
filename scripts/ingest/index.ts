/**
 * 素材解析入口（docs/06 §6 中间格式）
 *
 * 用法：
 *   npx tsx scripts/ingest/index.ts
 *
 * 读 `assets/raw/cet6/_manifest.json`，逐套产出 `assets/raw/cet6/_parsed/<YYYY>-<MM>-set<N>.json`。
 * 时间戳（audio.durationMs / transcripts.startMs|endMs / questions.audioStartMs）一律为 null，
 * 由 `scripts/audio/*` 的对齐任务回填。
 */
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ANSWER_LABELS, parseAnswers, TOTAL_ANSWERS, type AnswerLabel } from './parse-answers'
import { parseQuestions, TOTAL_QUESTIONS } from './parse-questions'
import { parseTranscript, type ParsedTranscriptLine } from './parse-transcript'

const ROOT = fileURLToPath(new URL('../../', import.meta.url))

const args = process.argv.slice(2)
const levelArg =
  args.find((a) => a.startsWith('--level='))?.split('=')[1] ??
  (args.includes('cet4') ? 'cet4' : 'cet6')
const LEVEL: 'cet4' | 'cet6' = levelArg.toLowerCase() === 'cet4' ? 'cet4' : 'cet6'
const LEVEL_CODE: 'CET4' | 'CET6' = LEVEL === 'cet4' ? 'CET4' : 'CET6'

function resolveRawDir(): string {
  const local = join(ROOT, 'assets', 'raw', LEVEL)
  if (existsSync(local)) return local
  const worktreeParent = resolve(ROOT, '../../..', 'assets', 'raw', LEVEL)
  if (existsSync(worktreeParent)) return worktreeParent
  return local
}

const RAW_DIR = resolveRawDir()
const OUT_DIR = join(RAW_DIR, '_parsed')
const MANIFEST_PATH = join(RAW_DIR, '_manifest.json')

/** 单个选项出现次数超过该值即告警，多半是答案错位（docs/06 §8 第 4 条） */
const ANSWER_SKEW_LIMIT = 12

interface ManifestAudioFile {
  path: string
  role: string
  duration_sec: number | null
  size_bytes: number
}

interface ManifestItem {
  year: number
  month: number
  set: number
  audio_files: ManifestAudioFile[]
  has_transcript: boolean
  transcript_path: string | null
  has_questions: boolean
  questions_path: string | null
  has_answers: boolean
  answers_path: string | null
  notes?: string
}

interface Manifest {
  items: ManifestItem[]
}

interface PaperJson {
  year: number
  month: number
  setNo: number
  title: string
  level: 'CET4' | 'CET6'
  durationMs: number | null
}

interface AudioJson {
  filePath: string
  format: string
  durationMs: number | null
  sampleRate: number | null
  channels: number | null
  byteSize: number | null
  checksum: string | null
}

interface QuestionJson {
  qNo: number
  section: string
  type: string
  stem: string | null
  stemSource: string | null
  audioStartMs: number | null
  audioEndMs: number | null
  answerLabel: AnswerLabel
  options: { label: string; content: string }[]
}

interface IngestJson {
  paper: PaperJson
  audio: AudioJson | null
  questions: QuestionJson[]
  transcripts: ParsedTranscriptLine[]
}

interface SetResult {
  key: string
  qCount: number
  optionCount: number
  answerCount: number
  transcriptCount: number
  /** 去重丢掉多少句（重复块） */
  dedupeRemoved: number
  status: 'OK' | 'SKIP' | 'FAIL'
  detail: string
}

function padDisplay(text: string, target: number): string {
  const width = [...text].reduce((sum, ch) => {
    const code = ch.codePointAt(0) ?? 0
    const wide =
      code >= 0x1100 &&
      (code <= 0x115f || (code >= 0x2e80 && code <= 0xa4cf) || (code >= 0xff00 && code <= 0xff60))
    return sum + (wide ? 2 : 1)
  }, 0)
  return text + ' '.repeat(Math.max(0, target - width))
}

function buildTitle(item: ManifestItem): string {
  const base = `${item.year}年${item.month}月 ${LEVEL_CODE === 'CET4' ? 'CET-4' : 'CET-6'} 听力`
  return item.set > 1 ? `${base}（第${item.set}套）` : base
}

function pickAudio(item: ManifestItem): AudioJson | null {
  const full = item.audio_files.find((file) => file.role === 'full') ?? item.audio_files[0]
  if (full === undefined) return null
  const absolute = join(RAW_DIR, full.path)
  const exists = existsSync(absolute)
  const size = exists ? statSync(absolute).size : (full.size_bytes ?? null)
  return {
    filePath: full.path.replace(/\\/g, '/'),
    format: extname(full.path).replace(/^\./, '').toLowerCase(),
    // 时长由音频探测任务回填
    durationMs: null,
    sampleRate: null,
    channels: null,
    byteSize: size,
    checksum: null
  }
}

function validateSet(
  questions: QuestionJson[],
  answers: Map<number, AnswerLabel>,
  transcriptCount: number
): { errors: string[]; warnings: string[] } {
  const errors: string[] = []
  const warnings: string[] = []

  // 1. 题目数
  if (questions.length !== TOTAL_QUESTIONS) {
    errors.push(`题目数 ${questions.length} ≠ ${TOTAL_QUESTIONS}`)
  }
  // 2. 每题选项数
  const badOptions = questions.filter((q) => q.options.length !== 4)
  if (badOptions.length > 0) {
    errors.push(
      `选项数异常：${badOptions.map((q) => `第${q.qNo}题有${q.options.length}项`).join('、')}`
    )
  }
  // 3. 答案标签合法 + 每题都有答案
  const badLabels = [...answers.entries()].filter(([, label]) => !ANSWER_LABELS.includes(label))
  if (badLabels.length > 0) {
    errors.push(`答案标签非法：${badLabels.map(([qNo, label]) => `${qNo}=${label}`).join('、')}`)
  }
  if (answers.size !== TOTAL_ANSWERS) {
    errors.push(`答案数 ${answers.size} ≠ ${TOTAL_ANSWERS}`)
  }
  const noAnswer = questions.filter((q) => !answers.has(q.qNo))
  if (noAnswer.length > 0) {
    errors.push(`以下题号缺答案：${noAnswer.map((q) => q.qNo).join(',')}`)
  }
  // 4. 答案分布
  const distribution = new Map<AnswerLabel, number>()
  for (const label of answers.values()) {
    distribution.set(label, (distribution.get(label) ?? 0) + 1)
  }
  const skew = [...distribution.entries()].filter(([, count]) => count > ANSWER_SKEW_LIMIT)
  if (skew.length > 0) {
    warnings.push(
      `答案分布可疑：${skew.map(([label, count]) => `${label}=${count}次`).join('、')}（>${ANSWER_SKEW_LIMIT}）`
    )
  }
  if (transcriptCount > 0 && transcriptCount < 120) {
    warnings.push(`原文仅 ${transcriptCount} 句（自检建议 ≥120）`)
  }

  return { errors, warnings }
}

function getQuestionPieceTimes(
  qNo: number,
  pieces: { label: string; start: number; end: number }[]
): { audioStartMs: number | null; audioEndMs: number | null } {
  for (const p of pieces) {
    const m = /(\d+)[–-](\d+)\s*题/.exec(p.label)
    if (m) {
      const startQ = Number(m[1])
      const endQ = Number(m[2])
      if (qNo >= startQ && qNo <= endQ) {
        return {
          audioStartMs: Math.round(p.start * 1000),
          audioEndMs: Math.round(p.end * 1000)
        }
      }
    }
  }
  return { audioStartMs: null, audioEndMs: null }
}

function processItem(item: ManifestItem): SetResult {
  const key = `${item.year}-${String(item.month).padStart(2, '0')}-set${item.set}`
  const empty: SetResult = {
    key,
    qCount: 0,
    optionCount: 0,
    answerCount: 0,
    transcriptCount: 0,
    dedupeRemoved: 0,
    status: 'SKIP',
    detail: ''
  }

  if (item.questions_path === null || item.answers_path === null) {
    const missing = [
      item.questions_path === null ? '题库' : '',
      item.answers_path === null ? '答案' : ''
    ]
      .filter((part) => part !== '')
      .join('+')
    return { ...empty, detail: `缺${missing}，无法判分不入库` }
  }

  const questionsFile = join(RAW_DIR, item.questions_path)
  const answersFile = join(RAW_DIR, item.answers_path)
  if (!existsSync(questionsFile))
    return { ...empty, status: 'FAIL', detail: `题库文件不存在：${item.questions_path}` }
  if (!existsSync(answersFile))
    return { ...empty, status: 'FAIL', detail: `答案文件不存在：${item.answers_path}` }

  const questions = parseQuestions(readFileSync(questionsFile, 'utf8'), item.questions_path, LEVEL_CODE)
  const answers = parseAnswers(readFileSync(answersFile, 'utf8'))

  const notes: string[] = []
  const outOfOrder = questions.some(
    (question, index) => index > 0 && question.lineNo < questions[index - 1].lineNo
  )
  if (outOfOrder) notes.push('题库题块在文件中乱序，已按题号重排')

  let transcripts: ParsedTranscriptLine[] = []
  let dedupeRemoved = 0
  if (item.transcript_path !== null) {
    const transcriptFile = join(RAW_DIR, item.transcript_path)
    if (existsSync(transcriptFile)) {
      const parsed = parseTranscript(readFileSync(transcriptFile, 'utf8'))
      transcripts = parsed.lines
      dedupeRemoved = parsed.dedupe.removed
      if (transcripts.length === 0) notes.push('原文无可解析正文')
      if (dedupeRemoved > 0) {
        const detail = parsed.dedupe.blocks
          .map(
            (block) =>
              `原 seq ${block.startSeq}–${block.startSeq + block.length - 1} 重复 seq ${block.similarToSeq}`
          )
          .join('、')
        notes.push(`去掉重复块 ${dedupeRemoved} 句（${detail}）`)
      }
    } else {
      notes.push('原文文件不存在')
    }
  }

  const piecesPath = join(
    RAW_DIR,
    `${item.year}-${String(item.month).padStart(2, '0')}`,
    `set${item.set}_pieces.json`
  )
  let pieces: { label: string; start: number; end: number }[] = []
  if (existsSync(piecesPath)) {
    try {
      pieces = JSON.parse(readFileSync(piecesPath, 'utf8'))
    } catch {
      /* 忽略坏的 pieces JSON */
    }
  }

  const payload: IngestJson = {
    paper: {
      year: item.year,
      month: item.month,
      setNo: item.set,
      title: buildTitle(item),
      level: LEVEL_CODE,
      durationMs: null
    },
    audio: pickAudio(item),
    questions: questions.map((question) => {
      const pieceTimes = getQuestionPieceTimes(question.qNo, pieces)
      return {
        qNo: question.qNo,
        section: question.section,
        type: question.type,
        stem: question.stem,
        stemSource: question.stemSource,
        audioStartMs: pieceTimes.audioStartMs,
        audioEndMs: pieceTimes.audioEndMs,
        answerLabel: answers.get(question.qNo) ?? 'A',
        options: question.options.map((option) => ({
          label: option.label,
          content: option.content
        }))
      }
    }),
    transcripts
  }

  const { errors, warnings } = validateSet(payload.questions, answers, transcripts.length)
  const base: SetResult = {
    key,
    qCount: payload.questions.length,
    optionCount: payload.questions.reduce((sum, q) => sum + q.options.length, 0),
    answerCount: answers.size,
    transcriptCount: transcripts.length,
    dedupeRemoved,
    status: errors.length > 0 ? 'FAIL' : 'OK',
    detail: [...errors, ...warnings, ...notes].filter((part) => part !== '').join('；')
  }

  if (errors.length > 0) return base

  mkdirSync(OUT_DIR, { recursive: true })
  writeFileSync(join(OUT_DIR, `${key}.json`), `${JSON.stringify(payload, null, 2)}\n`, 'utf8')
  return base
}

function main(): void {
  if (!existsSync(MANIFEST_PATH)) {
    console.error(`找不到清单：${MANIFEST_PATH}`)
    process.exitCode = 1
    return
  }

  const manifest = JSON.parse(readFileSync(MANIFEST_PATH, 'utf8')) as Manifest
  const results: SetResult[] = []
  let crashCount = 0

  for (const item of manifest.items) {
    try {
      results.push(processItem(item))
    } catch (error) {
      const key = `${item.year}-${String(item.month).padStart(2, '0')}-set${item.set}`
      results.push({
        key,
        qCount: 0,
        optionCount: 0,
        answerCount: 0,
        transcriptCount: 0,
        dedupeRemoved: 0,
        status: 'FAIL',
        detail: error instanceof Error ? error.message : String(error)
      })
      crashCount += 1
    }
  }

  const columns = [15, 6, 8, 8, 10, 10, 6]
  const header = ['卷', '题数', '选项数', '答案数', '原文句数', '去重句数', '状态'].map(
    (title, index) => padDisplay(title, columns[index])
  )
  console.log(header.join(''))
  console.log('-'.repeat(68))
  for (const result of results) {
    const row = [
      padDisplay(result.key, columns[0]),
      padDisplay(String(result.qCount), columns[1]),
      padDisplay(String(result.optionCount), columns[2]),
      padDisplay(String(result.answerCount), columns[3]),
      padDisplay(String(result.transcriptCount), columns[4]),
      padDisplay(result.dedupeRemoved === 0 ? '-' : `-${result.dedupeRemoved}`, columns[5]),
      padDisplay(result.status, columns[6])
    ]
    console.log(row.join('') + (result.detail === '' ? '' : `  ${result.detail}`))
  }

  const ok = results.filter((result) => result.status === 'OK')
  const failed = results.filter((result) => result.status === 'FAIL')
  const skipped = results.filter((result) => result.status === 'SKIP')
  const sum = (pick: (result: SetResult) => number): number =>
    ok.reduce((total, result) => total + pick(result), 0)

  console.log('-'.repeat(56))
  console.log(
    `合计：成功 ${ok.length} 套 / 失败 ${failed.length} 套 / 跳过 ${skipped.length} 套；` +
      `题目 ${sum((r) => r.qCount)}、选项 ${sum((r) => r.optionCount)}、答案 ${sum((r) => r.answerCount)}、` +
      `原文 ${sum((r) => r.transcriptCount)} 句（已去掉重复块 ${sum((r) => r.dedupeRemoved)} 句）`
  )
  console.log(`输出目录：${OUT_DIR}`)
  if (crashCount > 0) console.log(`其中抛异常的套数：${crashCount}`)
  process.exitCode = failed.length > 0 ? 1 : 0
}

main()
