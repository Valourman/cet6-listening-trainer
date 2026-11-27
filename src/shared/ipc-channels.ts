/**
 * IPC 通道常量 —— 主进程与渲染进程唯一共享的通道名来源。
 * 新增通道必须先在此登记，禁止在两端写裸字符串。
 *
 * 命名：`<领域>:<动作>`，领域名与 Repository 名保持一致。
 * 完整契约见 docs/03-接口契约.md
 */

/** 请求-响应型通道（ipcRenderer.invoke / ipcMain.handle） */
export const IPC = {
  /** 环境自检：确认主进程 / 数据库 / 素材目录状态 */
  APP_HEALTH: 'app:health',
  APP_OPEN_ASSETS_FOLDER: 'app:open-assets-folder',

  // ---- 试卷与题目 ----
  PAPER_LIST: 'paper:list',
  PAPER_DETAIL: 'paper:detail',

  // ---- 作答与评分 ----
  ATTEMPT_START: 'attempt:start',
  ATTEMPT_SUBMIT: 'attempt:submit',
  ATTEMPT_RESULT: 'attempt:result',
  ATTEMPT_ABANDON: 'attempt:abandon',

  // ---- 错题本 ----
  WRONGBOOK_LIST: 'wrongbook:list',
  WRONGBOOK_UPDATE: 'wrongbook:update',
  WRONGBOOK_ADD_BATCH: 'wrongbook:add-batch',

  // ---- 生词本 ----
  VOCAB_ADD: 'vocab:add',
  VOCAB_ADD_BATCH: 'vocab:add-batch',
  VOCAB_LIST: 'vocab:list',
  VOCAB_LOOKUP: 'vocab:lookup',
  VOCAB_SCAN_OPTIONS: 'vocab:scan-options',
  VOCAB_REVIEW: 'vocab:review',
  VOCAB_DELETE: 'vocab:delete',

  // ---- 统计 ----
  STATS_OVERVIEW: 'stats:overview',

  // ---- AI ----
  AI_EXPLAIN_QUESTION: 'ai:explain-question',
  AI_ANALYZE_TRANSCRIPT: 'ai:analyze-transcript',
  AI_PREVIEW_OPTIONS: 'ai:preview-options',
  AI_ABORT: 'ai:abort',
  AI_TEST_CONNECTION: 'ai:test-connection',

  // ---- 逐句听写 ----
  DICTATION_SUBMIT: 'dictation:submit',
  DICTATION_STATS: 'dictation:stats',

  // ---- 自适应组卷 ----
  DRILL_COMPOSE: 'drill:compose',
  DRILL_SUBMIT: 'drill:submit',
  DRILL_HISTORY: 'drill:history',
  DRILL_TOPICS: 'drill:topics',

  // ---- 设置 ----
  SETTINGS_GET: 'settings:get',
  SETTINGS_SET: 'settings:set',
  SETTINGS_GET_PUBLIC_AI_CONFIG: 'settings:get-public-ai-config',
  SETTINGS_SET_AI_CONFIG: 'settings:set-ai-config',

  // ---- 写作与翻译 ----
  WT_LIST_SETS: 'wt:list-sets',
  WT_GET_SET: 'wt:get-set',
  WT_GET_VOCAB_GUIDE: 'wt:get-vocab-guide',
  WT_SAVE_SUBMISSION: 'wt:save-submission',
  WT_LIST_SUBMISSIONS: 'wt:list-submissions',
  WT_DELETE_SUBMISSION: 'wt:delete-submission',
  WT_AI_COACH: 'wt:ai-coach'
} as const

/**
 * 单向推送型通道（webContents.send / ipcRenderer.on）。
 * 仅用于流式场景，invoke 无法流式返回。
 */
export const IPC_EVENTS = {
  AI_CHUNK: 'ai:chunk',
  AI_DONE: 'ai:done'
} as const

export type IpcChannel = (typeof IPC)[keyof typeof IPC]
export type IpcEventChannel = (typeof IPC_EVENTS)[keyof typeof IPC_EVENTS]
