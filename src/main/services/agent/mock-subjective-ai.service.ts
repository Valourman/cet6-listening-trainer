import type { MockGradeProgress, MockScoreReportData } from '../../../shared/types/domain'
import { mockExamRepo } from '../../db/repositories/mock-exam.repository'
import { settingsRepo } from '../../db/repositories/settings.repository'
import { isLocalEndpoint } from '../llm/openai.provider'
import { abortAgentRequest, isAborted, withAiSlot } from './agent-runtime'
import { extractScoreWithMetaFallback, wtAiService } from './writing-translation-ai.service'

const inFlightSessions = new Set<string>()

export interface GradeMockOptions {
  /** 阶段进度回调（0/2 并发批改中 → 1/2 → 合分完成） */
  onProgress?: (progress: MockGradeProgress) => void
  /** 用户取消信号：透传给并发槽位与两路子请求，确保随时可中止 */
  signal?: AbortSignal
}

interface SingleTaskGradeResult {
  feedback: string
  score: number | null
  model: string
  existingScore: number | null
}

function formatFailureReason(reason: unknown): string {
  const raw = reason instanceof Error ? reason.message : String(reason)
  return raw.replace(/^\[[A-Z0-9_]+\]\s*/, '').trim() || raw
}

function assertNotAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new Error('[ABORTED] 请求已由用户取消')
  }
}

export async function gradeMockSubjectiveTasks(
  sessionId: string,
  options: GradeMockOptions = {}
): Promise<MockScoreReportData> {
  const { signal } = options
  assertNotAborted(signal)

  if (inFlightSessions.has(sessionId)) {
    throw new Error('[CONFLICT] 该模考会话正在进行 AI 批改，请稍候…')
  }

  const creds = settingsRepo.getAiCredentials()
  if (!creds.apiKey && !isLocalEndpoint(creds.baseUrl)) {
    throw new Error('[NO_API_KEY] 未配置 API Key，请点击右上角「模型与设置」填写密钥或使用下方离线五档自评')
  }

  const emit = (stage: MockGradeProgress['stage'], label: string): void => {
    if (signal?.aborted) return
    options.onProgress?.({ sessionId, stage, label })
  }

  const subRequestIds = new Set<string>()
  const onExternalAbort = (): void => {
    for (const reqId of subRequestIds) {
      abortAgentRequest(reqId)
    }
  }
  signal?.addEventListener('abort', onExternalAbort, { once: true })

  inFlightSessions.add(sessionId)
  try {
    assertNotAborted(signal)
    const report = mockExamRepo.getResult(sessionId)
    emit('starting', '正在并发批改写作与翻译（0/2）…')

    let completedCount = 0
    const markCompleted = (taskType: 'writing' | 'translation'): void => {
      if (signal?.aborted) return
      completedCount += 1
      if (completedCount === 1) {
        if (taskType === 'writing') {
          emit('translation', '写作批改已完成（1/2），正在等待翻译批改…')
        } else {
          emit('writing', '翻译批改已完成（1/2），正在等待写作批改…')
        }
      }
    }

    const gradeSingleTask = async (
      taskType: 'writing' | 'translation'
    ): Promise<SingleTaskGradeResult> => {
      assertNotAborted(signal)
      const isWriting = taskType === 'writing'
      const content = isWriting ? report.writingContent : report.translationContent
      const existingScore = isWriting ? report.writingScore : report.translationScore

      if (!content.trim()) {
        markCompleted(taskType)
        return {
          feedback: isWriting
            ? '本次模考 Part I 写作未填写作答内容，按 0.0 分计。'
            : '本次模考 Part IV 翻译未填写作答内容，按 0.0 分计。',
          score: 0,
          model: 'offline-zero',
          existingScore
        }
      }

      const prefix = isWriting ? 'mock_w' : 'mock_t'
      const subRequestId = `${prefix}_${sessionId}_${Date.now()}`
      subRequestIds.add(subRequestId)

      try {
        const res = await withAiSlot(signal, () =>
          wtAiService.runCoach(
            {
              setKey: report.wtSetKey,
              taskType,
              mode: 'grade',
              userText: content
            },
            subRequestId,
            () => {},
            { signal, skipPersistFeedback: true }
          )
        )
        assertNotAborted(signal)

        const feedback = (res.content ?? '').trim()
        if (!feedback) {
          throw new Error('[STREAM_ERROR] AI 返回内容为空，请稍后重试')
        }
        const score =
          res.score !== undefined ? res.score : extractScoreWithMetaFallback(feedback)

        markCompleted(taskType)
        return {
          feedback,
          score,
          model: creds.model,
          existingScore
        }
      } finally {
        subRequestIds.delete(subRequestId)
      }
    }

    const [writingOutcome, translationOutcome] = await Promise.allSettled([
      gradeSingleTask('writing'),
      gradeSingleTask('translation')
    ])

    const writingAborted =
      writingOutcome.status === 'rejected' && isAborted(writingOutcome.reason)
    const translationAborted =
      translationOutcome.status === 'rejected' && isAborted(translationOutcome.reason)

    if (signal?.aborted || writingAborted || translationAborted) {
      throw new Error('[ABORTED] 请求已由用户取消')
    }

    const writingOk = writingOutcome.status === 'fulfilled'
    const translationOk = translationOutcome.status === 'fulfilled'

    // 统一由 mockExamRepo 落库（消除与 wtAiService.runCoach 的双写）；
    // 仅保存成功项，且当 AI 未解析出有效分值时保留原自评分（不把已有自评覆盖为 null）。
    const persistResult = (
      taskType: 'writing' | 'translation',
      result: SingleTaskGradeResult
    ): void => {
      assertNotAborted(signal)
      mockExamRepo.saveSubjectiveAiResult({
        sessionId,
        taskType,
        feedback: result.feedback,
        score: result.score ?? result.existingScore,
        model: result.model
      })
    }

    if (writingOk) {
      persistResult('writing', writingOutcome.value)
    }
    if (translationOk) {
      persistResult('translation', translationOutcome.value)
    }

    if (writingOk && !translationOk) {
      throw new Error(
        `[API_ERROR] 写作批改已完成并保存，但翻译批改失败：${formatFailureReason(translationOutcome.reason)}`
      )
    }
    if (!writingOk && translationOk) {
      throw new Error(
        `[API_ERROR] 翻译批改已完成并保存，但写作批改失败：${formatFailureReason(writingOutcome.reason)}`
      )
    }
    if (!writingOk && !translationOk) {
      throw new Error(
        `[API_ERROR] 写作与翻译 AI 批改均失败（写作：${formatFailureReason(writingOutcome.reason)}；翻译：${formatFailureReason(translationOutcome.reason)}）`
      )
    }

    assertNotAborted(signal)
    emit('scoring', '写作与翻译批改已完成（2/2），正在合成 710 分总分…')
    return mockExamRepo.getResult(sessionId)
  } finally {
    signal?.removeEventListener('abort', onExternalAbort)
    inFlightSessions.delete(sessionId)
  }
}
