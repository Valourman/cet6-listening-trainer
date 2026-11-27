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
  PaperDetail,
  PaperOptionScanResult,
  PaperSummary,
  StatsOverview,
  StatsRange,
  SubmitAnswer,
  VocabAddInput,
  VocabBatchAddResult,
  VocabItem,
  VocabLookupResult,
  VocabQuery,
  VocabReviewInput,
  WrongBookItem,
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
  WtSaveSubmissionInput,
  WtSetDetail,
  WtSetSummary,
  WtSubmissionRecord,
  WtTaskType
} from '../shared/types/domain'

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
    list: (q?: WrongBookQuery): Promise<WrongBookItem[]> =>
      ipcRenderer.invoke(IPC.WRONGBOOK_LIST, q ?? {}),
    update: (
      questionId: number,
      patch: { mastered?: MasteredLevel; note?: string | null; tags?: string[] }
    ): Promise<void> => ipcRenderer.invoke(IPC.WRONGBOOK_UPDATE, { questionId, patch }),
    addBatch: (
      questionIds: number[],
      defaultTag?: string
    ): Promise<{ added: number; total: number }> =>
      ipcRenderer.invoke(IPC.WRONGBOOK_ADD_BATCH, { questionIds, defaultTag })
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
    delete: (id: number): Promise<void> => ipcRenderer.invoke(IPC.VOCAB_DELETE, { id })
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
    }
  }
}

export type PreloadApi = typeof api

contextBridge.exposeInMainWorld('api', api)
