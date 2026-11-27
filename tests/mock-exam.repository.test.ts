import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import type Database from 'better-sqlite3'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { openDatabase } from '../src/main/db/client'
import { runMigrations } from '../src/main/db/migrator'
import { syncReadingFromBank } from '../src/main/db/seed-sync'
import { createMockExamRepository } from '../src/main/db/repositories/mock-exam.repository'
import { createStatsRepository } from '../src/main/db/repositories/stats.repository'
import type { WtSetDetail, WtSetSummary } from '../src/shared/types/domain'

describe('Phase 4 710 分全真整卷模考测试', () => {
  let tmpDir: string
  let db: Database.Database

  beforeAll(() => {
    tmpDir = mkdtempSync(join(tmpdir(), 'cet6-mock-exam-'))
    db = openDatabase(join(tmpDir, 'mock.db'))
    runMigrations(db, resolve('src/main/db/migrations'))
  })

  afterAll(() => {
    try {
      db.close()
    } finally {
      rmSync(tmpDir, { recursive: true, force: true })
    }
  })

  it('配卷服务支持第3套共用听力、断点保存恢复、单事务四科联动交卷与710总分合分', () => {
    const now = new Date().toISOString()

    // 1. 插入一套 2024-06 CET4 第1套听力（25题）与真实阅读库
    db.prepare(
      `INSERT INTO papers (id, year, month, set_no, title, level, total_questions, imported_at)
       VALUES (1, 2024, 6, 1, '2024年6月 CET-4 听力第1套', 'CET4', 25, ?)`
    ).run(now)
    db.prepare(
      `INSERT INTO audio_assets (paper_id, file_path, format, duration_ms, created_at)
       VALUES (1, '2024-06/set1.m4a', 'm4a', 1500000, ?)`
    ).run(now)

    const insQ = db.prepare(
      `INSERT INTO questions (paper_id, section, q_no, type, answer_label) VALUES (1, ?, ?, ?, 'A')`
    )
    const insOpt = db.prepare(`INSERT INTO options (question_id, label, content) VALUES (?, ?, ?)`)
    const lQIds: number[] = []
    for (let qNo = 1; qNo <= 25; qNo++) {
      const sec = qNo <= 7 ? 'A' : qNo <= 15 ? 'B' : 'C'
      const tp = qNo <= 7 ? 'news' : qNo <= 15 ? 'long_conversation' : 'passage'
      const info = insQ.run(sec, qNo, tp)
      const qId = Number(info.lastInsertRowid)
      lQIds.push(qId)
      for (const lbl of ['A', 'B', 'C', 'D']) insOpt.run(qId, lbl, `Opt ${lbl}`)
    }
    db.prepare(
      `INSERT INTO transcripts (paper_id, section, seq, text_en, start_ms, end_ms, aligned)
       VALUES (1, 'A', 1, 'Secret transcript line', 1000, 3000, 1)`
    ).run()

    syncReadingFromBank(db, resolve('resources/reading-bank.json'))

    // 读真实写译数据集
    const wtJson = JSON.parse(
      readFileSync(resolve('resources/cet6-writing-translation.json'), 'utf8')
    ) as { sets: WtSetDetail[] }
    const wtSummaries: WtSetSummary[] = wtJson.sets.map((s) => ({
      id: s.id,
      level: s.level ?? (s.id.startsWith('cet4-') ? 'CET4' : 'CET6'),
      year: s.year,
      month: s.month,
      setNo: s.setNo,
      sessionLabel: s.sessionLabel,
      title: s.title,
      writingTopicSummary: s.writing.topicSummary,
      openingSentence: s.writing.openingSentence,
      translationCategory: s.translation.category,
      translationTopicSummary: s.translation.topicSummary,
      writingCount: 0,
      writingLastScore: null,
      translationCount: 0,
      translationLastScore: null
    }))

    const mockRepo = createMockExamRepository(db, {
      listSets: () => wtSummaries,
      getSet: (k) => wtJson.sets.find((s) => s.id === k) ?? null
    })

    const lobby = mockRepo.getLobbyOverview()
    const set1Card = lobby.papers.find(
      (p) => p.level === 'CET4' && p.year === 2024 && p.month === 6 && p.setNo === 1
    )
    const set3Card = lobby.papers.find(
      (p) => p.level === 'CET4' && p.year === 2024 && p.month === 6 && p.setNo === 3
    )
    expect(set1Card?.sharedListeningAudio).toBe(false)
    expect(set3Card?.sharedListeningAudio).toBe(true)

    // 2. 开考第3套，验证防剧透与断点续考
    const started = mockRepo.startSession({
      level: 'CET4',
      sourceType: 'official',
      year: 2024,
      month: 6,
      setNo: 3,
      mode: 'strict'
    })
    expect(started.sharedListeningAudio).toBe(true)
    expect(started.listening.sections.every((s) => s.transcripts.length === 0)).toBe(true)

    const draft = {
      ...started.draft,
      currentStage: 'listening' as const,
      writingText: 'This is my mock essay with enough words for testing.',
      listeningAnswers: Object.fromEntries(
        lQIds.map((id, idx) => [id, idx === 0 ? 'B' : 'A']) // 第1题故意选错 B，其余全对 A
      ),
      readingAnswers: Object.fromEntries(
        started.reading.passages.flatMap((p) => p.questions.map((q) => [q.id, 'A']))
      ),
      translationText: 'China has made remarkable achievements in modern science.'
    }
    mockRepo.saveCheckpoint(started.sessionId, draft)

    const resumed = mockRepo.startSession({
      level: 'CET4',
      sourceType: 'official',
      mode: 'strict',
      resumeSessionId: started.sessionId
    })
    expect(resumed.draft.currentStage).toBe('listening')
    expect(resumed.draft.writingText).toContain('mock essay')

    // 3. 交卷并验证四科表、错题本与 710 离线自评合成
    const report = mockRepo.submitSession({
      sessionId: started.sessionId,
      draft: {
        ...draft,
        stageElapsedMs: { writing: 1200000, listening: 1500000, reading_translation: 3600000 }
      }
    })
    expect(report.listeningCorrect).toBe(24)
    expect(report.listeningScore).toBe(238.6)
    expect(report.listeningAttemptId).toBeGreaterThan(0)
    expect(report.readingAttemptId).toBeGreaterThan(0)
    expect(report.writingSubmissionId).toBeGreaterThan(0)
    expect(report.translationSubmissionId).toBeGreaterThan(0)
    expect(report.totalScore).toBeNull()

    // 第1题答错应已自动写入错题本
    const wrongCount = (db.prepare(`SELECT COUNT(*) AS n FROM wrong_book`).get() as { n: number }).n
    expect(wrongCount).toBe(1)

    // 离线五档自评合分
    const scoredReport = mockRepo.setSelfScore({
      sessionId: started.sessionId,
      writingScore: 78.1,
      translationScore: 78.1
    })
    expect(scoredReport.totalScore).toBe(
      Math.round((scoredReport.listeningScore + scoredReport.readingScore + 78.1 + 78.1) * 10) / 10
    )

    // 统计仓储汇总校验
    const stats = createStatsRepository(db).overview('all')
    expect(stats.mockExam?.totalSessions).toBe(1)
    expect(stats.mockExam?.bestTotalScore).toBe(scoredReport.totalScore)
    expect(stats.reading?.totalAttempts).toBe(1)
    expect(stats.writingTranslation?.totalSubmissions).toBe(2)
  })
})
