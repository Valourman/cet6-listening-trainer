import { contextBridge, ipcRenderer } from 'electron'
import { IPC } from '../shared/ipc-channels'
import type {
  AppHealth,
  AttemptMode,
  AttemptResult,
  MasteredLevel,
  PaperDetail,
  PaperSummary,
  StatsOverview,
  StatsRange,
  SubmitAnswer,
  WrongBookItem,
  WrongBookQuery
} from '../shared/types/domain'

/**
 * 渲染进程可见的唯一外部能力面。
 * 原则：只暴露具名方法，绝不透出 ipcRenderer 本体或 Node 能力。
 */
const api = {
  health: (): Promise<AppHealth> => ipcRenderer.invoke(IPC.APP_HEALTH),

  paper: {
    list: (): Promise<PaperSummary[]> => ipcRenderer.invoke(IPC.PAPER_LIST),
    detail: (paperId: number): Promise<PaperDetail> =>
      ipcRenderer.invoke(IPC.PAPER_DETAIL, { paperId })
  },

  attempt: {
    /** 开考：只建会话，不落任何作答数据 */
    start: (input: {
      paperId: number
      mode: AttemptMode
    }): Promise<{ attemptId: number; totalCount: number }> =>
      ipcRenderer.invoke(IPC.ATTEMPT_START, input),

    /** 交卷：答案随本次调用一次性上传，返回含逐题对错的完整结果 */
    submit: (input: { attemptId: number; answers: SubmitAnswer[] }): Promise<AttemptResult> =>
      ipcRenderer.invoke(IPC.ATTEMPT_SUBMIT, input),

    /** 回看已提交的结果 */
    result: (attemptId: number): Promise<AttemptResult> =>
      ipcRenderer.invoke(IPC.ATTEMPT_RESULT, { attemptId }),

    /** 中途退出：把会话标记为 abandoned */
    abandon: (attemptId: number): Promise<void> =>
      ipcRenderer.invoke(IPC.ATTEMPT_ABANDON, { attemptId })
  },

  wrongbook: {
    list: (q?: WrongBookQuery): Promise<WrongBookItem[]> =>
      ipcRenderer.invoke(IPC.WRONGBOOK_LIST, q ?? {}),
    update: (
      questionId: number,
      patch: { mastered?: MasteredLevel; note?: string | null; tags?: string[] }
    ): Promise<void> => ipcRenderer.invoke(IPC.WRONGBOOK_UPDATE, { questionId, patch })
  },

  stats: {
    overview: (range: StatsRange): Promise<StatsOverview> =>
      ipcRenderer.invoke(IPC.STATS_OVERVIEW, { range })
  }
}

export type PreloadApi = typeof api

contextBridge.exposeInMainWorld('api', api)
