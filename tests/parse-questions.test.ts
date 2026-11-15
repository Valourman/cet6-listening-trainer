import { describe, expect, it } from 'vitest'
import { cleanOptionContent } from '../scripts/ingest/parse-questions'

describe('cleanOptionContent', () => {
  it('应当剥离选项末尾粘连的分组题干导语 Questions X to Y are based on...', () => {
    const raw =
      'Her confidence. Questions 5 to 8 are based on the conversation you have just heard.'
    expect(cleanOptionContent(raw)).toBe('Her confidence.')
  })

  it('应当剥离带引号或拼写变体的前导题干导语', () => {
    const raw =
      'By utilizing more powerful computers. ‘Questions 5 to 8 are based on the conversAion you have just heard,'
    expect(cleanOptionContent(raw)).toBe('By utilizing more powerful computers.')
  })

  it('应当剥离带 Passage/Recording 前缀的题干导语', () => {
    const raw =
      'It provides us with more chances to learn. Passage Two Questions 12 to 15 are based on the passage you have just heard.'
    expect(cleanOptionContent(raw)).toBe('It provides us with more chances to learn.')
  })

  it('应当剥离选项末尾粘连的 Section Directions 考试说明', () => {
    const raw =
      'The ability to express themselves clearly and forcefully Section B Directions: In this section, you will hear two passages. At the end of each passage...'
    expect(cleanOptionContent(raw)).toBe('The ability to express themselves clearly and forcefully')
  })

  it('应当剥离第 25 题末尾粘连的 Part II Reading Comprehension 说明', () => {
    const raw =
      "View things from their children's perspective. Part II Reading Comprehension (40 minutes) Section A Directions: In this section, there is a passage..."
    expect(cleanOptionContent(raw)).toBe("View things from their children's perspective.")
  })

  it('应当保留包含 question/questions 单词的合法选项内容', () => {
    expect(cleanOptionContent('Raise some questions')).toBe('Raise some questions')
    expect(cleanOptionContent('By emailing questions to the man or the woman.')).toBe(
      'By emailing questions to the man or the woman.'
    )
    expect(
      cleanOptionContent(
        'It has something to do with the difficulty of the activities in question.'
      )
    ).toBe('It has something to do with the difficulty of the activities in question.')
  })
})
