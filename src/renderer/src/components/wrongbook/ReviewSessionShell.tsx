import type { ReactNode } from 'react'
import { ContentContainer } from '../layout'
import { Badge, Button, ChevronLeftIcon, EmptyState, ProgressRing, Surface } from '../ui'

interface ReviewEmptyShellProps {
  title: string
  hint: string
  backLabel: string
  onExit: () => void
}

export function ReviewEmptyShell({
  title,
  hint,
  backLabel,
  onExit
}: ReviewEmptyShellProps): React.JSX.Element {
  return (
    <ContentContainer width="narrow">
      <EmptyState
        title={title}
        hint={hint}
        action={
          <Button variant="primary" onClick={onExit}>
            {backLabel}
          </Button>
        }
      />
    </ContentContainer>
  )
}

interface ReviewFinishedShellProps {
  right: number
  wrong: number
  total: number
  ringLabel: string
  badgeText: string
  summaryHint: string
  backLabel: string
  onExit: () => void
}

export function ReviewFinishedShell({
  right,
  wrong,
  total,
  ringLabel,
  badgeText,
  summaryHint,
  backLabel,
  onExit
}: ReviewFinishedShellProps): React.JSX.Element {
  const accuracyPct = total === 0 ? 0 : Math.round((right / total) * 100)
  return (
    <ContentContainer width="narrow">
      <Surface elevation="raised" padding="lg" className="text-center">
        <div className="flex flex-col items-center">
          <ProgressRing
            value={right}
            max={total}
            size="lg"
            tone={accuracyPct >= 70 ? 'ok' : accuracyPct >= 40 ? 'warn' : 'bad'}
            label={ringLabel}
            valueText={`${accuracyPct}%`}
          />
          <Badge tone="brand" className="mt-4">
            {badgeText}
          </Badge>
          <p className="tnum mt-3 font-display text-display leading-tight text-ink">
            答对 {right} 题 <span className="text-ink-3">/</span> 答错 {wrong} 题
          </p>
          <p className="mt-1.5 text-fine text-ink-3">{summaryHint}</p>
          <Button variant="primary" className="mt-6" onClick={onExit}>
            {backLabel}
          </Button>
        </div>
      </Surface>
    </ContentContainer>
  )
}

interface ReviewHeaderShellProps {
  title: string
  exitLabel: string
  index: number
  total: number
  hints: ReactNode
  onExit: () => void
  children: ReactNode
}

export function ReviewSessionShell({
  title,
  exitLabel,
  index,
  total,
  hints,
  onExit,
  children
}: ReviewHeaderShellProps): React.JSX.Element {
  return (
    <ContentContainer width="narrow">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button
            size="sm"
            variant="ghost"
            leftIcon={<ChevronLeftIcon size="sm" />}
            onClick={onExit}
          >
            {exitLabel}
          </Button>
          <div className="h-4 w-px bg-line" aria-hidden="true" />
          <h1 tabIndex={-1} className="text-title font-semibold text-ink focus:outline-none">
            {title}
          </h1>
          <span className="tnum font-mono text-fine text-ink-3">
            {index + 1} / {total}
          </span>
        </div>

        <div className="hidden items-center gap-3 text-caption text-ink-3 sm:flex">{hints}</div>
      </div>

      <div className="mb-4 h-1.5 overflow-hidden rounded-pill bg-surface-sunken">
        <div
          className="h-full rounded-pill bg-accent transition-[width] duration-200"
          style={{ width: `${((index + 1) / total) * 100}%` }}
        />
      </div>

      {children}
    </ContentContainer>
  )
}
