import { createHash } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import Database from 'better-sqlite3'

export interface SeedSyncResult {
  addedPapers: number
  updatedQuestions: number
  filledTranscripts: number
  skippedBySignature: boolean
}

export interface ReadingSyncResult {
  addedPapers: number
  updatedQuestions: number
  skippedBySignature: boolean
}

const SYNC_SIG_KEY = 'seed.syncSignature'
const READING_SYNC_SIG_KEY = 'reading.syncSignature'

interface SeedPaperRow {
  id: number
  year: number
  month: number
  set_no: number
  title: string
  level: string
  total_questions: number
  duration_ms: number | null
  source_url: string | null
  imported_at: string
}

interface SeedAudioRow {
  file_path: string
  format: string
  duration_ms: number
  sample_rate: number | null
  channels: number | null
  byte_size: number | null
  checksum: string | null
  peaks: string | null
  created_at: string
}

interface SeedQuestionRow {
  id: number
  section: string
  q_no: number
  type: string
  stem: string | null
  stem_source: string | null
  audio_start_ms: number | null
  audio_end_ms: number | null
  answer_label: string
  explanation: string | null
  difficulty: number | null
  topic: string | null
  topic_source: string | null
}

interface SeedOptionRow {
  question_id: number
  label: string
  content: string
}

interface SeedTranscriptRow {
  section: string
  seq: number
  speaker: string | null
  text_en: string
  text_zh: string | null
  start_ms: number
  end_ms: number
  aligned: number
  question_id: number | null
}

/**
 * 将随包分发的 seed.db 中的新增试卷与补全字段非破坏性同步到用户库。
 * 绝不删除或覆盖用户已有的作答、错题本、生词本、听写与设置数据。
 */
export function syncFromSeedDatabase(
  targetDb: Database.Database,
  seedDbPath: string
): SeedSyncResult {
  if (!seedDbPath || !existsSync(seedDbPath)) {
    return { addedPapers: 0, updatedQuestions: 0, filledTranscripts: 0, skippedBySignature: false }
  }

  const st = statSync(seedDbPath)
  const signature = `${st.size}:${Math.trunc(st.mtimeMs)}`

  const prevRow = targetDb
    .prepare(`SELECT value FROM settings WHERE key = ?`)
    .get(SYNC_SIG_KEY) as { value: string } | undefined

  if (prevRow?.value === signature) {
    return { addedPapers: 0, updatedQuestions: 0, filledTranscripts: 0, skippedBySignature: true }
  }

  const seedDb = new Database(seedDbPath, { readonly: true })
  try {
    let addedPapers = 0
    let updatedQuestions = 0
    let filledTranscripts = 0

    const seedPapers = seedDb
      .prepare(`SELECT * FROM papers ORDER BY year, month, set_no, level`)
      .all() as SeedPaperRow[]

    const findTargetPaper = targetDb.prepare<
      [number, number, number, string],
      { id: number }
    >(`SELECT id FROM papers WHERE year = ? AND month = ? AND set_no = ? AND level = ?`)

    const insertPaper = targetDb.prepare(
      `INSERT INTO papers (year, month, set_no, title, level, total_questions, duration_ms, source_url, imported_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )

    const insertAudio = targetDb.prepare(
      `INSERT INTO audio_assets (paper_id, file_path, format, duration_ms, sample_rate, channels, byte_size, checksum, peaks, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )

    const insertQuestion = targetDb.prepare(
      `INSERT INTO questions (paper_id, section, q_no, type, stem, stem_source, audio_start_ms, audio_end_ms, answer_label, explanation, difficulty, topic, topic_source)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )

    const insertOption = targetDb.prepare(
      `INSERT INTO options (question_id, label, content) VALUES (?, ?, ?)`
    )

    const insertTranscript = targetDb.prepare(
      `INSERT INTO transcripts (paper_id, section, seq, speaker, text_en, text_zh, start_ms, end_ms, aligned, question_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )

    const updateExistingQuestion = targetDb.prepare(
      `UPDATE questions
          SET stem = COALESCE(NULLIF(stem, ''), ?),
              stem_source = COALESCE(stem_source, ?),
              explanation = COALESCE(NULLIF(explanation, ''), ?),
              audio_start_ms = COALESCE(audio_start_ms, ?),
              audio_end_ms = COALESCE(audio_end_ms, ?),
              topic = COALESCE(topic, ?),
              topic_source = COALESCE(topic_source, ?)
        WHERE paper_id = ? AND q_no = ?`
    )

    const updateExistingAudio = targetDb.prepare(
      `UPDATE audio_assets
          SET file_path = ?,
              format = ?,
              duration_ms = ?,
              peaks = COALESCE(peaks, ?)
        WHERE id = ?`
    )

    const syncTx = targetDb.transaction(() => {
      for (const sp of seedPapers) {
        const seedAudios = seedDb
          .prepare(`SELECT * FROM audio_assets WHERE paper_id = ? ORDER BY id`)
          .all(sp.id) as SeedAudioRow[]
        const seedQuestions = seedDb
          .prepare(`SELECT * FROM questions WHERE paper_id = ? ORDER BY q_no`)
          .all(sp.id) as SeedQuestionRow[]
        const seedOptions = seedDb
          .prepare(
            `SELECT o.question_id, o.label, o.content
               FROM options o
               JOIN questions q ON q.id = o.question_id
              WHERE q.paper_id = ?
              ORDER BY o.question_id, o.label`
          )
          .all(sp.id) as SeedOptionRow[]
        const seedTranscripts = seedDb
          .prepare(`SELECT * FROM transcripts WHERE paper_id = ? ORDER BY seq`)
          .all(sp.id) as SeedTranscriptRow[]

        const optionsBySeedQ = new Map<number, SeedOptionRow[]>()
        for (const opt of seedOptions) {
          const list = optionsBySeedQ.get(opt.question_id)
          if (list) list.push(opt)
          else optionsBySeedQ.set(opt.question_id, [opt])
        }

        const existing = findTargetPaper.get(sp.year, sp.month, sp.set_no, sp.level)

        if (!existing) {
          const info = insertPaper.run(
            sp.year,
            sp.month,
            sp.set_no,
            sp.title,
            sp.level,
            sp.total_questions,
            sp.duration_ms,
            sp.source_url,
            sp.imported_at
          )
          const newPaperId = Number(info.lastInsertRowid)
          addedPapers += 1

          for (const a of seedAudios) {
            insertAudio.run(
              newPaperId,
              a.file_path,
              a.format,
              a.duration_ms,
              a.sample_rate,
              a.channels,
              a.byte_size,
              a.checksum,
              a.peaks,
              a.created_at
            )
          }

          const qMap = new Map<number, number>()
          for (const q of seedQuestions) {
            const qInfo = insertQuestion.run(
              newPaperId,
              q.section,
              q.q_no,
              q.type,
              q.stem,
              q.stem_source,
              q.audio_start_ms,
              q.audio_end_ms,
              q.answer_label,
              q.explanation,
              q.difficulty,
              q.topic,
              q.topic_source
            )
            const newQId = Number(qInfo.lastInsertRowid)
            qMap.set(q.id, newQId)
            for (const opt of optionsBySeedQ.get(q.id) ?? []) {
              insertOption.run(newQId, opt.label, opt.content)
            }
          }

          for (const t of seedTranscripts) {
            const mappedQId = t.question_id !== null ? (qMap.get(t.question_id) ?? null) : null
            insertTranscript.run(
              newPaperId,
              t.section,
              t.seq,
              t.speaker,
              t.text_en,
              t.text_zh,
              t.start_ms,
              t.end_ms,
              t.aligned,
              mappedQId
            )
            filledTranscripts += 1
          }
          continue
        }

        // 已存在的试卷：无损补齐缺失字段
        const targetPaperId = existing.id

        // 1. 音频同步（如缺失或需要补 peaks）
        const existingAudio = targetDb
          .prepare(`SELECT id, file_path, peaks FROM audio_assets WHERE paper_id = ? ORDER BY id LIMIT 1`)
          .get(targetPaperId) as { id: number; file_path: string; peaks: string | null } | undefined
        if (!existingAudio && seedAudios[0]) {
          const a = seedAudios[0]
          insertAudio.run(
            targetPaperId,
            a.file_path,
            a.format,
            a.duration_ms,
            a.sample_rate,
            a.channels,
            a.byte_size,
            a.checksum,
            a.peaks,
            a.created_at
          )
        } else if (existingAudio && seedAudios[0]) {
          const sa = seedAudios[0]
          if (existingAudio.file_path !== sa.file_path || (!existingAudio.peaks && sa.peaks)) {
            updateExistingAudio.run(sa.file_path, sa.format, sa.duration_ms, sa.peaks, existingAudio.id)
          }
        }

        // 2. 题目空字段补齐（stem / explanation / audioStartMs / audioEndMs / topic）
        for (const q of seedQuestions) {
          const res = updateExistingQuestion.run(
            q.stem,
            q.stem_source,
            q.explanation,
            q.audio_start_ms,
            q.audio_end_ms,
            q.topic,
            q.topic_source,
            targetPaperId,
            q.q_no
          )
          if (res.changes > 0) updatedQuestions += res.changes
        }

        // 3. 原文补齐与断句同步：当目标库无原文，或 seed 原文结构/断句/时间轴与目标库不一致时无损同步
        if (seedTranscripts.length > 0) {
          const targetTranscripts = targetDb
            .prepare(
              `SELECT id, section, seq, speaker, text_en, text_zh, start_ms, end_ms, aligned
                 FROM transcripts
                WHERE paper_id = ?
                ORDER BY seq`
            )
            .all(targetPaperId) as Array<SeedTranscriptRow & { id: number }>

          const needsRebuild =
            targetTranscripts.length !== seedTranscripts.length ||
            targetTranscripts.some((row, idx) => {
              const s = seedTranscripts[idx]
              return (
                row.seq !== s.seq ||
                row.section !== s.section ||
                row.text_en !== s.text_en ||
                row.start_ms !== s.start_ms ||
                row.end_ms !== s.end_ms ||
                row.aligned !== s.aligned
              )
            })

          const targetQMap = new Map<number, number>()
          for (const row of targetDb
            .prepare(`SELECT id, q_no FROM questions WHERE paper_id = ?`)
            .all(targetPaperId) as { id: number; q_no: number }[]) {
            targetQMap.set(row.q_no, row.id)
          }
          const seedQNoById = new Map<number, number>()
          for (const sq of seedQuestions) seedQNoById.set(sq.id, sq.q_no)

          if (needsRebuild) {
            // 若该卷已有用户听写记录，先备份到内存并在插入新断句后按文本/时间区间重映射回新 transcript_id
            const savedDictations = targetDb
              .prepare(
                `SELECT d.transcript_id, d.section, d.input_text, d.score, d.passed, d.created_at,
                        t.text_en AS old_text_en, t.start_ms AS old_start_ms, t.end_ms AS old_end_ms
                   FROM dictation_results d
                   JOIN transcripts t ON t.id = d.transcript_id
                  WHERE d.paper_id = ?
                  ORDER BY d.id`
              )
              .all(targetPaperId) as Array<{
              transcript_id: number
              section: string
              input_text: string
              score: number
              passed: number
              created_at: string
              old_text_en: string
              old_start_ms: number
              old_end_ms: number
            }>

            if (targetTranscripts.length > 0) {
              targetDb.prepare(`DELETE FROM transcripts WHERE paper_id = ?`).run(targetPaperId)
            }

            const insertedRows: Array<{
              id: number
              section: string
              text_en: string
              start_ms: number
              end_ms: number
            }> = []

            for (const t of seedTranscripts) {
              const qNo = t.question_id !== null ? seedQNoById.get(t.question_id) : undefined
              const mappedQId = qNo !== undefined ? (targetQMap.get(qNo) ?? null) : null
              const info = insertTranscript.run(
                targetPaperId,
                t.section,
                t.seq,
                t.speaker,
                t.text_en,
                t.text_zh,
                t.start_ms,
                t.end_ms,
                t.aligned,
                mappedQId
              )
              insertedRows.push({
                id: Number(info.lastInsertRowid),
                section: t.section,
                text_en: t.text_en,
                start_ms: t.start_ms,
                end_ms: t.end_ms
              })
              filledTranscripts += 1
            }

            if (savedDictations.length > 0 && insertedRows.length > 0) {
              const insertDictation = targetDb.prepare(
                `INSERT INTO dictation_results
                   (transcript_id, paper_id, section, input_text, score, passed, created_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?)`
              )
              const norm = (s: string): string => s.trim().toLowerCase().replace(/\s+/g, ' ')
              for (const d of savedDictations) {
                const targetNorm = norm(d.old_text_en)
                let match = insertedRows.find((r) => norm(r.text_en) === targetNorm)
                if (!match) {
                  let bestOverlap = -1
                  for (const r of insertedRows) {
                    const overlap =
                      Math.min(r.end_ms, d.old_end_ms) - Math.max(r.start_ms, d.old_start_ms)
                    if (overlap > bestOverlap) {
                      bestOverlap = overlap
                      match = r
                    }
                  }
                }
                if (!match) match = insertedRows[0]
                insertDictation.run(
                  match.id,
                  targetPaperId,
                  match.section,
                  d.input_text,
                  d.score,
                  d.passed,
                  d.created_at
                )
              }
            }
          } else {
            // 仅补全已有句子缺失的 text_zh / speaker
            const updateLine = targetDb.prepare(
              `UPDATE transcripts
                  SET text_zh = COALESCE(NULLIF(text_zh, ''), ?),
                      speaker = COALESCE(speaker, ?)
                WHERE paper_id = ? AND seq = ?`
            )
            for (const t of seedTranscripts) {
              if (t.text_zh || t.speaker) {
                updateLine.run(t.text_zh, t.speaker, targetPaperId, t.seq)
              }
            }
          }
        }
      }

      targetDb
        .prepare(
          `INSERT INTO settings (key, value, updated_at)
           VALUES (?, ?, ?)
           ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
        )
        .run(SYNC_SIG_KEY, signature, new Date().toISOString())
    })

    syncTx()
    return { addedPapers, updatedQuestions, filledTranscripts, skippedBySignature: false }
  } finally {
    seedDb.close()
  }
}

interface ReadingBankFile {
  papers?: Array<{
    level: 'CET4' | 'CET6'
    year: number
    month: number
    setNo: number
    title: string
    passages: Array<{
      sectionCode: string
      passageType: string
      title?: string
      paragraphs: unknown[]
      wordBank?: unknown[]
      questions: Array<{
        qNo: number
        stem: string
        stemZh?: string
        options?: unknown[]
        answerLabel: string
        locatePara?: string
        explanation?: string
      }>
    }>
  }>
}

const READING_SYNC_VERSION = 'v2'

/**
 * 从随包分发的 resources/reading-bank.json 幂等增量同步四六级阅读真题库。
 * 对已存在套卷按唯一键原位 UPDATE 篇章与题目内容（严禁 DELETE 重建，保持
 * paper_id / passage_id / question_id 稳定不变），绝不破坏用户已有的
 * reading_attempts / reading_attempt_answers / reading_wrong_book / mock_exam_sessions 数据。
 */
export function syncReadingFromBank(
  targetDb: Database.Database,
  readingBankPath: string
): ReadingSyncResult {
  if (!readingBankPath || !existsSync(readingBankPath)) {
    return { addedPapers: 0, updatedQuestions: 0, skippedBySignature: false }
  }

  const rawBuf = readFileSync(readingBankPath)
  const contentHash = createHash('sha256').update(rawBuf).digest('hex')
  const signature = `${READING_SYNC_VERSION}:${contentHash}`

  const prevRow = targetDb
    .prepare(`SELECT value FROM settings WHERE key = ?`)
    .get(READING_SYNC_SIG_KEY) as { value: string } | undefined

  if (prevRow?.value === signature) {
    return { addedPapers: 0, updatedQuestions: 0, skippedBySignature: true }
  }

  const parsed = JSON.parse(rawBuf.toString('utf8')) as ReadingBankFile
  const papers = parsed.papers ?? []
  if (papers.length === 0) {
    return { addedPapers: 0, updatedQuestions: 0, skippedBySignature: false }
  }

  const findPaper = targetDb.prepare<[number, number, number, string], { id: number }>(
    `SELECT id FROM reading_papers WHERE year = ? AND month = ? AND set_no = ? AND level = ?`
  )
  const insertPaper = targetDb.prepare(
    `INSERT INTO reading_papers (level, year, month, set_no, title, question_count, imported_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  )
  const updatePaper = targetDb.prepare(
    `UPDATE reading_papers
        SET title = ?,
            question_count = ?
      WHERE id = ?`
  )
  const findPassage = targetDb.prepare<[number, string], { id: number }>(
    `SELECT id FROM reading_passages WHERE paper_id = ? AND section_code = ?`
  )
  const insertPassage = targetDb.prepare(
    `INSERT INTO reading_passages (paper_id, section_code, passage_type, title, paragraphs_json, word_bank_json)
     VALUES (?, ?, ?, ?, ?, ?)`
  )
  const updatePassage = targetDb.prepare(
    `UPDATE reading_passages
        SET passage_type = ?,
            title = ?,
            paragraphs_json = ?,
            word_bank_json = ?
      WHERE id = ?`
  )
  const findQuestion = targetDb.prepare<[number, number], { id: number }>(
    `SELECT id FROM reading_questions WHERE paper_id = ? AND q_no = ?`
  )
  const insertQuestion = targetDb.prepare(
    `INSERT INTO reading_questions
       (paper_id, passage_id, q_no, stem, stem_zh, options_json, answer_label, locate_para, explanation)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
  const updateQuestionInPlace = targetDb.prepare(
    `UPDATE reading_questions
        SET passage_id = ?,
            stem = ?,
            stem_zh = ?,
            options_json = ?,
            answer_label = ?,
            locate_para = ?,
            explanation = ?
      WHERE id = ?`
  )

  let addedPapers = 0
  let updatedQuestions = 0
  const nowIso = new Date().toISOString()

  const tx = targetDb.transaction(() => {
    for (const p of papers) {
      const totalQs = p.passages.reduce((sum, sec) => sum + sec.questions.length, 0)
      const existing = findPaper.get(p.year, p.month, p.setNo, p.level)
      if (!existing) {
        const pInfo = insertPaper.run(
          p.level,
          p.year,
          p.month,
          p.setNo,
          p.title,
          totalQs,
          nowIso
        )
        const paperId = Number(pInfo.lastInsertRowid)
        addedPapers += 1

        for (const sec of p.passages) {
          const secInfo = insertPassage.run(
            paperId,
            sec.sectionCode,
            sec.passageType,
            sec.title ?? null,
            JSON.stringify(sec.paragraphs),
            sec.wordBank ? JSON.stringify(sec.wordBank) : null
          )
          const passageId = Number(secInfo.lastInsertRowid)

          for (const q of sec.questions) {
            insertQuestion.run(
              paperId,
              passageId,
              q.qNo,
              q.stem ?? '',
              q.stemZh ?? null,
              q.options ? JSON.stringify(q.options) : null,
              q.answerLabel,
              q.locatePara ?? null,
              q.explanation ?? null
            )
          }
        }
      } else {
        // 已存在套卷原位 UPDATE 篇章与题目，保持主键 ID 稳定不触发任何级联删除
        updatePaper.run(p.title, totalQs, existing.id)

        for (const sec of p.passages) {
          const paragraphsJson = JSON.stringify(sec.paragraphs)
          const wordBankJson = sec.wordBank ? JSON.stringify(sec.wordBank) : null
          const existingPassage = findPassage.get(existing.id, sec.sectionCode)
          let passageId: number
          if (existingPassage) {
            passageId = existingPassage.id
            updatePassage.run(
              sec.passageType,
              sec.title ?? null,
              paragraphsJson,
              wordBankJson,
              passageId
            )
          } else {
            const secInfo = insertPassage.run(
              existing.id,
              sec.sectionCode,
              sec.passageType,
              sec.title ?? null,
              paragraphsJson,
              wordBankJson
            )
            passageId = Number(secInfo.lastInsertRowid)
          }

          for (const q of sec.questions) {
            const optionsJson = q.options ? JSON.stringify(q.options) : null
            const existingQuestion = findQuestion.get(existing.id, q.qNo)
            if (existingQuestion) {
              const res = updateQuestionInPlace.run(
                passageId,
                q.stem ?? '',
                q.stemZh ?? null,
                optionsJson,
                q.answerLabel,
                q.locatePara ?? null,
                q.explanation ?? null,
                existingQuestion.id
              )
              if (res.changes > 0) updatedQuestions += res.changes
            } else {
              insertQuestion.run(
                existing.id,
                passageId,
                q.qNo,
                q.stem ?? '',
                q.stemZh ?? null,
                optionsJson,
                q.answerLabel,
                q.locatePara ?? null,
                q.explanation ?? null
              )
              updatedQuestions += 1
            }
          }
        }
      }
    }

    targetDb
      .prepare(
        `INSERT INTO settings (key, value, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
      )
      .run(READING_SYNC_SIG_KEY, signature, nowIso)
  })

  tx()
  return { addedPapers, updatedQuestions, skippedBySignature: false }
}
