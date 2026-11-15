import { describe, expect, it } from 'vitest'
import {
  DICTATION_PASS_THRESHOLD,
  diffDictation,
  normalizeSentence,
  shouldHandleDictationKey
} from '../src/renderer/src/lib/dictation'

describe('normalizeSentence — 规范化处理', () => {
  it('转为小写并去除首尾标点', () => {
    expect(normalizeSentence('Hello, World!')).toEqual(['hello', 'world'])
  })

  it('合并连续空格', () => {
    expect(normalizeSentence('  this   is    a   test  ')).toEqual(['this', 'is', 'a', 'test'])
  })

  it("统一各种单引号/撇号（’‘ → '）并保留词内缩写", () => {
    expect(normalizeSentence('It’s don‘t won’t')).toEqual(["it's", "don't", "won't"])
  })

  it('数字与复合词不展开', () => {
    expect(normalizeSentence('In 1998, CET-6 had 25 questions.')).toEqual([
      'in',
      '1998',
      'cet-6',
      'had',
      '25',
      'questions'
    ])
  })

  it('空字符串或纯标点返回空数组', () => {
    expect(normalizeSentence('')).toEqual([])
    expect(normalizeSentence('   ')).toEqual([])
    expect(normalizeSentence('... --- ,,, !?')).toEqual([])
  })
})

describe('diffDictation — 逐句判分与 diff', () => {
  it('全对：score=1，passed=true，无 missing/extra/wrong', () => {
    const expected = 'College English Test is important.'
    const actual = 'college english test is important'
    const result = diffDictation(expected, actual)

    expect(result.score).toBe(1)
    expect(result.passed).toBe(true)
    expect(result.diff.missing).toEqual([])
    expect(result.diff.extra).toEqual([])
    expect(result.diff.wrong).toEqual([])
    expect(result.tokens.every((t) => t.type === 'correct')).toBe(true)
  })

  it('漏词：包含 missing 词，score 降低', () => {
    const expected = 'The quick brown fox jumps'
    const actual = 'The quick fox'
    const result = diffDictation(expected, actual)

    expect(result.score).toBe(0.6) // 3 / 5
    expect(result.passed).toBe(false)
    expect(result.diff.missing).toEqual(['brown', 'jumps'])
    expect(result.diff.extra).toEqual([])
  })

  it('多词：包含 extra 词，渲染带删除线', () => {
    const expected = 'Listen carefully'
    const actual = 'Listen very carefully please'
    const result = diffDictation(expected, actual)

    expect(result.score).toBe(0.5) // 2 / 4
    expect(result.passed).toBe(false)
    expect(result.diff.extra).toEqual(['very', 'please'])
    expect(result.diff.missing).toEqual([])
  })

  it('标点差异与大小写差异不影响全对', () => {
    const expected = '“Wait!” he said, “don’t go.”'
    const actual = "wait he said don't go"
    const result = diffDictation(expected, actual)

    expect(result.score).toBe(1)
    expect(result.passed).toBe(true)
    expect(result.diff.missing).toEqual([])
    expect(result.diff.extra).toEqual([])
    expect(result.diff.wrong).toEqual([])
  })

  it('错词：双色对照 wrong 记录 { expected, actual }', () => {
    const expected = 'I like green apples'
    const actual = 'I like red apples'
    const result = diffDictation(expected, actual)

    expect(result.score).toBe(0.75) // 3 / 4
    expect(result.passed).toBe(false)
    expect(result.diff.wrong).toEqual([{ expected: 'green', actual: 'red' }])
  })

  it('阈值校验：相似度 >= 0.8 判定为通过', () => {
    expect(DICTATION_PASS_THRESHOLD).toBe(0.8)
    // 5 词对 4 词：4 / 5 = 0.8
    const expected = 'one two three four five'
    const actual = 'one two three four'
    const result = diffDictation(expected, actual)
    expect(result.score).toBe(0.8)
    expect(result.passed).toBe(true)
  })
})

describe('shouldHandleDictationKey — 按键行为与 IME 防护', () => {
  it('中文输入法 composition 状态下回车不判分', () => {
    const action = shouldHandleDictationKey({
      key: 'Enter',
      shiftKey: false,
      isComposing: true
    })
    expect(action).toBe('none')
  })

  it('中文输入法 composition 状态下 Shift+Enter 不重听', () => {
    const action = shouldHandleDictationKey({
      key: 'Enter',
      shiftKey: true,
      isComposing: true
    })
    expect(action).toBe('none')
  })

  it('非 IME 状态下 Enter 触发判分/进入下一句', () => {
    const action = shouldHandleDictationKey({
      key: 'Enter',
      shiftKey: false,
      isComposing: false
    })
    expect(action).toBe('submit')
  })

  it('非 IME 状态下 Shift+Enter 触发重听', () => {
    const action = shouldHandleDictationKey({
      key: 'Enter',
      shiftKey: true,
      isComposing: false
    })
    expect(action).toBe('replay')
  })

  it('其他按键返回 none', () => {
    expect(shouldHandleDictationKey({ key: 'a', shiftKey: false, isComposing: false })).toBe('none')
    expect(shouldHandleDictationKey({ key: ' ', shiftKey: false, isComposing: false })).toBe('none')
  })
})
