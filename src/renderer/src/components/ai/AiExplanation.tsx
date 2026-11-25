import { useEffect, useRef, useState } from 'react'
import { call, isMissingApiKey } from '../../lib/ipc'
import { Badge, Button, Spinner } from '../ui'

interface AiExplanationProps {
  questionId: number
  onOpenSettings?: () => void
}

type Status = 'idle' | 'streaming' | 'done' | 'error'

/** 轻量简易 Markdown 渲染器，支持标题、加粗、列表与换行 */
function FormattedMarkdown({ text }: { text: string }): React.JSX.Element {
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
        if (trimmed.startsWith('- ')) {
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
  // 处理 **加粗**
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

export default function AiExplanation({
  questionId,
  onOpenSettings
}: AiExplanationProps): React.JSX.Element {
  const [status, setStatus] = useState<Status>('idle')
  const [content, setContent] = useState('')
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [cached, setCached] = useState(false)
  const [copied, setCopied] = useState(false)

  const activeReqIdRef = useRef<string | null>(null)
  const copyTimerRef = useRef<number | null>(null)

  useEffect(() => {
    // 监听全局流式推送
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
  }, [])

  const startAnalysis = async (): Promise<void> => {
    if (activeReqIdRef.current) {
      const prevId = activeReqIdRef.current
      activeReqIdRef.current = null
      void window.api.ai.abort(prevId).catch(() => {})
    }
    const reqId = `q_${questionId}_${Date.now()}`
    activeReqIdRef.current = reqId
    setStatus('streaming')
    setContent('')
    setErrorMsg(null)
    setCached(false)

    try {
      const res = await call(() => window.api.ai.explainQuestion(questionId, reqId))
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
    // 立即清空 ref 再发 abort，防止在途 chunk 重新把状态翻回 streaming 导致卡死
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

  if (status === 'idle') {
    return (
      <div className="py-2">
        <Button variant="primary" size="sm" onClick={startAnalysis}>
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83" />
          </svg>
          AI 深度名师解析
        </Button>
      </div>
    )
  }

  return (
    <div className="mt-3 rounded-card border border-brand-200/50 bg-brand-50/20 p-4">
      {/* 头部状态与操作 */}
      <div className="flex items-center justify-between border-b border-brand-100 pb-2.5 mb-3">
        <div className="flex items-center gap-2">
          <span className="flex h-5 w-5 items-center justify-center rounded-full bg-brand-500 text-white text-[11px] font-bold">
            AI
          </span>
          <span className="text-[13px] font-medium text-ink">六级名师深度解析</span>
          {cached && <Badge tone="neutral">命中本地缓存</Badge>}
          {status === 'streaming' && (
            <span className="flex items-center gap-1.5 text-[12px] text-brand-600">
              <Spinner />
              思考生成中…
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {status === 'streaming' && (
            <Button variant="subtle" size="sm" onClick={handleAbort}>
              停止生成
            </Button>
          )}

          {status === 'done' && (
            <>
              <Button variant="ghost" size="sm" onClick={handleCopy}>
                {copied ? '已复制' : '复制解析'}
              </Button>
              <Button variant="ghost" size="sm" onClick={startAnalysis}>
                重新解析
              </Button>
            </>
          )}
        </div>
      </div>

      {/* 错误提示 */}
      {status === 'error' && (
        <div className="rounded-ctl bg-bad-soft p-3 text-[12px] text-bad space-y-2">
          <p>解析失败：{errorMsg}</p>
          {isMissingApiKey(errorMsg) && onOpenSettings && (
            <Button variant="danger" size="sm" onClick={onOpenSettings}>
              去配置 API Key
            </Button>
          )}
          {!isMissingApiKey(errorMsg) && (
            <Button variant="subtle" size="sm" onClick={startAnalysis}>
              重试
            </Button>
          )}
        </div>
      )}

      {/* 解析内容 */}
      {content && <FormattedMarkdown text={content} />}
    </div>
  )
}
