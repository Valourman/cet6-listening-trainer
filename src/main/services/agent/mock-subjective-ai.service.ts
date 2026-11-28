import type { MockScoreReportData } from '../../../shared/types/domain'
import { mockExamRepo } from '../../db/repositories/mock-exam.repository'
import { settingsRepo } from '../../db/repositories/settings.repository'
import { extractEstimatedScore, wtAiService } from './writing-translation-ai.service'

const inFlightSessions = new Set<string>()

function formatFailureReason(reason: unknown): string {
  const raw = reason instanceof Error ? reason.message : String(reason)
  return raw.replace(/^\[[A-Z0-9_]+\]\s*/, '').trim() || raw
}

export async function gradeMockSubjectiveTasks(
  sessionId: string
): Promise<MockScoreReportData> {
  if (inFlightSessions.has(sessionId)) {
    throw new Error('[CONFLICT] 该模考会话正在进行 AI 批改，请稍候…')
  }

  const creds = settingsRepo.getAiCredentials()
  if (!creds.apiKey) {
    throw new Error('[NO_API_KEY] 未配置 API Key，请点击右上角「模型与设置」填写密钥或使用下方离线五档自评')
  }

  inFlightSessions.add(sessionId)
  try {
    const report = mockExamRepo.getResult(sessionId)

    const gradeSingleTask = async (taskType: 'writing' | 'translation'): Promise<void> => {
      const isWriting = taskType === 'writing'
      const content = isWriting ? report.writingContent : report.translationContent
      const submissionId = isWriting
        ? report.writingSubmissionId
        : report.translationSubmissionId

      if (!content.trim()) {
        mockExamRepo.saveSubjectiveAiResult({
          sessionId,
          taskType,
          feedback: isWriting
            ? '本次模考 Part I 写作未填写作答内容，按 0.0 分计。'
            : '本次模考 Part IV 翻译未填写作答内容，按 0.0 分计。',
          score: 0,
          model: 'offline-zero'
        })
        return
      }

      const prefix = isWriting ? 'mock_w' : 'mock_t'
      const res = await wtAiService.runCoach(
        {
          setKey: report.wtSetKey,
          taskType,
          mode: 'grade',
          userText: content,
          submissionId: submissionId ?? undefined
        },
        `${prefix}_${sessionId}_${Date.now()}`,
        () => {}
      )
      const feedback = res.content ?? ''
      const score = extractEstimatedScore(feedback)
      mockExamRepo.saveSubjectiveAiResult({
        sessionId,
        taskType,
        feedback,
        score,
        model: creds.model
      })
    }

    const [writingOutcome, translationOutcome] = await Promise.allSettled([
      gradeSingleTask('writing'),
      gradeSingleTask('translation')
    ])

    const writingOk = writingOutcome.status === 'fulfilled'
    const translationOk = translationOutcome.status === 'fulfilled'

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

    return mockExamRepo.getResult(sessionId)
  } finally {
    inFlightSessions.delete(sessionId)
  }
}
