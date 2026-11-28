import { useEffect, useRef, useState } from 'react'
import type { ReadingAiMode } from '@shared/types/domain'
import { call, isMissingApiKey } from '../../lib/ipc'
import { subscribeAiRequest } from '../../lib/ai-stream'
import AiReasoningBlock from '../ai/AiReasoningBlock'
import {
  Badge,
  Button,
  Dialog,
  InlineAlert,
  MarkdownView,
  RefreshIcon,
  SparklesIcon,
  Spinner
} from '../ui'

export interface ReadingAiTrigger {
  seq: number
  paperId: number
  passageId?: number
  questionId?: number
  mode: ReadingAiMode
  title: string
  selectedText?: string
}

interface ReadingAiPanelProps {
  trigger: ReadingAiTrigger | null
  onClose: () => void
  onOpenSettings?: () => void
}

export default function ReadingAiPanel({
  trigger,
  onClose,
  onOpenSettings
}: ReadingAiPanelProps): React.JSX.Element {
  const [content, setContent] = useState('')
  const [reasoning, setReasoning] = useState('')
  const [streaming, setStreaming] = useState(false)
  const [cached, setCached] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const cleanupRef = useRef<(() => void) | null>(null)

  const runRequest = async (t: ReadingAiTrigger, forceRefresh = false): Promise<void> => {
    cleanupRef.current?.()
    cleanupRef.current = null
    setContent('')
    setReasoning('')
    setError(null)
    setCached(false)
    setStreaming(true)

    const requestId = `read_${t.paperId}_${t.mode}_${Date.now()}`
    let closed = false

    const offStream = subscribeAiRequest(requestId, {
      onChunk: (delta) => {
        if (!closed) setContent((prev) => prev + delta)
      },
      onReasoningChunk: (delta) => {
        if (!closed) setReasoning((prev) => prev + delta)
      },
      onDone: (payload) => {
        if (closed) return
        setStreaming(false)
        if (!payload.ok && payload.error) setError(payload.error)
      }
    })

    cleanupRef.current = () => {
      closed = true
      offStream()
      void window.api.ai.abort(requestId).catch(() => {})
    }

    try {
      const res = await call(() =>
        window.api.reading.aiExplain({
          paperId: t.paperId,
          passageId: t.passageId,
          questionId: t.questionId,
          mode: t.mode,
          selectedText: t.selectedText,
          requestId,
          forceRefresh
        })
      )
      if (closed) return
      if (res.cached && res.cachedContent) {
        offStream()
        setContent(res.cachedContent)
        setCached(true)
        setStreaming(false)
      }
    } catch (e) {
      if (closed) return
      offStream()
      setStreaming(false)
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  useEffect(() => {
    if (!trigger) {
      setContent('')
      setReasoning('')
      setError(null)
      return
    }
    void runRequest(trigger, false)
    return () => {
      cleanupRef.current?.()
      cleanupRef.current = null
    }
  }, [trigger?.seq])

  return (
    <Dialog
      open={trigger !== null}
      onClose={() => {
        cleanupRef.current?.()
        onClose()
      }}
      title={trigger?.title || 'AI 阅读深度解析'}
      description="结合原文上下句、同义替换链路与选项干扰特征提供名师级精讲"
      size="lg"
      bodyClassName="max-h-[75vh] space-y-3 overflow-y-auto py-4"
      footer={
        <div className="flex w-full items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {cached && <Badge tone="ok">命中本地缓存</Badge>}
            {streaming && (
              <span className="inline-flex items-center gap-1.5 text-caption text-accent">
                <Spinner size="sm" /> 正在生成解析…
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            {trigger && !streaming && (
              <Button
                size="sm"
                variant="subtle"
                leftIcon={<RefreshIcon size="xs" />}
                onClick={() => void runRequest(trigger, true)}
              >
                重新生成
              </Button>
            )}
            <Button
              size="sm"
              variant="primary"
              onClick={() => {
                cleanupRef.current?.()
                onClose()
              }}
            >
              关闭
            </Button>
          </div>
        </div>
      }
    >
      {trigger?.selectedText && (
        <div className="rounded-ctl border border-line bg-surface-sunken/70 px-3.5 py-2.5">
          <div className="mb-1 flex items-center gap-1.5 text-micro font-medium text-accent">
            <SparklesIcon size="xs" />
            <span>目标长难句</span>
          </div>
          <p lang="en" className="font-serif text-fine leading-relaxed text-ink">
            {trigger.selectedText}
          </p>
        </div>
      )}

      {error && (
        <InlineAlert
          tone="bad"
          action={
            isMissingApiKey(error) && onOpenSettings ? (
              <Button size="xs" variant="subtle" onClick={onOpenSettings}>
                配置 API Key
              </Button>
            ) : undefined
          }
        >
          {error}
        </InlineAlert>
      )}

      <AiReasoningBlock
        reasoning={reasoning}
        isThinking={streaming && !content}
      />

      {content ? (
        <div className="rounded-ctl border border-line bg-surface p-4">
          <MarkdownView text={content} />
        </div>
      ) : (
        !error &&
        !reasoning.trim() && (
          <div className="flex min-h-40 items-center justify-center text-fine text-ink-3">
            正在调用大模型解析阅读原文…
          </div>
        )
      )}
    </Dialog>
  )
}
