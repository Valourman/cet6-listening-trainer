import { existsSync, statSync } from 'node:fs'
import Database from 'better-sqlite3'

export interface SeedSyncResult {
  addedPapers: number
  updatedQuestions: number
  filledTranscripts: number
  skippedBySignature: boolean
}

const SYNC_SIG_KEY = 'seed.syncSignature'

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

        // 3. 原文补齐：目标库无原文，或目标库无听写记录且原文句数明显少于 seed（如修复 2021-12-set1）
        if (seedTranscripts.length > 0) {
          const tStat = targetDb
            .prepare(`SELECT COUNT(*) AS cnt FROM transcripts WHERE paper_id = ?`)
            .get(targetPaperId) as { cnt: number }
          const dictStat = targetDb
            .prepare(`SELECT COUNT(*) AS cnt FROM dictation_results WHERE paper_id = ?`)
            .get(targetPaperId) as { cnt: number }

          const targetQMap = new Map<number, number>()
          for (const row of targetDb
            .prepare(`SELECT id, q_no FROM questions WHERE paper_id = ?`)
            .all(targetPaperId) as { id: number; q_no: number }[]) {
            targetQMap.set(row.q_no, row.id)
          }
          const seedQNoById = new Map<number, number>()
          for (const sq of seedQuestions) seedQNoById.set(sq.id, sq.q_no)

          if (
            tStat.cnt === 0 ||
            (dictStat.cnt === 0 && seedTranscripts.length > tStat.cnt + 20)
          ) {
            if (tStat.cnt > 0) {
              targetDb.prepare(`DELETE FROM transcripts WHERE paper_id = ?`).run(targetPaperId)
            }
            for (const t of seedTranscripts) {
              const qNo = t.question_id !== null ? seedQNoById.get(t.question_id) : undefined
              const mappedQId = qNo !== undefined ? (targetQMap.get(qNo) ?? null) : null
              insertTranscript.run(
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
              filledTranscripts += 1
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
