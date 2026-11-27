import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import type Database from 'better-sqlite3'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { openDatabase } from '../src/main/db/client'
import { runMigrations } from '../src/main/db/migrator'
import { createWordbookRepository } from '../src/main/db/repositories/wordbook.repository'
import type { WordbooksDataset } from '../src/main/services/vocab/wordbook.service'

const MOCK_DATASET: WordbooksDataset = {
  version: 1,
  generatedAt: '2026-06-01T00:00:00.000Z',
  books: [
    {
      id: 'cet4_core',
      title: 'CET-4 核心词书',
      subtitle: 'test',
      level: 'CET4',
      totalWords: 6
    },
    {
      id: 'cet6_core',
      title: 'CET-6 核心词书',
      subtitle: 'test',
      level: 'CET6',
      totalWords: 4
    },
    {
      id: 'cet_phrases',
      title: '高频短语',
      subtitle: 'test',
      level: 'ALL',
      totalWords: 2
    }
  ],
  entries: {
    cet4_core: [
      {
        word: 'enhance',
        phonetic: '/ɪnˈhɑːns/',
        pos: 'v.',
        definition: 'vt. 提高，增强',
        examFreq: 12,
        isHighFreq: true,
        exampleEn: 'This program helps enhance learning efficiency.',
        exampleZh: '该项目有助于提高学习效率。',
        sourcePaper: '2024年06月 CET4 第1套'
      },
      { word: 'promote', phonetic: '', pos: 'v.', definition: 'vt. 促进，推广', examFreq: 9, isHighFreq: true },
      { word: 'tackle', phonetic: '', pos: 'v.', definition: 'vt. 处理，解决', examFreq: 7, isHighFreq: true },
      { word: 'absorb', phonetic: '', pos: 'v.', definition: 'vt. 吸收，理解', examFreq: 5, isHighFreq: true },
      { word: 'benefit', phonetic: '', pos: 'n.', definition: 'n. 益处，好处', examFreq: 4, isHighFreq: true },
      { word: 'access', phonetic: '', pos: 'n.', definition: 'n. 通道，机会', examFreq: 2, isHighFreq: false }
    ],
    cet6_core: [
      { word: 'alleviate', phonetic: '', pos: 'v.', definition: 'vt. 减轻，缓和', examFreq: 8, isHighFreq: true },
      { word: 'mitigate', phonetic: '', pos: 'v.', definition: 'vt. 缓和，减轻', examFreq: 6, isHighFreq: true },
      { word: 'deteriorate', phonetic: '', pos: 'v.', definition: 'vi. 恶化', examFreq: 5, isHighFreq: true },
      { word: 'flourish', phonetic: '', pos: 'v.', definition: 'vi. 繁荣', examFreq: 3, isHighFreq: true }
    ],
    cet_phrases: [
      { word: 'carry out', phonetic: '', pos: 'phr.', definition: '执行，实施', examFreq: 10, isHighFreq: true },
      { word: 'result in', phonetic: '', pos: 'phr.', definition: '导致', examFreq: 8, isHighFreq: true }
    ]
  }
}

describe('Phase 2 词书背诵仓储测试', () => {
  let tmpDir: string
  let db: Database.Database
  const now = new Date('2026-06-15T10:00:00.000Z')

  beforeAll(() => {
    tmpDir = mkdtempSync(join(tmpdir(), 'cet6-wb-test-'))
    db = openDatabase(join(tmpDir, 'wb.db'))
    runMigrations(db, resolve('src/main/db/migrations'))
  })

  afterAll(() => {
    try {
      db.close()
    } finally {
      rmSync(tmpDir, { recursive: true, force: true })
    }
  })

  it('listBooks 返回三本词书与每日限额，startSession 生成 choice 干扰项并更新 SM-2 与 activity_log', () => {
    const repo = createWordbookRepository(db, () => MOCK_DATASET, () => now)
    const books = repo.listBooks()
    expect(books).toHaveLength(3)
    expect(books[0]!.id).toBe('cet4_core')
    expect(books[0]!.remainingNewToday).toBe(6)

    const session = repo.startSession({ bookId: 'cet4_core', mode: 'choice', limit: 4 })
    expect(session.queue).toHaveLength(4)
    expect(session.queue[0]!.word).toBe('enhance')
    expect(session.queue[0]!.choices).toHaveLength(4)
    expect(session.queue[0]!.choices!.some((c) => c.word === 'enhance')).toBe(true)

    const res1 = repo.submitBookReview({
      bookId: 'cet4_core',
      word: 'enhance',
      rating: 5,
      durationMs: 4200
    })
    expect(res1.status).toBe('learning')
    expect(res1.srsReps).toBe(1)
    expect(res1.srsIntervalDays).toBe(1)

    const actCount = (db.prepare(`SELECT COUNT(*) AS n FROM activity_log WHERE kind = 'vocab'`).get() as { n: number }).n
    expect(actCount).toBe(1)

    const fam = repo.markFamiliar('cet4_core', 'promote')
    expect(fam.status).toBe('familiar')

    const afterBooks = repo.listBooks()
    expect(afterBooks[0]!.learnedCount).toBe(2)
    expect(afterBooks[0]!.familiarCount).toBe(1)
    expect(afterBooks[0]!.remainingNewToday).toBe(4)
  })
})
