import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { cn } from '../../lib/cn'

/**
 * 基础 UI 组件。全部只依赖 @theme 里的语义 token，不写裸色值，
 * 这样改主题只需要动 styles/index.css。
 */

type ButtonVariant = 'primary' | 'subtle' | 'ghost' | 'danger'
type ButtonSize = 'sm' | 'md'

const BUTTON_VARIANT: Record<ButtonVariant, string> = {
  primary: 'bg-brand-500 text-white hover:bg-brand-600 active:bg-brand-700',
  subtle: 'bg-surface-sunken text-ink hover:bg-line',
  ghost: 'text-ink-2 hover:bg-surface-sunken hover:text-ink',
  danger: 'bg-bad-soft text-bad hover:bg-bad hover:text-white'
}

const BUTTON_SIZE: Record<ButtonSize, string> = {
  sm: 'h-8 px-3 text-[12px] gap-1.5',
  md: 'h-9 px-4 text-[13px] gap-2'
}

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  size?: ButtonSize
}

export function Button({
  variant = 'subtle',
  size = 'md',
  className,
  type = 'button',
  ...rest
}: ButtonProps): React.JSX.Element {
  return (
    <button
      type={type}
      className={cn(
        'inline-flex select-none items-center justify-center rounded-ctl font-medium',
        'transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-40',
        BUTTON_VARIANT[variant],
        BUTTON_SIZE[size],
        className
      )}
      {...rest}
    />
  )
}

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string
  active?: boolean
}

/** 图标按钮：正方形，必须有 label 供读屏与 tooltip 使用 */
export function IconButton({
  label,
  active = false,
  className,
  type = 'button',
  children,
  ...rest
}: IconButtonProps): React.JSX.Element {
  return (
    <button
      type={type}
      title={label}
      aria-label={label}
      aria-pressed={active}
      className={cn(
        'inline-flex h-9 w-9 select-none items-center justify-center rounded-ctl transition-colors duration-150',
        active ? 'bg-brand-50 text-brand-600' : 'text-ink-2 hover:bg-surface-sunken hover:text-ink',
        'disabled:cursor-not-allowed disabled:opacity-40',
        className
      )}
      {...rest}
    >
      {children}
    </button>
  )
}

export function Card({
  className,
  children,
  flush = false
}: {
  className?: string
  children: ReactNode
  /** 去掉内边距，用于内部自己控制留白的区块（如列表、波形） */
  flush?: boolean
}): React.JSX.Element {
  return (
    <section
      className={cn(
        'rounded-card border border-line bg-surface shadow-card',
        !flush && 'p-5',
        className
      )}
    >
      {children}
    </section>
  )
}

type Tone = 'neutral' | 'brand' | 'ok' | 'warn' | 'bad' | 'sectionA' | 'sectionB' | 'sectionC'

const TONE: Record<Tone, string> = {
  neutral: 'bg-surface-sunken text-ink-2',
  brand: 'bg-brand-50 text-brand-600',
  ok: 'bg-ok-soft text-ok',
  warn: 'bg-warn-soft text-warn',
  bad: 'bg-bad-soft text-bad',
  sectionA:
    'bg-[var(--color-sec-a-soft)] text-[var(--color-sec-a)] border border-[var(--color-sec-a-border)]',
  sectionB:
    'bg-[var(--color-sec-b-soft)] text-[var(--color-sec-b)] border border-[var(--color-sec-b-border)]',
  sectionC:
    'bg-[var(--color-sec-c-soft)] text-[var(--color-sec-c)] border border-[var(--color-sec-c-border)]'
}

export function Badge({
  tone = 'neutral',
  className,
  children
}: {
  tone?: Tone
  className?: string
  children: ReactNode
}): React.JSX.Element {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium leading-5',
        TONE[tone],
        className
      )}
    >
      {children}
    </span>
  )
}

/** 分区标题：小字号、加字距、低对比，只做结构提示，不和内容抢注意力 */
export function SectionLabel({
  children,
  aside
}: {
  children: ReactNode
  aside?: ReactNode
}): React.JSX.Element {
  return (
    <div className="mb-3 flex items-baseline justify-between gap-4">
      <h2 className="text-[12px] font-medium uppercase tracking-[0.08em] text-ink-3">{children}</h2>
      {aside && <div className="text-[12px] text-ink-3">{aside}</div>}
    </div>
  )
}

export function EmptyState({
  title,
  hint,
  action
}: {
  title: string
  hint?: string
  action?: ReactNode
}): React.JSX.Element {
  return (
    <div className="flex flex-col items-center justify-center rounded-card border border-dashed border-line-strong px-6 py-14 text-center">
      <p className="text-[13px] font-medium text-ink-2">{title}</p>
      {hint && <p className="mt-1.5 max-w-sm text-[12px] leading-relaxed text-ink-3">{hint}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}

export function Spinner({ className }: { className?: string }): React.JSX.Element {
  return (
    <span
      role="status"
      aria-label="加载中"
      className={cn(
        'inline-block h-4 w-4 animate-spin rounded-full border-2 border-line-strong border-t-brand-500',
        className
      )}
    />
  )
}

/** 键盘按键提示：等宽、小、低对比，避免和正文混在一起 */
export function Kbd({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <kbd className="inline-flex h-5 min-w-5 items-center justify-center rounded border border-line-strong bg-surface px-1 font-mono text-[10px] font-medium text-ink-3">
      {children}
    </kbd>
  )
}
