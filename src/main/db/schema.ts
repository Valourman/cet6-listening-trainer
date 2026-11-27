import {
  index,
  integer,
  real,
  sqliteTable,
  text,
  unique,
  uniqueIndex
} from 'drizzle-orm/sqlite-core'

/**
 * Drizzle 表定义 —— 唯一 schema 源。
 *
 * 约定（见 docs/04-目录规范.md §4）：
 * - 数据库列名 snake_case，TS 属性名 camelCase，显式映射。
 * - 布尔用 integer 存 0/1；时间用 TEXT 存 ISO8601；音频时间戳一律 INTEGER 毫秒。
 *
 * 本文件禁止 import electron / node:*，drizzle-kit 与 scripts/ 下的导入脚本都要能直接加载。
 */

/** 2.1 papers — 试卷（聚合根，删除即级联） */
export const papers = sqliteTable(
  'papers',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    year: integer('year').notNull(),
    month: integer('month').notNull(),
    setNo: integer('set_no').notNull().default(1),
    title: text('title').notNull(),
    level: text('level').notNull().default('CET6'),
    totalQuestions: integer('total_questions').notNull().default(25),
    durationMs: integer('duration_ms'),
    sourceUrl: text('source_url'),
    importedAt: text('imported_at').notNull()
  },
  (t) => [unique('papers_year_month_set_no_level_unique').on(t.year, t.month, t.setNo, t.level)]
)

/** 2.2 audio_assets — 音频文件（file_path 存相对 assetsRoot 的路径） */
export const audioAssets = sqliteTable('audio_assets', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  paperId: integer('paper_id')
    .notNull()
    .references(() => papers.id, { onDelete: 'cascade' }),
  filePath: text('file_path').notNull(),
  format: text('format').notNull(),
  durationMs: integer('duration_ms').notNull(),
  sampleRate: integer('sample_rate'),
  channels: integer('channels'),
  byteSize: integer('byte_size'),
  checksum: text('checksum'),
  peaks: text('peaks'),
  createdAt: text('created_at').notNull()
})

/** 2.3 questions — 题目（stem 可空：CET6 听力题干只在音频中朗读） */
export const questions = sqliteTable(
  'questions',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    paperId: integer('paper_id')
      .notNull()
      .references(() => papers.id, { onDelete: 'cascade' }),
    section: text('section').notNull(),
    qNo: integer('q_no').notNull(),
    type: text('type').notNull(),
    stem: text('stem'),
    stemSource: text('stem_source'),
    audioStartMs: integer('audio_start_ms'),
    audioEndMs: integer('audio_end_ms'),
    answerLabel: text('answer_label').notNull(),
    explanation: text('explanation'),
    difficulty: integer('difficulty'),
    topic: text('topic'),
    topicSource: text('topic_source')
  },
  (t) => [
    unique('questions_paper_id_q_no_unique').on(t.paperId, t.qNo),
    index('idx_questions_paper').on(t.paperId, t.qNo),
    index('idx_questions_topic').on(t.topic)
  ]
)

/** 2.4 options — 选项 */
export const options = sqliteTable(
  'options',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    questionId: integer('question_id')
      .notNull()
      .references(() => questions.id, { onDelete: 'cascade' }),
    label: text('label').notNull(),
    content: text('content').notNull()
  },
  (t) => [
    unique('options_question_id_label_unique').on(t.questionId, t.label),
    index('idx_options_question').on(t.questionId)
  ]
)

/** 2.5 transcripts — 逐句听力原文（卡拉 OK 同步核心） */
export const transcripts = sqliteTable(
  'transcripts',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    paperId: integer('paper_id')
      .notNull()
      .references(() => papers.id, { onDelete: 'cascade' }),
    section: text('section').notNull(),
    seq: integer('seq').notNull(),
    speaker: text('speaker'),
    textEn: text('text_en').notNull(),
    textZh: text('text_zh'),
    startMs: integer('start_ms').notNull(),
    endMs: integer('end_ms').notNull(),
    // 时间戳可信度：1 = 来自词级强制对齐；0 = 纯插值（误差秒级），不得用于卡拉 OK 高亮
    aligned: integer('aligned').notNull().default(1),
    questionId: integer('question_id').references(() => questions.id, { onDelete: 'set null' })
  },
  (t) => [
    // UNIQUE(paper_id, seq) 以唯一索引形式落地，与 docs §3 的 idx_transcripts_seq 为同一个索引
    uniqueIndex('idx_transcripts_seq').on(t.paperId, t.seq),
    index('idx_transcripts_time').on(t.paperId, t.startMs)
  ]
)

/** 2.6 attempts — 作答会话 */
export const attempts = sqliteTable(
  'attempts',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    paperId: integer('paper_id')
      .notNull()
      .references(() => papers.id, { onDelete: 'cascade' }),
    mode: text('mode').notNull(),
    status: text('status').notNull().default('in_progress'),
    startedAt: text('started_at').notNull(),
    finishedAt: text('finished_at'),
    durationMs: integer('duration_ms'),
    totalCount: integer('total_count').notNull(),
    correctCount: integer('correct_count').notNull().default(0),
    scaledScore: real('scaled_score')
  },
  (t) => [index('idx_attempts_paper').on(t.paperId, t.startedAt)]
)

/** 2.7 attempt_answers — 逐题作答（attempts × questions） */
export const attemptAnswers = sqliteTable(
  'attempt_answers',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    attemptId: integer('attempt_id')
      .notNull()
      .references(() => attempts.id, { onDelete: 'cascade' }),
    questionId: integer('question_id')
      .notNull()
      .references(() => questions.id, { onDelete: 'cascade' }),
    selectedLabel: text('selected_label'),
    isCorrect: integer('is_correct'),
    timeSpentMs: integer('time_spent_ms'),
    flagged: integer('flagged').notNull().default(0)
  },
  (t) => [
    unique('attempt_answers_attempt_id_question_id_unique').on(t.attemptId, t.questionId),
    index('idx_answers_attempt').on(t.attemptId),
    index('idx_answers_question').on(t.questionId)
  ]
)

/** 2.8 wrong_book — 错题本（与 questions 1:1） */
export const wrongBook = sqliteTable(
  'wrong_book',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    questionId: integer('question_id')
      .notNull()
      .unique()
      .references(() => questions.id, { onDelete: 'cascade' }),
    wrongCount: integer('wrong_count').notNull().default(1),
    lastWrongAt: text('last_wrong_at').notNull(),
    mastered: integer('mastered').notNull().default(0),
    note: text('note'),
    tags: text('tags'),
    updatedAt: text('updated_at').notNull()
  },
  (t) => [index('idx_wrongbook_view').on(t.mastered, t.lastWrongAt)]
)

/** 2.9 vocab — 生词本（含 SM-2 SRS 字段） */
export const vocab = sqliteTable(
  'vocab',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    word: text('word').notNull().unique(),
    phonetic: text('phonetic'),
    definition: text('definition').notNull(),
    sourceQuestionId: integer('source_question_id').references(() => questions.id, {
      onDelete: 'set null'
    }),
    sourceContext: text('source_context'),
    srsEase: real('srs_ease').notNull().default(2.5),
    srsIntervalDays: integer('srs_interval_days').notNull().default(0),
    srsReps: integer('srs_reps').notNull().default(0),
    srsDueAt: text('srs_due_at'),
    createdAt: text('created_at').notNull()
  },
  (t) => [index('idx_vocab_due').on(t.srsDueAt)]
)

/** 2.10 ai_analyses — AI 解析缓存（多态外键，刻意不建 FK） */
export const aiAnalyses = sqliteTable(
  'ai_analyses',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    targetType: text('target_type').notNull(),
    targetId: integer('target_id').notNull(),
    promptVersion: text('prompt_version').notNull(),
    model: text('model').notNull(),
    content: text('content').notNull(),
    createdAt: text('created_at').notNull()
  },
  (t) => [
    unique('ai_analyses_target_prompt_model_unique').on(
      t.targetType,
      t.targetId,
      t.promptVersion,
      t.model
    )
  ]
)

/** 2.11 activity_log — 学习行为日志（只听不做题也计入时长） */
export const activityLog = sqliteTable(
  'activity_log',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    kind: text('kind').notNull(),
    paperId: integer('paper_id').references(() => papers.id, { onDelete: 'set null' }),
    startedAt: text('started_at').notNull(),
    durationMs: integer('duration_ms').notNull()
  },
  (t) => [index('idx_activity_time').on(t.startedAt)]
)

/** 2.12 settings — 键值配置（key 带命名空间，如 llm.model） */
export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: text('updated_at').notNull()
})

/** 2.13 dictation_results — 逐句听写结果记录 */
export const dictationResults = sqliteTable(
  'dictation_results',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    transcriptId: integer('transcript_id')
      .notNull()
      .references(() => transcripts.id, { onDelete: 'cascade' }),
    paperId: integer('paper_id')
      .notNull()
      .references(() => papers.id, { onDelete: 'cascade' }),
    section: text('section').notNull(),
    inputText: text('input_text').notNull(),
    score: real('score').notNull(),
    passed: integer('passed').notNull(),
    createdAt: text('created_at').notNull()
  },
  (t) => [
    index('idx_dictation_paper_section').on(t.paperId, t.section),
    index('idx_dictation_transcript').on(t.transcriptId)
  ]
)

/** 2.14 drill_sessions — 自适应组卷会话（跨卷抽题重练） */
export const drillSessions = sqliteTable(
  'drill_sessions',
  {
    id: text('id').primaryKey(),
    filterJson: text('filter_json').notNull(),
    totalCount: integer('total_count').notNull(),
    correctCount: integer('correct_count').notNull().default(0),
    startedAt: text('started_at').notNull(),
    finishedAt: text('finished_at')
  },
  (t) => [index('idx_drill_sessions_started').on(t.startedAt)]
)

/** 2.15 drill_answers — 组卷作答详情 */
export const drillAnswers = sqliteTable(
  'drill_answers',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    sessionId: text('session_id')
      .notNull()
      .references(() => drillSessions.id, { onDelete: 'cascade' }),
    questionId: integer('question_id')
      .notNull()
      .references(() => questions.id, { onDelete: 'cascade' }),
    selectedLabel: text('selected_label'),
    isCorrect: integer('is_correct'),
    answeredAt: text('answered_at').notNull()
  },
  (t) => [
    index('idx_drill_answers_session').on(t.sessionId),
    index('idx_drill_answers_question').on(t.questionId)
  ]
)

/** 2.16 writing_translation_submissions — 写作与翻译练习草稿/批改记录 */
export const writingTranslationSubmissions = sqliteTable(
  'writing_translation_submissions',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    setKey: text('set_key').notNull(),
    taskType: text('task_type').notNull(),
    content: text('content').notNull(),
    wordCount: integer('word_count').notNull().default(0),
    durationMs: integer('duration_ms').notNull().default(0),
    aiFeedback: text('ai_feedback'),
    aiScore: real('ai_score'),
    aiModel: text('ai_model'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull()
  },
  (t) => [
    index('idx_wt_submissions_set_task').on(t.setKey, t.taskType, t.updatedAt)
  ]
)

export type Paper = typeof papers.$inferSelect
export type NewPaper = typeof papers.$inferInsert
export type AudioAsset = typeof audioAssets.$inferSelect
export type NewAudioAsset = typeof audioAssets.$inferInsert
export type Question = typeof questions.$inferSelect
export type NewQuestion = typeof questions.$inferInsert
export type Option = typeof options.$inferSelect
export type NewOption = typeof options.$inferInsert
export type Transcript = typeof transcripts.$inferSelect
export type NewTranscript = typeof transcripts.$inferInsert
export type Attempt = typeof attempts.$inferSelect
export type NewAttempt = typeof attempts.$inferInsert
export type AttemptAnswer = typeof attemptAnswers.$inferSelect
export type NewAttemptAnswer = typeof attemptAnswers.$inferInsert
export type WrongBookEntry = typeof wrongBook.$inferSelect
export type NewWrongBookEntry = typeof wrongBook.$inferInsert
export type Vocab = typeof vocab.$inferSelect
export type NewVocab = typeof vocab.$inferInsert
export type AiAnalysis = typeof aiAnalyses.$inferSelect
export type NewAiAnalysis = typeof aiAnalyses.$inferInsert
export type ActivityLog = typeof activityLog.$inferSelect
export type NewActivityLog = typeof activityLog.$inferInsert
export type Setting = typeof settings.$inferSelect
export type NewSetting = typeof settings.$inferInsert
export type DictationResultRecord = typeof dictationResults.$inferSelect
export type NewDictationResultRecord = typeof dictationResults.$inferInsert
export type DrillSession = typeof drillSessions.$inferSelect
export type NewDrillSession = typeof drillSessions.$inferInsert
export type DrillAnswer = typeof drillAnswers.$inferSelect
export type NewDrillAnswer = typeof drillAnswers.$inferInsert
export type WritingTranslationSubmission = typeof writingTranslationSubmissions.$inferSelect
export type NewWritingTranslationSubmission = typeof writingTranslationSubmissions.$inferInsert
