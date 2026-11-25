import { useEffect, useRef, useState } from 'react'
import type { SectionCode } from '@shared/types/domain'
import { call, isMissingApiKey } from '../../lib/ipc'
import { Badge, Button, Spinner } from '../ui'

interface AiTranscriptAnalysisProps {
  paperId: number
  section: SectionCode
  onClose?: () => void
  onOpenSettings?: () => void
}

type Status = 'idle' | 'streaming' | 'done' | 'error'

/** 轻量简易 Markdown 渲染器，支持标题、加粗、列表与换行，不引第三方依赖 */
function FormattedContent({ text }: { text: string }): React.JSX.Element {
  const lines = text.split('\n')

  return (
    <div className="space-y-1.5 text-[13px] leading-relaxed text-ink-2 select-text">
      {lines.map((line, idx) => {
        const trimmed = line.trim()
        if (!trimmed) {
          return <div key={idx} className="h-1.5" />
        }

        if (trimmed.startsWith('### ')) {
          return (
            <h4 key={idx} className="font-semibold text-ink text-[14px] mt-3 mb-1">
              {trimmed.slice(4)}
            </h4>
          )
        }
        if (trimmed.startsWith('## ')) {
          return (
            <h3 key={idx} className="font-semibold text-ink text-[15px] mt-4 mb-1">
              {trimmed.slice(3)}
            </h3>
          )
        }
        if (trimmed.startsWith('# ')) {
          return (
            <h2 key={idx} className="font-semibold text-ink text-[16px] mt-4 mb-1">
              {trimmed.slice(2)}
            </h2>
          )
        }
        if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
          return (
            <div key={idx} className="flex gap-2 items-start pl-2">
              <span className="text-brand-500 font-bold shrink-0">•</span>
              <div>{renderInline(trimmed.slice(2))}</div>
            </div>
          )
        }

        return <div key={idx}>{renderInline(trimmed)}</div>
      })}
    </div>
  )
}

function renderInline(str: string): (string | React.JSX.Element)[] {
  const parts = str.split(/(\*\*.*?\*\*)/g)
  return parts.map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return (
        <strong key={i} className="font-semibold text-ink">
          {part.slice(2, -2)}
        </strong>
      )
    }
    return part
  })
}

export default function AiTranscriptAnalysis({
  paperId,
  section,
  onClose,
  onOpenSettings
}: AiTranscriptAnalysisProps): React.JSX.Element {
  const [status, setStatus] = useState<Status>('idle')
  const [content, setContent] = useState('')
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [cached, setCached] = useState(false)
  const [copied, setCopied] = useState(false)

  const activeReqIdRef = useRef<string | null>(null)
  const copyTimerRef = useRef<number | null>(null)

  const startAnalysis = async (): Promise<void> => {
    if (activeReqIdRef.current) {
      const prevId = activeReqIdRef.current
      activeReqIdRef.current = null
      void window.api.ai.abort(prevId).catch(() => {})
    }
    const reqId = `t_${paperId}_${section}_${Date.now()}`
    activeReqIdRef.current = reqId
    setStatus('streaming')
    setContent('')
    setErrorMsg(null)
    setCached(false)

    try {
      const res = await call(() =>
        window.api.ai.analyzeTranscript({ paperId, section, requestId: reqId })
      )
      if (activeReqIdRef.current !== reqId) return
      if (res.cached && res.cachedContent) {
        activeReqIdRef.current = null
        setContent(res.cachedContent)
        setStatus('done')
        setCached(true)
      }
    } catch (err) {
      if (activeReqIdRef.current !== reqId) return
      activeReqIdRef.current = null
      setStatus('error')
      const msg = err instanceof Error ? err.message : String(err)
      setErrorMsg(msg)
    }
  }

  const handleAbort = async (): Promise<void> => {
    const reqId = activeReqIdRef.current
    if (!reqId) return
    activeReqIdRef.current = null
    setStatus('done')
    await call(() => window.api.ai.abort(reqId)).catch(() => {})
  }

  const handleCopy = (): void => {
    if (!content) return
    void navigator.clipboard.writeText(content).catch(() => {})
    setCopied(true)
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current)
    copyTimerRef.current = window.setTimeout(() => {
      setCopied(false)
      copyTimerRef.current = null
    }, 2000)
  }

  useEffect(() => {
    const unChunk = window.api.ai.onChunk((payload) => {
      if (payload.requestId === activeReqIdRef.current) {
        setStatus('streaming')
        setContent((prev) => prev + payload.delta)
      }
    })

    const unDone = window.api.ai.onDone((payload) => {
      if (payload.requestId === activeReqIdRef.current) {
        activeReqIdRef.current = null
        if (payload.ok) {
          setStatus('done')
        } else {
          setStatus('error')
          setErrorMsg(payload.error || '生成中断')
        }
      }
    })

    // 挂载时立即开始分析
    void startAnalysis()

    return () => {
      unChunk()
      unDone()
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
        copyTimerRef.current = null
      }
      if (activeReqIdRef.current) {
        const reqId = activeReqIdRef.current
        activeReqIdRef.current = null
        void window.api.ai.abort(reqId).catch(() => {})
      }
    }
  }, [paperId, section])

  return (
    <div className="rounded-card border border-brand-200/60 bg-brand-50/25 p-4 shadow-sm transition-all">
      {/* 头部状态与操作 */}
      <div className="flex items-center justify-between border-b border-brand-100/70 pb-2.5 mb-3">
        <div className="flex items-center gap-2">
          <span className="flex h-5 w-5 items-center justify-center rounded-full bg-brand-500 text-white text-[11px] font-bold">
            AI
          </span>
          <span className="text-[13px] font-semibold text-ink">Section {section} 全文精讲</span>
          {cached && <Badge tone="neutral">命中本地缓存</Badge>}
          {status === 'streaming' && (
            <span className="flex items-center gap-1.5 text-[12px] text-brand-600 font-medium">
              <Spinner />
              深度精讲生成中…
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {status === 'streaming' && (
            <Button variant="subtle" size="sm" onClick={handleAbort}>
              停止
            </Button>
          )}

          {status === 'done' && (
            <>
              <Button variant="ghost" size="sm" onClick={handleCopy}>
                {copied ? '已复制' : '复制精讲'}
              </Button>
              <Button variant="ghost" size="sm" onClick={startAnalysis}>
                重新生成
              </Button>
            </>
          )}

          {onClose && (
            <Button
              variant="ghost"
              size="sm"
              onClick={onClose}
              className="text-ink-3 hover:text-ink px-2"
              title="收起精讲"
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M18 6L6 18M6 6l12 12" />
              </svg>
            </Button>
          )}
        </div>
      </div>

      {/* 错误提示 */}
      {status === 'error' && (
        <div className="rounded-ctl bg-bad-soft p-3 text-[12px] text-bad space-y-2">
          <p>分析失败：{errorMsg}</p>
          {isMissingApiKey(errorMsg) ? (
            <div className="flex items-center gap-2">
              {onOpenSettings ? (
                <Button variant="danger" size="sm" onClick={onOpenSettings}>
                  去设置配置 API Key
                </Button>
              ) : (
                <span className="text-[11px] text-ink-3">请点击右上角「设置」配置 API Key</span>
              )}
            </div>
          ) : (
            <Button variant="subtle" size="sm" onClick={startAnalysis}>
              重试
            </Button>
          )}
        </div>
      )}

      {/* 内容展示 */}
      {content ? (
        <FormattedContent text={content} />
      ) : (
        status === 'streaming' && (
          <div className="py-6 text-center text-[12px] text-ink-3">
            正在全面分析考点词汇、长难句与语音现象…
          </div>
        )
      )}
    </div>
  )
}
