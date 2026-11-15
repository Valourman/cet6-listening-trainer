/**
 * 听写判分与文本对齐（纯函数，运行在渲染进程）
 */

export const DICTATION_PASS_THRESHOLD = 0.8

export interface DictationDiff {
  missing: string[]
  extra: string[]
  wrong: { expected: string; actual: string }[]
}

export type DictationToken =
  | { type: 'correct'; text: string }
  | { type: 'missing'; text: string }
  | { type: 'extra'; text: string }
  | { type: 'wrong'; expected: string; actual: string }

export interface DictationResult {
  score: number
  passed: boolean
  diff: DictationDiff
  tokens: DictationToken[]
}

/** 规范化：小写、撇号统一、去首尾标点、合并连续空格，保留数字与内部缩写 */
export function normalizeSentence(text: string): string[] {
  return text
    .replace(/[‘’]/g, "'")
    .split(/\s+/)
    .map((w) =>
      w
        .trim()
        .replace(/^[^a-zA-Z0-9]+|[^a-zA-Z0-9]+$/g, '')
        .toLowerCase()
    )
    .filter((w) => w.length > 0)
}

/** 20 行内 LCS 动态规划 */
function lcs(a: string[], b: string[]): number[][] {
  const m = a.length,
    n = b.length
  const dp = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0))
  for (let i = 0; i < m; i++) {
    for (let j = 0; j < n; j++) {
      dp[i + 1][j + 1] = a[i] === b[j] ? dp[i][j] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1])
    }
  }
  return dp
}

type RawOp =
  | { type: 'equal'; word: string }
  | { type: 'delete'; word: string }
  | { type: 'insert'; word: string }

/** 回溯得到词级 diff 操作序列 */
function getDiffOps(a: string[], b: string[], dp: number[][]): RawOp[] {
  let i = a.length
  let j = b.length
  const ops: RawOp[] = []

  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && a[i - 1] === b[j - 1]) {
      ops.unshift({ type: 'equal', word: a[i - 1] })
      i--
      j--
    } else if (j > 0 && (i === 0 || dp[i][j - 1] >= dp[i - 1][j])) {
      ops.unshift({ type: 'insert', word: b[j - 1] })
      j--
    } else {
      ops.unshift({ type: 'delete', word: a[i - 1] })
      i--
    }
  }
  return ops
}

/** 比较 expected 与 actual 句子，计算得分并提取逐词 diff */
export function diffDictation(expected: string, actual: string): DictationResult {
  const expWords = normalizeSentence(expected)
  const actWords = normalizeSentence(actual)

  const dp = lcs(expWords, actWords)
  const rawOps = getDiffOps(expWords, actWords, dp)

  const missing: string[] = []
  const extra: string[] = []
  const wrong: { expected: string; actual: string }[] = []
  const tokens: DictationToken[] = []

  let idx = 0
  let correctCount = 0

  while (idx < rawOps.length) {
    const op = rawOps[idx]
    if (op.type === 'equal') {
      tokens.push({ type: 'correct', text: op.word })
      correctCount++
      idx++
      continue
    }

    const delBlock: string[] = []
    const insBlock: string[] = []

    while (idx < rawOps.length && rawOps[idx].type !== 'equal') {
      if (rawOps[idx].type === 'delete') {
        delBlock.push(rawOps[idx].word)
      } else {
        insBlock.push(rawOps[idx].word)
      }
      idx++
    }

    const pairCount = Math.min(delBlock.length, insBlock.length)
    for (let k = 0; k < pairCount; k++) {
      wrong.push({ expected: delBlock[k], actual: insBlock[k] })
      tokens.push({ type: 'wrong', expected: delBlock[k], actual: insBlock[k] })
    }

    for (let k = pairCount; k < delBlock.length; k++) {
      missing.push(delBlock[k])
      tokens.push({ type: 'missing', text: delBlock[k] })
    }

    for (let k = pairCount; k < insBlock.length; k++) {
      extra.push(insBlock[k])
      tokens.push({ type: 'extra', text: insBlock[k] })
    }
  }

  const totalWords = Math.max(expWords.length, actWords.length)
  const score = totalWords === 0 ? 1 : Math.round((correctCount / totalWords) * 100) / 100
  const passed = score >= DICTATION_PASS_THRESHOLD

  return {
    score,
    passed,
    diff: { missing, extra, wrong },
    tokens
  }
}

export type DictationKeyAction = 'submit' | 'replay' | 'none'

export function shouldHandleDictationKey(event: {
  key: string
  shiftKey: boolean
  isComposing: boolean
}): DictationKeyAction {
  if (event.isComposing) return 'none'
  if (event.key === 'Enter') {
    return event.shiftKey ? 'replay' : 'submit'
  }
  return 'none'
}
