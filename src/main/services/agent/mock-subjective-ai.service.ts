import type { MockScoreReportData } from '../../../shared/types/domain'
import { mockExamRepo } from '../../db/repositories/mock-exam.repository'
import { settingsRepo } from '../../db/repositories/settings.repository'
import { extractEstimatedScore, wtAiService } from './writing-translation-ai.service'

const inFlightSessions = new Set<string>()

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

    // 1. 批改 Part I 写作
    if (report.writingContent.trim()) {
      const resW = await wtAiService.runCoach(
        {
          setKey: report.wtSetKey,
          taskType: 'writing',
          mode: 'grade',
          userText: report.writingContent,
          submissionId: report.writingSubmissionId ?? undefined
        },
        `mock_w_${sessionId}_${Date.now()}`,
        () => {}
      )
      const feedbackW = resW.content ?? ''
      const scoreW = extractEstimatedScore(feedbackW)
      mockExamRepo.saveSubjectiveAiResult({
        sessionId,
        taskType: 'writing',
        feedback: feedbackW,
        score: scoreW,
        model: creds.model
      })
    } else {
      mockExamRepo.saveSubjectiveAiResult({
        sessionId,
        taskType: 'writing',
        feedback: '本次模考 Part I 写作未填写作答内容，按 0.0 分计。',
        score: 0,
        model: 'offline-zero'
      })
    }

    // 2. 批改 Part IV 翻译
    if (report.translationContent.trim()) {
      const resT = await wtAiService.runCoach(
        {
          setKey: report.wtSetKey,
          taskType: 'translation',
          mode: 'grade',
          userText: report.translationContent,
          submissionId: report.translationSubmissionId ?? undefined
        },
        `mock_t_${sessionId}_${Date.now()}`,
        () => {}
      )
      const feedbackT = resT.content ?? ''
      const scoreT = extractEstimatedScore(feedbackT)
      mockExamRepo.saveSubjectiveAiResult({
        sessionId,
        taskType: 'translation',
        feedback: feedbackT,
        score: scoreT,
        model: creds.model
      })
    } else {
      mockExamRepo.saveSubjectiveAiResult({
        sessionId,
        taskType: 'translation',
        feedback: '本次模考 Part IV 翻译未填写作答内容，按 0.0 分计。',
        score: 0,
        model: 'offline-zero'
      })
    }

    return mockExamRepo.getResult(sessionId)
  } finally {
    inFlightSessions.delete(sessionId)
  }
}
