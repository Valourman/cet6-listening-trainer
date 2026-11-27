import { describe, expect, it } from 'vitest'
import { parseTranscript, splitSentences } from '../scripts/ingest/parse-transcript'
import {
  inferSectionMonotonic,
  resegmentTranscript,
  type SentenceSeed
} from '../scripts/ingest/resegment-transcript'

describe('听力原文断句与重组逻辑', () => {
  it('parseTranscript 合并 PDF 硬折行与行尾复合词连字符，并保留 A 9-year-old 与 word: 正文', () => {
    const raw = [
      'Source: test',
      '## Section A',
      'A 9-year-old girl in New Mexico has raised more than $500 for her little brother who needs heart',
      'surgery in Houston, Texas this July. "She decided to go outside',
      'and have a lemonade stand and make some drawings and pictures and sell them." That\'s when Addison',
      'worked part-',
      'time on the weekend.',
      '',
      '## Section B',
      'M: Well, you can teach someone how to prepare for negotiation. There are perhaps six stages in every',
      'negotiation: get to know the other side, state your goals, start the process, and clarify areas of disagreement',
      'or conflict. Reassess your position, making acceptable compromises.'
    ].join('\n')

    const { lines } = parseTranscript(raw)
    expect(lines[0].textEn).toBe(
      'A 9-year-old girl in New Mexico has raised more than $500 for her little brother who needs heart surgery in Houston, Texas this July.'
    )
    expect(lines[1].textEn).toBe(
      '"She decided to go outside and have a lemonade stand and make some drawings and pictures and sell them."'
    )
    expect(lines[2].textEn).toBe("That's when Addison worked part-time on the weekend.")

    const secB = lines.filter((l) => l.section === 'B')
    expect(secB).toHaveLength(3)
    expect(secB.every((l) => l.speaker === 'M')).toBe(true)
    expect(secB[1].textEn).toContain('negotiation: get to know the other side')
    expect(secB[1].textEn).toContain('or conflict.')
  })

  it('splitSentences 支持引号与右括号后的句末切分，且保护缩写与长复合句', () => {
    const text =
      'He told Dr. Ancel Keys, "We stopped by!" Last week, France announced a plan. In the U.S. it is common.'
    const sents = splitSentences(text)
    expect(sents).toEqual([
      'He told Dr. Ancel Keys, "We stopped by!"',
      'Last week, France announced a plan.',
      'In the U.S. it is common.'
    ])
  })

  it('inferSectionMonotonic 区分四六级题型且不允许倒退', () => {
    expect(inferSectionMonotonic('News report 1.', 'A', 'CET4')).toBe('A')
    expect(inferSectionMonotonic('Conversation 1.', 'A', 'CET4')).toBe('B')
    expect(inferSectionMonotonic('Passage 1.', 'B', 'CET4')).toBe('C')
    // 正文里偶发 "conversation" 或 "Questions 1 to 4" 不允许把 Section C 拉回 A/B
    expect(inferSectionMonotonic('conversation to promote development', 'B', 'CET6')).toBe('B')
    expect(inferSectionMonotonic('Conversation 1.', 'C', 'CET6')).toBe('C')
  })

  it('resegmentTranscript 拆分粘连结构句、合并截断句、剔除滑窗尾部回声并清理非对话 speaker', () => {
    const seeds: SentenceSeed[] = [
      {
        section: 'A',
        speaker: 'W',
        textEn: 'Then mark the corresponding letter on Answer Sheet 1',
        textZh: '然后在答题卡1上做标记。',
        startMs: 20000,
        endMs: 25000
      },
      {
        section: 'A',
        speaker: 'W',
        textEn: 'with a single line through the center. Conversation 1. Hi David, I have not seen you for',
        textZh: '在中心划一条横线。对话一。嗨大卫，我一直没见到你',
        startMs: 25000,
        endMs: 32000
      },
      {
        section: 'A',
        speaker: 'W',
        textEn: 'almost two weeks.',
        textZh: '快两周了。',
        startMs: 32000,
        endMs: 34000
      },
      {
        section: 'A',
        speaker: 'M',
        textEn: 'What do you do with all the photos you take?',
        textZh: '你拍的那些照片怎么处理？',
        startMs: 35000,
        endMs: 38000
      },
      {
        section: 'A',
        speaker: 'M',
        textEn: 'take?',
        textZh: null,
        startMs: 38000,
        endMs: 38500
      },
      {
        section: 'B',
        speaker: 'M',
        textEn: 'Passage 1. Scientists found that sleep helps',
        textZh: null,
        startMs: 40000,
        endMs: 44000
      },
      {
        section: 'B',
        speaker: 'W',
        textEn: 'memory consolidation.',
        textZh: null,
        startMs: 44000,
        endMs: 47000
      }
    ]

    const { sentences } = resegmentTranscript(seeds, { level: 'CET6' })
    expect(sentences.map((s) => s.textEn)).toEqual([
      'Then mark the corresponding letter on Answer Sheet 1 with a single line through the center.',
      'Conversation 1.',
      'Hi David, I have not seen you for almost two weeks.',
      'What do you do with all the photos you take?',
      'Passage 1.',
      'Scientists found that sleep helps memory consolidation.'
    ])
    // Directions 正文与结构头不含 speaker，对话正文保留 W/M，Passage（Section B）清 null
    expect(sentences[0].speaker).toBeNull()
    expect(sentences[1].speaker).toBeNull()
    expect(sentences[2].speaker).toBe('W')
    expect(sentences[3].speaker).toBe('M')
    expect(sentences[4].speaker).toBeNull()
    expect(sentences[5].speaker).toBeNull()
  })
})
