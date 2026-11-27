import { useCallback, useEffect, useState } from 'react'
import type {
  AttemptResult,
  MockExamMode,
  MockExamPayload,
  MockLobbyOverview,
  MockOfficialPaperCard,
  MockScoreReportData,
  QuestionDetail
} from '@shared/types/domain'
import { call } from '../lib/ipc'
import { PageErrorState, PageHeader, PageLoadingState } from '../components/layout'
import { toast } from '../components/ui'
import MockExamLobby from '../components/mock-exam/MockExamLobby'
import MockExamArena from '../components/mock-exam/MockExamArena'
import MockScoreReport from '../components/mock-exam/MockScoreReport'
import ReadingWorkspace from '../components/reading/ReadingWorkspace'
import ResultPage from './ResultPage'

interface MockExamPageProps {
  onOpenSettings?: () => void
  onArenaActiveChange?: (active: boolean) => void
  onWorkspaceActiveChange?: (active: boolean) => void
}

export default function MockExamPage({
  onOpenSettings,
  onArenaActiveChange,
  onWorkspaceActiveChange
}: MockExamPageProps): React.JSX.Element {
  const [overview, setOverview] = useState<MockLobbyOverview | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [arenaPayload, setArenaPayload] = useState<MockExamPayload | null>(null)
  const [scoreReport, setScoreReport] = useState<MockScoreReportData | null>(null)

  const [listeningReview, setListeningReview] = useState<{
    result: AttemptResult
    questions: QuestionDetail[]
  } | null>(null)
  const [readingReview, setReadingReview] = useState<{
    paperId: number
    attemptId: number
  } | null>(null)

  const loadOverview = useCallback(async () => {
    setError(null)
    try {
      const res = await call(() => window.api.mock.listPapers())
      setOverview(res)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }, [])

  useEffect(() => {
    void loadOverview()
  }, [loadOverview])

  useEffect(() => {
    onArenaActiveChange?.(Boolean(arenaPayload))
    return () => onArenaActiveChange?.(false)
  }, [arenaPayload, onArenaActiveChange])

  useEffect(() => {
    onWorkspaceActiveChange?.(Boolean(readingReview || listeningReview))
    return () => onWorkspaceActiveChange?.(false)
  }, [readingReview, listeningReview, onWorkspaceActiveChange])

  const handleStartOfficial = async (
    card: MockOfficialPaperCard,
    mode: MockExamMode
  ): Promise<void> => {
    try {
      const payload = await call(() =>
        window.api.mock.start({
          level: card.level,
          sourceType: 'official',
          year: card.year,
          month: card.month,
          setNo: card.setNo,
          mode
        })
      )
      setScoreReport(null)
      setArenaPayload(payload)
    } catch (e) {
      toast.error(`开考失败：${e instanceof Error ? e.message : String(e)}`)
    }
  }

  const handleStartComposed = async (
    level: 'CET4' | 'CET6',
    mode: MockExamMode
  ): Promise<void> => {
    try {
      const payload = await call(() =>
        window.api.mock.start({
          level,
          sourceType: 'composed',
          mode
        })
      )
      setScoreReport(null)
      setArenaPayload(payload)
    } catch (e) {
      toast.error(`智能组卷开考失败：${e instanceof Error ? e.message : String(e)}`)
    }
  }

  const handleResumeSession = async (sessionId: string): Promise<void> => {
    try {
      const payload = await call(() =>
        window.api.mock.start({
          level: 'CET6',
          sourceType: 'official',
          mode: 'strict',
          resumeSessionId: sessionId
        })
      )
      setScoreReport(null)
      setArenaPayload(payload)
    } catch (e) {
      toast.error(`恢复考场失败：${e instanceof Error ? e.message : String(e)}`)
    }
  }

  const handleAbandonSession = async (sessionId: string): Promise<void> => {
    try {
      await call(() => window.api.mock.abandon(sessionId))
      toast.info('已放弃未完成的模考会话')
      void loadOverview()
    } catch (e) {
      toast.error(`操作失败：${e instanceof Error ? e.message : String(e)}`)
    }
  }

  const handleViewReport = async (sessionId: string): Promise<void> => {
    try {
      const res = await call(() => window.api.mock.getResult(sessionId))
      setArenaPayload(null)
      setScoreReport(res)
    } catch (e) {
      toast.error(`加载成绩单失败：${e instanceof Error ? e.message : String(e)}`)
    }
  }

  const handleOpenListeningReview = async (paperId: number, attemptId: number): Promise<void> => {
    try {
      const [detail, result] = await Promise.all([
        call(() => window.api.paper.detail(paperId)),
        call(() => window.api.attempt.result(attemptId))
      ])
      setListeningReview({
        result,
        questions: detail.sections.flatMap((s) => s.questions)
      })
    } catch (e) {
      toast.error(`加载听力复盘失败：${e instanceof Error ? e.message : String(e)}`)
    }
  }

  if (arenaPayload) {
    return (
      <MockExamArena
        payload={arenaPayload}
        onOpenSettings={onOpenSettings}
        onExitArena={() => {
          setArenaPayload(null)
          void loadOverview()
        }}
        onSubmitted={(report) => {
          setArenaPayload(null)
          setScoreReport(report)
          void loadOverview()
        }}
      />
    )
  }

  if (listeningReview && scoreReport) {
    return (
      <ResultPage
        result={listeningReview.result}
        questions={listeningReview.questions}
        paperLabel={scoreReport.title}
        onBack={() => setListeningReview(null)}
        onOpenSettings={onOpenSettings}
      />
    )
  }

  if (readingReview && scoreReport) {
    return (
      <ReadingWorkspace
        paperId={readingReview.paperId}
        scope="full"
        mode="practice"
        initialAttemptId={readingReview.attemptId}
        onBack={() => setReadingReview(null)}
        onOpenSettings={onOpenSettings}
      />
    )
  }

  if (scoreReport) {
    return (
      <MockScoreReport
        report={scoreReport}
        onUpdateReport={setScoreReport}
        onBackToLobby={() => {
          setScoreReport(null)
          void loadOverview()
        }}
        onOpenSettings={onOpenSettings}
        onReviewListening={(paperId, attemptId) =>
          void handleOpenListeningReview(paperId, attemptId)
        }
        onReviewReading={(paperId, attemptId) =>
          setReadingReview({ paperId, attemptId })
        }
      />
    )
  }

  if (error) {
    return (
      <div>
        <PageHeader eyebrow="00 · FULL-PAPER MOCK EXAM" title="710 分全真整卷模考" />
        <PageErrorState
          title="加载模考大厅失败"
          message={error}
          onRetry={() => void loadOverview()}
        />
      </div>
    )
  }

  if (!overview) {
    return (
      <div>
        <PageHeader eyebrow="00 · FULL-PAPER MOCK EXAM" title="710 分全真整卷模考" />
        <PageLoadingState title="正在配齐四六级全真整卷套卷…" />
      </div>
    )
  }

  return (
    <MockExamLobby
      overview={overview}
      onStartOfficial={(card, mode) => void handleStartOfficial(card, mode)}
      onStartComposed={(lv, mode) => void handleStartComposed(lv, mode)}
      onResumeSession={(sid) => void handleResumeSession(sid)}
      onAbandonSession={(sid) => void handleAbandonSession(sid)}
      onViewReport={(sid) => void handleViewReport(sid)}
    />
  )
}
