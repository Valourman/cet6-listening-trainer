import type Database from 'better-sqlite3'
import { getDb } from '../index'
import { ipcFail } from '../../utils/errors'
import type {
  MasteredLevel,
  OptionItem,
  SectionCode,
  WrongBookItem,
  WrongBookQuery
} from '../../../shared/types/domain'

/**
 * 错题本仓储。与 questions 是 1:1，只记「错几次 / 最近何时错 / 掌握度」。
 *
 * `upsert` 由 AttemptRepository.submit 在交卷事务内调用（答错入本 / 再错累加）；
 * `list` / `update` 服务于作答后的复习场景，因此可以下发 answerLabel。
 */
export interface WrongBookRepository {
  upsert(questionId: number, at: string): void
  addBatch(questionIds: number[], defaultTag?: string): { added: number; total: number }
  list(q: WrongBookQuery): WrongBookItem[]
  update(
    questionId: number,
    patch: { mastered?: MasteredLevel; note?: string | null; tags?: string[] }
  ): void
}

interface WrongBookRow {
  question_id: number
  q_no: number
  paper_title: string
  section: string
  stem: string | null
  answer_label: string
  wrong_count: number
  last_wrong_at: string
  mastered: number
  note: string | null
  tags: string | null
}

interface OptionRow {
  question_id: number
  label: string
  content: string
}

function toSection(raw: string): SectionCode {
  if (raw === 'A' || raw === 'B' || raw === 'C') return raw
  throw new Error(`[DB] 非法 section 值：${raw}`)
}

function toMastered(raw: number): MasteredLevel {
  if (raw === 1 || raw === 2) return raw
  return 0
}

/** tags 列存 JSON 文本：NULL / 空串 / 坏 JSON / 非数组一律当空数组，绝不抛 */
function parseTags(raw: string | null): string[] {
  if (!raw) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter((t): t is string => typeof t === 'string' && t.length > 0)
  } catch {
    return []
  }
}

/** 写库前规范化标签：trim、去空、去重、单项 ≤ 20 字符、最多 10 个 */
function normalizeTags(input: string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of input) {
    if (typeof raw !== 'string') continue
    const tag = raw.trim().slice(0, 20)
    if (!tag || seen.has(tag)) continue
    seen.add(tag)
    out.push(tag)
    if (out.length >= 10) break
  }
  return out
}

function clampPaging(value: number | undefined, fallback: number): number {
  if (value === undefined || !Number.isFinite(value)) return fallback
  const n = Math.floor(value)
  // 非正数（尤其是负数 limit）一律视为「没给」，回退默认值；offset 的默认 0 不受影响
  return n > 0 ? n : fallback
}

export function createWrongBookRepository(db: Database.Database): WrongBookRepository {
  /**
   * 首次答错插入一行（wrong_count = 1），再次答错累加。
   *
   * 只更新「错次 / 最近错时 / updated_at」三列：mastered / note / tags 是用户资产，
   * 答错一次不能把它们冲掉。答对的题不会进这里（见 AttemptRepository.submit）。
   */
  const upsertStmt = db.prepare(
    `INSERT INTO wrong_book (question_id, wrong_count, last_wrong_at, mastered, note, tags, updated_at)
     VALUES (?, 1, ?, 0, NULL, NULL, ?)
     ON CONFLICT(question_id) DO UPDATE SET
       wrong_count = wrong_book.wrong_count + 1,
       last_wrong_at = excluded.last_wrong_at,
       updated_at = excluded.updated_at`
  )
  const existsStmt = db.prepare(`SELECT 1 AS ok FROM wrong_book WHERE question_id = ?`)

  return {
    upsert(questionId: number, at: string): void {
      upsertStmt.run(questionId, at, at)
    },

    addBatch(questionIds: number[], defaultTag?: string): { added: number; total: number } {
      const uniqueIds = Array.from(new Set(questionIds.filter((id) => Number.isInteger(id) && id > 0)))
      if (uniqueIds.length === 0) return { added: 0, total: 0 }

      const now = new Date().toISOString()
      const cleanTag = defaultTag?.trim().slice(0, 20)
      const tagsJson = cleanTag ? JSON.stringify([cleanTag]) : null
      const qExistsStmt = db.prepare(`SELECT 1 AS ok FROM questions WHERE id = ?`)
      const insertStmt = db.prepare(
        `INSERT INTO wrong_book (question_id, wrong_count, last_wrong_at, mastered, note, tags, updated_at)
         VALUES (?, 1, ?, 0, NULL, ?, ?)`
      )

      let added = 0
      const tx = db.transaction(() => {
        for (const qId of uniqueIds) {
          if (!qExistsStmt.get(qId)) continue
          if (existsStmt.get(qId)) continue
          insertStmt.run(qId, now, tagsJson, now)
          added += 1
        }
      })
      tx()

      return { added, total: uniqueIds.length }
    },

    list(q: WrongBookQuery): WrongBookItem[] {
      const where: string[] = []
      const params: unknown[] = []

      if (q.mastered !== undefined) {
        where.push('w.mastered = ?')
        params.push(q.mastered)
      }
      if (q.section !== undefined) {
        where.push('q.section = ?')
        params.push(q.section)
      }
      if (q.tag !== undefined) {
        // 用 json_each 精确匹配元素，避免 LIKE 子串误命中；
        // CASE + json_valid 让 NULL / 空串 / 坏 JSON 退化为 '[]'，子查询不会抛 malformed JSON。
        where.push(
          `EXISTS (SELECT 1 FROM json_each(CASE WHEN json_valid(w.tags) THEN w.tags ELSE '[]' END) je WHERE je.value = ?)`
        )
        params.push(q.tag)
      }

      const limit = clampPaging(q.limit, 50)
      const offset = clampPaging(q.offset, 0)
      params.push(limit, offset)

      const sql = `
        SELECT w.question_id, q.q_no, p.title AS paper_title, q.section, q.stem,
               q.answer_label, w.wrong_count, w.last_wrong_at, w.mastered, w.note, w.tags
          FROM wrong_book w
          JOIN questions q ON q.id = w.question_id
          JOIN papers p ON p.id = q.paper_id
         ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
         ORDER BY w.last_wrong_at DESC, w.id DESC
         LIMIT ? OFFSET ?`

      const rows = db.prepare(sql).all(...params) as WrongBookRow[]
      if (rows.length === 0) return []

      // 选项单独一次性取回再按题归组：JOIN options 会让分页行数 ×4，破坏 LIMIT 语义。
      const ids = rows.map((r) => r.question_id)
      const placeholders = ids.map(() => '?').join(',')
      const optionRows = db
        .prepare(
          `SELECT question_id, label, content FROM options
            WHERE question_id IN (${placeholders})
            ORDER BY question_id, label`
        )
        .all(...ids) as OptionRow[]

      const optionsByQuestion = new Map<number, OptionItem[]>()
      for (const o of optionRows) {
        const bucket = optionsByQuestion.get(o.question_id)
        if (bucket) bucket.push({ label: o.label, content: o.content })
        else optionsByQuestion.set(o.question_id, [{ label: o.label, content: o.content }])
      }

      return rows.map((r) => ({
        questionId: r.question_id,
        qNo: r.q_no,
        paperTitle: r.paper_title,
        section: toSection(r.section),
        stem: r.stem,
        options: optionsByQuestion.get(r.question_id) ?? [],
        answerLabel: r.answer_label,
        wrongCount: r.wrong_count,
        lastWrongAt: r.last_wrong_at,
        mastered: toMastered(r.mastered),
        note: r.note,
        tags: parseTags(r.tags)
      }))
    },

    update(
      questionId: number,
      patch: { mastered?: MasteredLevel; note?: string | null; tags?: string[] }
    ): void {
      if (!existsStmt.get(questionId)) {
        ipcFail('NOT_FOUND', `错题 ${questionId} 不在错题本中`)
      }

      const sets: string[] = ['updated_at = ?']
      const params: unknown[] = [new Date().toISOString()]

      if (patch.mastered !== undefined) {
        const m = patch.mastered
        if (m !== 0 && m !== 1 && m !== 2) ipcFail('VALIDATION', 'mastered 只能是 0/1/2')
        sets.push('mastered = ?')
        params.push(m)
      }
      if (patch.note !== undefined) {
        sets.push('note = ?')
        params.push(patch.note === null ? null : String(patch.note).slice(0, 2000))
      }
      if (patch.tags !== undefined) {
        sets.push('tags = ?')
        params.push(JSON.stringify(normalizeTags(Array.isArray(patch.tags) ? patch.tags : [])))
      }
      params.push(questionId)

      db.prepare(`UPDATE wrong_book SET ${sets.join(', ')} WHERE question_id = ?`).run(...params)
    }
  }
}

let singleton: WrongBookRepository | null = null

/** 主进程单例。首次调用时才打开连接，保证 getDb() 里的迁移已执行。 */
function repo(): WrongBookRepository {
  singleton ??= createWrongBookRepository(getDb())
  return singleton
}

export const wrongBookRepo: WrongBookRepository = {
  upsert: (questionId, at) => repo().upsert(questionId, at),
  addBatch: (questionIds, defaultTag) => repo().addBatch(questionIds, defaultTag),
  list: (q) => repo().list(q),
  update: (questionId, patch) => repo().update(questionId, patch)
}
