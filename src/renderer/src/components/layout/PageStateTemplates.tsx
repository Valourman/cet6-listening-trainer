import type { ReactNode } from 'react'
import { cn } from '../../lib/cn'
import { Button, Skeleton, Spinner, Surface } from '../ui'
import { AlertCircleIcon, ArrowLeftIcon, RefreshIcon } from '../ui/icons'

export interface PageLoadingStateProps {
  title?: string
  description?: string
  bars?: number
  className?: string
}

/** 统一页面级加载占位：声波 Skeleton + Spinner */
export function PageLoadingState({
  title = '正在加载内容…',
  description,
  bars = 18,
  className
}: PageLoadingStateProps): React.JSX.Element {
  return (
    <Surface
      elevation="flat"
      padding="lg"
      className={cn('mx-auto my-4 flex flex-col items-center justify-center py-12 text-center', className)}
    >
      <Skeleton variant="waveform" bars={bars} className="mb-5 h-12 max-w-xs" />
      <div className="flex items-center gap-2.5 text-body font-medium text-ink-2">
        <Spinner size="sm" label={title} />
        <span>{title}</span>
      </div>
      {description && <p className="mt-1.5 max-w-sm text-fine text-ink-3">{description}</p>}
    </Surface>
  )
}

export interface PageErrorStateProps {
  title?: string
  message: string
  onRetry?: () => void
  onBack?: () => void
  backLabel?: string
  extra?: ReactNode
  className?: string
}

/** 统一页面级加载失败状态卡 */
export function PageErrorState({
  title = '内容加载失败',
  message,
  onRetry,
  onBack,
  backLabel = '返回',
  extra,
  className
}: PageErrorStateProps): React.JSX.Element {
  return (
    <Surface
      elevation="raised"
      padding="lg"
      className={cn('mx-auto my-6 max-w-xl border-bad/35', className)}
    >
      <div className="flex items-start gap-3">
        <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-ctl border border-bad/30 bg-bad-soft text-bad">
          <AlertCircleIcon size="md" />
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="text-title font-semibold text-ink">{title}</h2>
          <p className="selectable mt-1.5 break-words font-mono text-fine leading-relaxed text-bad">
            {message}
          </p>
        </div>
      </div>

      {(onRetry || onBack || extra) && (
        <div className="mt-4 flex flex-wrap items-center gap-2.5">
          {onRetry && (
            <Button
              variant="primary"
              size="sm"
              leftIcon={<RefreshIcon size="sm" />}
              onClick={onRetry}
            >
              重新加载
            </Button>
          )}
          {onBack && (
            <Button
              variant="subtle"
              size="sm"
              leftIcon={<ArrowLeftIcon size="sm" />}
              onClick={onBack}
            >
              {backLabel}
            </Button>
          )}
          {extra}
        </div>
      )}
    </Surface>
  )
}
