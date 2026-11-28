import { contextBridge, ipcRenderer } from 'electron'
import { IPC, IPC_EVENTS } from '../shared/ipc-channels'
import type {
  AiAnalyzeTranscriptInput,
  AiConfigInput,
  AiExplainResult,
  AiPreviewOptionsInput,
  AiPublicConfig,
  AiStreamChunk,
  AiStreamDone,
  AppHealth,
  AttemptMode,
  AttemptResult,
  MasteredLevel,
  MockDraftPayload,
  MockExamPayload,
  MockLobbyOverview,
  MockScoreReportData,
  MockSetSelfScoreInput,
  MockStartInput,
  MockSubmitInput,
  PaperDetail,
  PaperOptionScanResult,
  PaperSummary,
  ReadingAiExplainInput,
  ReadingAiExplainResult,
  ReadingAttemptResult,
  ReadingPaperDetail,
  ReadingPaperFilter,
  ReadingPaperSummary,
  ReadingScope,
  ReadingSubmitInput,
  StatsOverview,
  StatsRange,
  SubmitAnswer,
  VocabAddInput,
  VocabBatchAddResult,
  VocabItem,
  VocabLookupResult,
  VocabQuery,
  VocabReviewInput,
  WordbookId,
  WordbookReviewInput,
  WordbookReviewResult,
  WordbookSessionResult,
  WordbookStartSessionInput,
  WordbookSummary,
  WrongBookQuery,
  DictationSubmitInput,
  DictationResultItem,
  DictationStats,
  DrillFilter,
  DrillComposeResult,
  DrillSubmitPayload,
  DrillSubmitResult,
  DrillHistoryItem,
  TopicStat,
  WtAiCoachInput,
  WtAiCoachResult,
  WtDatasetMeta,
  WtLanImagePayload,
  WtLanUploadSession,
  WtOcrImageInput,
  WtOcrImageResult,
  WtSaveSubmissionInput,
  WtSetDetail,
  WtSetSummary,
  WtSubmissionRecord,
  WtTaskType
} from '../shared/types/domain'
import type {
  ListeningWrongBookItem,
  ReadingWrongBookFilter,
  ReadingWrongBookItem,
  ReadingWrongBookUpdate,
  WrongBookSummary,
  WtReviewFilter,
  WtReviewItem,
  WtReviewUpdate
} from '../shared/types/wrongbook'

/**
 * 渲染进程可见的唯一外部能力面。
 */
const api = {
  app: {
    health: (): Promise<AppHealth> => ipcRenderer.invoke(IPC.APP_HEALTH),
    openAssetsFolder: (): Promise<{ path: string }> =>
      ipcRenderer.invoke(IPC.APP_OPEN_ASSETS_FOLDER)
  },

  paper: {
    list: (): Promise<PaperSummary[]> => ipcRenderer.invoke(IPC.PAPER_LIST),
    detail: (paperId: number): Promise<PaperDetail> =>
      ipcRenderer.invoke(IPC.PAPER_DETAIL, { paperId })
  },

  attempt: {
    start: (input: {
      paperId: number
      mode: AttemptMode
    }): Promise<{ attemptId: number; totalCount: number }> =>
      ipcRenderer.invoke(IPC.ATTEMPT_START, input),

    submit: (input: { attemptId: number; answers: SubmitAnswer[] }): Promise<AttemptResult> =>
      ipcRenderer.invoke(IPC.ATTEMPT_SUBMIT, input),

    result: (attemptId: number): Promise<AttemptResult> =>
      ipcRenderer.invoke(IPC.ATTEMPT_RESULT, { attemptId }),

    abandon: (attemptId: number): Promise<void> =>
      ipcRenderer.invoke(IPC.ATTEMPT_ABANDON, { attemptId })
  },

  wrongbook: {
    list: (q?: WrongBookQuery): Promise<ListeningWrongBookItem[]> =>
      ipcRenderer.invoke(IPC.WRONGBOOK_LIST, q ?? {}),
    update: (
      questionId: number,
      patch: { mastered?: MasteredLevel; note?: string | null; tags?: string[] }
    ): Promise<void> => ipcRenderer.invoke(IPC.WRONGBOOK_UPDATE, { questionId, patch }),
    addBatch: (
      questionIds: number[],
      defaultTag?: string
    ): Promise<{ added: number; total: number }> =>
      ipcRenderer.invoke(IPC.WRONGBOOK_ADD_BATCH, { questionIds, defaultTag }),
    summary: (): Promise<WrongBookSummary> => ipcRenderer.invoke(IPC.WRONGBOOK_SUMMARY),
    listReading: (filter?: ReadingWrongBookFilter): Promise<ReadingWrongBookItem[]> =>
      ipcRenderer.invoke(IPC.WRONGBOOK_LIST_READING, filter ?? {}),
    updateReading: (questionId: number, patch: ReadingWrongBookUpdate): Promise<void> =>
      ipcRenderer.invoke(IPC.WRONGBOOK_UPDATE_READING, { questionId, patch }),
    addReadingBatch: (
      questionIds: number[],
      defaultTag?: string
    ): Promise<{ added: number; total: number }> =>
      ipcRenderer.invoke(IPC.WRONGBOOK_ADD_READING_BATCH, { questionIds, defaultTag }),
    listWtReviews: (filter?: WtReviewFilter): Promise<WtReviewItem[]> =>
      ipcRenderer.invoke(IPC.WRONGBOOK_LIST_WT, filter ?? {}),
    updateWtReview: (submissionId: number, patch: WtReviewUpdate): Promise<void> =>
      ipcRenderer.invoke(IPC.WRONGBOOK_UPDATE_WT, { submissionId, patch })
  },

  vocab: {
    add: (input: VocabAddInput): Promise<number> => ipcRenderer.invoke(IPC.VOCAB_ADD, input),
    addBatch: (items: VocabAddInput[]): Promise<VocabBatchAddResult> =>
      ipcRenderer.invoke(IPC.VOCAB_ADD_BATCH, { items }),
    list: (q?: VocabQuery): Promise<VocabItem[]> => ipcRenderer.invoke(IPC.VOCAB_LIST, q ?? {}),
    lookup: (word: string): Promise<VocabLookupResult> =>
      ipcRenderer.invoke(IPC.VOCAB_LOOKUP, { word }),
    scanOptions: (paperId: number): Promise<PaperOptionScanResult> =>
      ipcRenderer.invoke(IPC.VOCAB_SCAN_OPTIONS, { paperId }),
    review: (input: VocabReviewInput): Promise<VocabItem> =>
      ipcRenderer.invoke(IPC.VOCAB_REVIEW, input),
    delete: (id: number): Promise<void> => ipcRenderer.invoke(IPC.VOCAB_DELETE, { id }),
    listBooks: (): Promise<WordbookSummary[]> => ipcRenderer.invoke(IPC.VOCAB_LIST_BOOKS),
    startSession: (input: WordbookStartSessionInput): Promise<WordbookSessionResult> =>
      ipcRenderer.invoke(IPC.VOCAB_START_SESSION, input),
    submitBookReview: (input: WordbookReviewInput): Promise<WordbookReviewResult> =>
      ipcRenderer.invoke(IPC.VOCAB_SUBMIT_BOOK_REVIEW, input),
    markFamiliar: (bookId: WordbookId, word: string): Promise<WordbookReviewResult> =>
      ipcRenderer.invoke(IPC.VOCAB_MARK_FAMILIAR, { bookId, word })
  },

  stats: {
    overview: (range: StatsRange, mode?: AttemptMode): Promise<StatsOverview> =>
      ipcRenderer.invoke(IPC.STATS_OVERVIEW, { range, mode })
  },

  dictation: {
    submit: (input: DictationSubmitInput): Promise<DictationResultItem> =>
      ipcRenderer.invoke(IPC.DICTATION_SUBMIT, input),
    stats: (paperId: number): Promise<DictationStats> =>
      ipcRenderer.invoke(IPC.DICTATION_STATS, { paperId })
  },

  drill: {
    compose: (filter: DrillFilter): Promise<DrillComposeResult> =>
      ipcRenderer.invoke(IPC.DRILL_COMPOSE, filter),
    submit: (payload: DrillSubmitPayload): Promise<DrillSubmitResult> =>
      ipcRenderer.invoke(IPC.DRILL_SUBMIT, payload),
    history: (limit?: number): Promise<DrillHistoryItem[]> =>
      ipcRenderer.invoke(IPC.DRILL_HISTORY, { limit }),
    topics: (): Promise<TopicStat[]> => ipcRenderer.invoke(IPC.DRILL_TOPICS)
  },

  settings: {
    get: (key: string): Promise<string | null> => ipcRenderer.invoke(IPC.SETTINGS_GET, { key }),
    set: (key: string, value: string): Promise<void> =>
      ipcRenderer.invoke(IPC.SETTINGS_SET, { key, value }),
    getPublicAiConfig: (): Promise<AiPublicConfig> =>
      ipcRenderer.invoke(IPC.SETTINGS_GET_PUBLIC_AI_CONFIG),
    setAiConfig: (input: AiConfigInput): Promise<AiPublicConfig> =>
      ipcRenderer.invoke(IPC.SETTINGS_SET_AI_CONFIG, input),
    testConnection: (input?: {
      baseUrl?: string
      apiKey?: string
      model?: string
    }): Promise<{ ok: boolean; message: string }> =>
      ipcRenderer.invoke(IPC.AI_TEST_CONNECTION, input)
  },

  ai: {
    explainQuestion: (
      questionId: number,
      requestId?: string,
      forceRefresh?: boolean
    ): Promise<AiExplainResult> => {
      const reqId = requestId || `q_${questionId}_${Date.now()}`
      return ipcRenderer.invoke(IPC.AI_EXPLAIN_QUESTION, {
        questionId,
        requestId: reqId,
        forceRefresh
      })
    },
    analyzeTranscript: (input: AiAnalyzeTranscriptInput): Promise<AiExplainResult> => {
      const reqId = input.requestId || `t_${input.paperId}_${input.section}_${Date.now()}`
      return ipcRenderer.invoke(IPC.AI_ANALYZE_TRANSCRIPT, { ...input, requestId: reqId })
    },
    previewOptions: (input: AiPreviewOptionsInput): Promise<AiExplainResult> => {
      const reqId = input.requestId || `opt_${input.paperId}_${input.section}_${Date.now()}`
      return ipcRenderer.invoke(IPC.AI_PREVIEW_OPTIONS, { ...input, requestId: reqId })
    },
    abort: (requestId: string): Promise<void> => ipcRenderer.invoke(IPC.AI_ABORT, { requestId }),
    onChunk: (callback: (payload: AiStreamChunk) => void): (() => void) => {
      const handler = (_event: unknown, payload: AiStreamChunk) => callback(payload)
      ipcRenderer.on(IPC_EVENTS.AI_CHUNK, handler)
      return () => {
        ipcRenderer.removeListener(IPC_EVENTS.AI_CHUNK, handler)
      }
    },
    onDone: (callback: (payload: AiStreamDone) => void): (() => void) => {
      const handler = (_event: unknown, payload: AiStreamDone) => callback(payload)
      ipcRenderer.on(IPC_EVENTS.AI_DONE, handler)
      return () => {
        ipcRenderer.removeListener(IPC_EVENTS.AI_DONE, handler)
      }
    }
  },

  writingTranslation: {
    listSets: (): Promise<WtSetSummary[]> => ipcRenderer.invoke(IPC.WT_LIST_SETS),
    getSet: (setKey: string): Promise<WtSetDetail> =>
      ipcRenderer.invoke(IPC.WT_GET_SET, { setKey }),
    getVocabGuide: (): Promise<WtDatasetMeta> => ipcRenderer.invoke(IPC.WT_GET_VOCAB_GUIDE),
    saveSubmission: (input: WtSaveSubmissionInput): Promise<WtSubmissionRecord> =>
      ipcRenderer.invoke(IPC.WT_SAVE_SUBMISSION, input),
    listSubmissions: (setKey: string, taskType: WtTaskType): Promise<WtSubmissionRecord[]> =>
      ipcRenderer.invoke(IPC.WT_LIST_SUBMISSIONS, { setKey, taskType }),
    deleteSubmission: (id: number): Promise<void> =>
      ipcRenderer.invoke(IPC.WT_DELETE_SUBMISSION, { id }),
    aiCoach: (input: WtAiCoachInput): Promise<WtAiCoachResult> => {
      const reqId =
        input.requestId || `wt_${input.setKey}_${input.taskType}_${input.mode}_${Date.now()}`
      return ipcRenderer.invoke(IPC.WT_AI_COACH, { ...input, requestId: reqId })
    },
    ocrImage: (input: WtOcrImageInput): Promise<WtOcrImageResult> =>
      ipcRenderer.invoke(IPC.WT_OCR_IMAGE, input),
    startLanUpload: (): Promise<WtLanUploadSession> =>
      ipcRenderer.invoke(IPC.WT_START_LAN_UPLOAD),
    stopLanUpload: (sessionId?: string): Promise<void> =>
      ipcRenderer.invoke(IPC.WT_STOP_LAN_UPLOAD, sessionId ? { sessionId } : undefined),
    onLanImageReceived: (callback: (payload: WtLanImagePayload) => void): (() => void) => {
      const handler = (_event: unknown, payload: WtLanImagePayload) => callback(payload)
      ipcRenderer.on(IPC_EVENTS.WT_LAN_IMAGE_RECEIVED, handler)
      return () => {
        ipcRenderer.removeListener(IPC_EVENTS.WT_LAN_IMAGE_RECEIVED, handler)
      }
    }
  },

  reading: {
    listPapers: (filter?: ReadingPaperFilter): Promise<ReadingPaperSummary[]> =>
      ipcRenderer.invoke(IPC.READING_LIST_PAPERS, filter),
    getPaper: (paperId: number, scope?: ReadingScope): Promise<ReadingPaperDetail> =>
      ipcRenderer.invoke(IPC.READING_GET_PAPER, { paperId, scope }),
    submit: (input: ReadingSubmitInput): Promise<ReadingAttemptResult> =>
      ipcRenderer.invoke(IPC.READING_SUBMIT, input),
    result: (attemptId: number): Promise<ReadingAttemptResult> =>
      ipcRenderer.invoke(IPC.READING_RESULT, { attemptId }),
    aiExplain: (input: ReadingAiExplainInput): Promise<ReadingAiExplainResult> => {
      const reqId = input.requestId || `read_${input.paperId}_${input.mode}_${Date.now()}`
      return ipcRenderer.invoke(IPC.READING_AI_EXPLAIN, { ...input, requestId: reqId })
    }
  },

  mock: {
    listPapers: (): Promise<MockLobbyOverview> => ipcRenderer.invoke(IPC.MOCK_LIST_PAPERS),
    start: (input: MockStartInput): Promise<MockExamPayload> =>
      ipcRenderer.invoke(IPC.MOCK_START, input),
    saveCheckpoint: (sessionId: string, draft: MockDraftPayload): Promise<void> =>
      ipcRenderer.invoke(IPC.MOCK_SAVE_CHECKPOINT, { sessionId, draft }),
    submit: (input: MockSubmitInput): Promise<MockScoreReportData> =>
      ipcRenderer.invoke(IPC.MOCK_SUBMIT, input),
    getResult: (sessionId: string): Promise<MockScoreReportData> =>
      ipcRenderer.invoke(IPC.MOCK_GET_RESULT, { sessionId }),
    gradeSubjective: (sessionId: string): Promise<MockScoreReportData> =>
      ipcRenderer.invoke(IPC.MOCK_GRADE_SUBJECTIVE, { sessionId }),
    setSelfScore: (input: MockSetSelfScoreInput): Promise<MockScoreReportData> =>
      ipcRenderer.invoke(IPC.MOCK_SET_SELF_SCORE, input),
    abandon: (sessionId: string): Promise<void> =>
      ipcRenderer.invoke(IPC.MOCK_ABANDON, { sessionId })
  }
}

export type PreloadApi = typeof api

contextBridge.exposeInMainWorld('api', api)
