import type { ReactNode } from 'react'
import { cn } from '../../lib/cn'

export interface PageHeaderProps {
  title: string
  description?: string
  aside?: ReactNode
  actions?: ReactNode
  /** 编辑式眉标（如 "01 · ARCHIVE"） */
  eyebrow?: string
  /** 是否在滚动作区顶部可选吸顶（默认 false，避免与页面内层 sticky 筛选栏重叠） */
  sticky?: boolean
  className?: string
}

/** 页面级标题栏：全应用每屏唯一的 h1，采用 Editorial Listening 衬线展示排版与细线分隔 */
export function PageHeader({
  title,
  description,
  aside,
  actions,
  eyebrow,
  sticky = false,
  className
}: PageHeaderProps): React.JSX.Element {
  return (
    <header
      className={cn(
        'mb-6 flex flex-wrap items-end justify-between gap-4 border-b border-line pb-4',
        sticky && 'page-header-sticky -mx-6 px-6 pt-1 sm:-mx-8 sm:px-8',
        className
      )}
    >
      <div className="min-w-0">
        {eyebrow && (
          <p className="mb-1 font-mono text-micro font-medium tracking-wider text-ink-3 uppercase">
            {eyebrow}
          </p>
        )}
        <h1
          tabIndex={-1}
          className="font-display text-display leading-tight tracking-tight text-ink focus:outline-none"
        >
          {title}
        </h1>
        {description && (
          <p className="page-header-desc mt-1 text-fine leading-relaxed text-ink-3">
            {description}
          </p>
        )}
      </div>

      {(aside !== undefined || actions !== undefined) && (
        <div className="flex shrink-0 flex-wrap items-center gap-3">
          {aside !== undefined && (
            <div className="tnum font-mono text-fine text-ink-3">{aside}</div>
          )}
          {actions}
        </div>
      )}
    </header>
  )
}
