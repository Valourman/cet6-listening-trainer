import { ipcMain } from 'electron'
import { z } from 'zod'
import { IPC, IPC_EVENTS } from '../../shared/ipc-channels'
import { mockExamRepo } from '../db/repositories/mock-exam.repository'
import { paperRepo } from '../db/repositories/paper.repository'
import { hydratePaperDetailAudio } from '../services/media/audio-resolver.service'
import { gradeMockSubjectiveTasks } from '../services/agent/mock-subjective-ai.service'
import {
  registerAbortController,
  releaseAbortController,
  toAiFailure
} from '../services/agent/agent-runtime'
import { guard, guardAsync } from '../utils/errors'
import { parseOrFail } from './helpers'
import { notifyMockFlushDone, setMockExamGuard } from '../utils/window-guard'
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

const draftAnswerRecordSchema = z
  .record(z.string().max(64), z.string().max(16).nullable())
  .refine((rec) => Object.keys(rec).length <= 200, {
    message: '作答映射条目数不能超过 200'
  })

const draftFlaggedRecordSchema = z
  .record(z.string().max(64), z.boolean())
  .refine((rec) => Object.keys(rec).length <= 200, {
    message: '标记题号条目数不能超过 200'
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
  listeningAnswers: draftAnswerRecordSchema,
  readingAnswers: draftAnswerRecordSchema,
  flaggedQuestions: draftFlaggedRecordSchema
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

const gradeSubjectiveSchema = z.object({
  sessionId: z.string().min(1).max(100),
  requestId: z.string().trim().min(1).max(128).optional()
})

const selfScoreSchema = z.object({
  sessionId: z.string().min(1).max(100),
  writingScore: z.number().finite().min(0).max(106.5).nullable().optional(),
  translationScore: z.number().finite().min(0).max(106.5).nullable().optional()
})

const closeGuardSchema = z.object({
  active: z.boolean()
})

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
      const payload = mockExamRepo.startSession(input)
      return {
        ...payload,
        listening: hydratePaperDetailAudio(
          payload.listening,
          paperRepo.getAudioSourceMap([payload.listening.paper.id])
        )
      }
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

  ipcMain.handle(IPC.MOCK_GRADE_SUBJECTIVE, (event, raw: unknown): Promise<MockScoreReportData> =>
    guardAsync(async () => {
      const { sessionId, requestId } = parseOrFail(
        gradeSubjectiveSchema,
        raw,
        '模考 AI 批改参数不合法'
      )
      const sender = event.sender
      const controller = requestId ? registerAbortController(requestId) : undefined
      try {
        return await gradeMockSubjectiveTasks(sessionId, {
          signal: controller?.signal,
          onProgress: (progress) => {
            if (!sender.isDestroyed()) {
              sender.send(IPC_EVENTS.MOCK_GRADE_PROGRESS, progress)
            }
          }
        })
      } catch (err) {
        const failure = toAiFailure(err)
        if (failure) throw failure
        throw err
      } finally {
        if (requestId) releaseAbortController(requestId, controller)
      }
    }, 'UNKNOWN')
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

  ipcMain.handle(IPC.MOCK_SET_CLOSE_GUARD, (_e, raw: unknown): void =>
    guard(() => {
      const { active } = parseOrFail(closeGuardSchema, raw, '设置模考关闭保护参数不合法')
      setMockExamGuard(active)
    })
  )

  ipcMain.handle(IPC.MOCK_FLUSH_ACK, (): void =>
    guard(() => {
      notifyMockFlushDone()
    })
  )
}
