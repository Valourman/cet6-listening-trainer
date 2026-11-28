import { ipcMain } from 'electron'
import { z } from 'zod'
import { IPC } from '../../shared/ipc-channels'
import { mockExamRepo } from '../db/repositories/mock-exam.repository'
import { gradeMockSubjectiveTasks } from '../services/agent/mock-subjective-ai.service'
import { guard, guardAsync, ipcFail } from '../utils/errors'
import type {
  MockDraftPayload,
  MockExamPayload,
  MockLobbyOverview,
  MockScoreReportData,
  MockSetSelfScoreInput,
  MockStartInput,
  MockSubmitInput
} from '../../shared/types/domain'

const startSchema = z
  .object({
    level: z.enum(['CET4', 'CET6']).optional(),
    sourceType: z.enum(['official', 'composed']).optional(),
    year: z.number().int().min(2000).max(2099).optional(),
    month: z.number().int().min(1).max(12).optional(),
    setNo: z.number().int().min(1).max(10).optional(),
    mode: z.enum(['strict', 'free']).optional(),
    resumeSessionId: z.string().min(1).max(100).optional()
  })
  .superRefine((val, ctx) => {
    if (!val.resumeSessionId) {
      if (!val.level) {
        ctx.addIssue({ code: 'custom', path: ['level'], message: 'level 为必填项' })
      }
      if (!val.sourceType) {
        ctx.addIssue({ code: 'custom', path: ['sourceType'], message: 'sourceType 为必填项' })
      }
      if (!val.mode) {
        ctx.addIssue({ code: 'custom', path: ['mode'], message: 'mode 为必填项' })
      }
    }
  })

const draftSchema = z.object({
  currentStage: z.enum(['writing', 'listening', 'reading_translation', 'done']),
  stageElapsedMs: z.object({
    writing: z.number().finite().min(0).max(86_400_000),
    listening: z.number().finite().min(0).max(86_400_000),
    reading_translation: z.number().finite().min(0).max(86_400_000)
  }),
  listeningBufferRemainingSec: z.number().finite().min(0).max(600).optional(),
  listeningAudioTimeSec: z.number().finite().min(0).max(10_800).optional(),
  listeningAudioEnded: z.boolean().optional(),
  writingText: z.string().max(30000),
  translationText: z.string().max(30000),
  listeningAnswers: z.record(z.string(), z.string().nullable()),
  readingAnswers: z.record(z.string(), z.string().nullable()),
  flaggedQuestions: z.record(z.string(), z.boolean())
})

const checkpointSchema = z.object({
  sessionId: z.string().min(1).max(100),
  draft: draftSchema
})

const submitSchema = z.object({
  sessionId: z.string().min(1).max(100),
  draft: draftSchema
})

const sessionIdSchema = z.object({
  sessionId: z.string().min(1).max(100)
})

const selfScoreSchema = z.object({
  sessionId: z.string().min(1).max(100),
  writingScore: z.number().finite().min(0).max(106.5).nullable().optional(),
  translationScore: z.number().finite().min(0).max(106.5).nullable().optional()
})

function parseOrFail<T>(schema: z.ZodType<T>, raw: unknown, hint: string): T {
  const parsed = schema.safeParse(raw)
  if (!parsed.success) {
    const reason = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'input'}: ${issue.message}`)
      .join('; ')
    ipcFail('VALIDATION', `${hint}（${reason}）`)
  }
  return parsed.data
}

export function registerMockExamIpc(): void {
  ipcMain.handle(IPC.MOCK_LIST_PAPERS, (): MockLobbyOverview =>
    guard(() => mockExamRepo.getLobbyOverview())
  )

  ipcMain.handle(IPC.MOCK_START, (_e, raw: unknown): MockExamPayload =>
    guard(() => {
      const parsed = parseOrFail(startSchema, raw, '开考全真模考参数不合法')
      const input: MockStartInput = {
        level: parsed.level ?? 'CET6',
        sourceType: parsed.sourceType ?? 'official',
        mode: parsed.mode ?? 'strict',
        year: parsed.year,
        month: parsed.month,
        setNo: parsed.setNo,
        resumeSessionId: parsed.resumeSessionId
      }
      return mockExamRepo.startSession(input)
    })
  )

  ipcMain.handle(IPC.MOCK_SAVE_CHECKPOINT, (_e, raw: unknown): void =>
    guard(() => {
      const { sessionId, draft } = parseOrFail(checkpointSchema, raw, '保存模考断点参数不合法')
      mockExamRepo.saveCheckpoint(sessionId, draft as unknown as MockDraftPayload)
    })
  )

  ipcMain.handle(IPC.MOCK_SUBMIT, (_e, raw: unknown): MockScoreReportData =>
    guard(() => {
      const input = parseOrFail(submitSchema, raw, '提交全真模考参数不合法')
      return mockExamRepo.submitSession(input as unknown as MockSubmitInput)
    })
  )

  ipcMain.handle(IPC.MOCK_GET_RESULT, (_e, raw: unknown): MockScoreReportData =>
    guard(() => {
      const { sessionId } = parseOrFail(sessionIdSchema, raw, '查询模考成绩单参数不合法')
      return mockExamRepo.getResult(sessionId)
    })
  )

  ipcMain.handle(IPC.MOCK_GRADE_SUBJECTIVE, (_e, raw: unknown): Promise<MockScoreReportData> =>
    guardAsync(async () => {
      const { sessionId } = parseOrFail(sessionIdSchema, raw, '模考 AI 批改参数不合法')
      return await gradeMockSubjectiveTasks(sessionId)
    })
  )

  ipcMain.handle(IPC.MOCK_SET_SELF_SCORE, (_e, raw: unknown): MockScoreReportData =>
    guard(() => {
      const input = parseOrFail(selfScoreSchema, raw, '模考离线自评分数不合法')
      return mockExamRepo.setSelfScore(input as MockSetSelfScoreInput)
    })
  )

  ipcMain.handle(IPC.MOCK_ABANDON, (_e, raw: unknown): void =>
    guard(() => {
      const { sessionId } = parseOrFail(sessionIdSchema, raw, '放弃模考参数不合法')
      mockExamRepo.abandonSession(sessionId)
    })
  )
}
