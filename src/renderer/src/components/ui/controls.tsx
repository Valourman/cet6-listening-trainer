import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type InputHTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes
} from 'react'
import { cn } from '../../lib/cn'
import { ChevronDownIcon } from './icons'

/* ============================================================================
 * Input
 * ============================================================================ */

export interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'size'> {
  label?: string
  hint?: string
  error?: string
  leftIcon?: ReactNode
  rightElement?: ReactNode
  size?: 'sm' | 'md'
  containerClassName?: string
  ref?: Ref<HTMLInputElement>
}

export function Input({
  label,
  hint,
  error,
  leftIcon,
  rightElement,
  size = 'md',
  id,
  className,
  containerClassName,
  disabled,
  ref,
  ...rest
}: InputProps): React.JSX.Element {
  const autoId = useId()
  const inputId = id ?? autoId
  const descId = hint || error ? `${inputId}-desc` : undefined

  return (
    <div className={cn('flex flex-col gap-1.5', containerClassName)}>
      {label && (
        <label htmlFor={inputId} className="text-fine font-medium text-ink">
          {label}
        </label>
      )}
      <div
        className={cn(
          'flex items-center gap-2 rounded-ctl border bg-surface transition-colors duration-150',
          size === 'sm' ? 'min-h-8 px-2.5 text-fine' : 'min-h-9 px-3 text-body',
          error
            ? 'border-bad focus-within:border-bad has-[>input:focus-visible]:ring-2 has-[>input:focus-visible]:ring-bad/25'
            : 'border-line-strong focus-within:border-focus has-[>input:focus-visible]:ring-2 has-[>input:focus-visible]:ring-focus/25',
          disabled && 'cursor-not-allowed bg-surface-sunken opacity-55'
        )}
      >
        {leftIcon && <span className="shrink-0 text-ink-3">{leftIcon}</span>}
        <input
          ref={ref}
          id={inputId}
          disabled={disabled}
          aria-invalid={error ? true : undefined}
          aria-describedby={descId}
          className={cn(
            'selectable min-w-0 flex-1 bg-transparent text-ink placeholder:text-ink-4 focus:outline-none',
            className
          )}
          {...rest}
        />
        {rightElement && <span className="shrink-0">{rightElement}</span>}
      </div>
      {(error || hint) && (
        <p id={descId} className={cn('text-caption', error ? 'text-bad' : 'text-ink-3')}>
          {error ?? hint}
        </p>
      )}
    </div>
  )
}

/* ============================================================================
 * Textarea
 * ============================================================================ */

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string
  hint?: string
  error?: string
  containerClassName?: string
  ref?: Ref<HTMLTextAreaElement>
}

export function Textarea({
  label,
  hint,
  error,
  id,
  className,
  containerClassName,
  disabled,
  rows = 4,
  ref,
  ...rest
}: TextareaProps): React.JSX.Element {
  const autoId = useId()
  const textareaId = id ?? autoId
  const descId = hint || error ? `${textareaId}-desc` : undefined

  return (
    <div className={cn('flex flex-col gap-1.5', containerClassName)}>
      {label && (
        <label htmlFor={textareaId} className="text-fine font-medium text-ink">
          {label}
        </label>
      )}
      <textarea
        ref={ref}
        id={textareaId}
        rows={rows}
        disabled={disabled}
        aria-invalid={error ? true : undefined}
        aria-describedby={descId}
        className={cn(
          'selectable w-full rounded-ctl border bg-surface px-3 py-2 text-body leading-relaxed text-ink placeholder:text-ink-4',
          'transition-colors duration-150 focus:outline-none',
          error
            ? 'border-bad focus:border-bad focus-visible:ring-2 focus-visible:ring-bad/25'
            : 'border-line-strong focus:border-focus focus-visible:ring-2 focus-visible:ring-focus/25',
          disabled && 'cursor-not-allowed bg-surface-sunken opacity-55',
          className
        )}
        {...rest}
      />
      {(error || hint) && (
        <p id={descId} className={cn('text-caption', error ? 'text-bad' : 'text-ink-3')}>
          {error ?? hint}
        </p>
      )}
    </div>
  )
}

/* ============================================================================
 * Select
 * ============================================================================ */

export interface SelectOption {
  label: string
  value: string
  disabled?: boolean
}

export interface SelectProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'size'> {
  label?: string
  hint?: string
  error?: string
  options?: readonly SelectOption[]
  size?: 'sm' | 'md'
  containerClassName?: string
  ref?: Ref<HTMLSelectElement>
}

export function Select({
  label,
  hint,
  error,
  options,
  size = 'md',
  id,
  className,
  containerClassName,
  disabled,
  children,
  ref,
  ...rest
}: SelectProps): React.JSX.Element {
  const autoId = useId()
  const selectId = id ?? autoId
  const descId = hint || error ? `${selectId}-desc` : undefined

  return (
    <div className={cn('flex flex-col gap-1.5', containerClassName)}>
      {label && (
        <label htmlFor={selectId} className="text-fine font-medium text-ink">
          {label}
        </label>
      )}
      <div className="relative">
        <select
          ref={ref}
          id={selectId}
          disabled={disabled}
          aria-invalid={error ? true : undefined}
          aria-describedby={descId}
          className={cn(
            'w-full appearance-none rounded-ctl border bg-surface pr-8 text-ink transition-colors duration-150 focus:outline-none',
            size === 'sm' ? 'h-8 pl-2.5 text-fine' : 'h-9 pl-3 text-body',
            error
            ? 'border-bad focus:border-bad focus-visible:ring-2 focus-visible:ring-bad/25'
            : 'border-line-strong focus:border-focus focus-visible:ring-2 focus-visible:ring-focus/25',
            disabled && 'cursor-not-allowed bg-surface-sunken opacity-55',
            className
          )}
          {...rest}
        >
          {options
            ? options.map((opt) => (
                <option key={opt.value} value={opt.value} disabled={opt.disabled}>
                  {opt.label}
                </option>
              ))
            : children}
        </select>
        <ChevronDownIcon
          size="sm"
          className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-ink-3"
        />
      </div>
      {(error || hint) && (
        <p id={descId} className={cn('text-caption', error ? 'text-bad' : 'text-ink-3')}>
          {error ?? hint}
        </p>
      )}
    </div>
  )
}

/* ============================================================================
 * Switch
 * ============================================================================ */

export interface SwitchProps {
  checked: boolean
  onCheckedChange: (checked: boolean) => void
  label?: string
  description?: string
  disabled?: boolean
  id?: string
  className?: string
  'aria-label'?: string
}

export function Switch({
  checked,
  onCheckedChange,
  label,
  description,
  disabled = false,
  id,
  className,
  'aria-label': ariaLabel
}: SwitchProps): React.JSX.Element {
  const autoId = useId()
  const switchId = id ?? autoId
  const labelId = label ? `${switchId}-label` : undefined
  const descId = description ? `${switchId}-desc` : undefined

  const control = (
    <button
      id={switchId}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={!label ? ariaLabel : undefined}
      aria-labelledby={labelId}
      aria-describedby={descId}
      disabled={disabled}
      onClick={() => onCheckedChange(!checked)}
      className={cn(
        'relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-pill border p-0.5 transition-colors duration-150',
        'disabled:cursor-not-allowed disabled:opacity-45',
        checked ? 'border-accent bg-accent' : 'border-line-strong bg-surface-sunken',
        !label && className
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          'pointer-events-none inline-block h-4.5 w-4.5 rounded-pill shadow-sm transition-transform duration-150',
          checked ? 'translate-x-5 bg-accent-ink' : 'translate-x-0 bg-ink-2'
        )}
      />
    </button>
  )

  if (!label && !description) return control

  return (
    <div className={cn('flex items-start justify-between gap-4', className)}>
      <div className="min-w-0 flex-1">
        {label && (
          <label
            id={labelId}
            htmlFor={switchId}
            className={cn(
              'block text-body font-medium text-ink',
              disabled ? 'cursor-not-allowed opacity-55' : 'cursor-pointer'
            )}
          >
            {label}
          </label>
        )}
        {description && (
          <p id={descId} className="mt-0.5 text-caption leading-relaxed text-ink-3">
            {description}
          </p>
        )}
      </div>
      {control}
    </div>
  )
}

/* ============================================================================
 * Slider（基于原生 <input type="range">，适用于语速等精密调节）
 * ============================================================================ */

export interface SliderProps {
  value: number
  onValueChange: (value: number) => void
  min?: number
  max?: number
  step?: number
  label?: string
  valueText?: string
  disabled?: boolean
  id?: string
  className?: string
  'aria-label'?: string
}

export function Slider({
  value,
  onValueChange,
  min = 0,
  max = 100,
  step = 1,
  label,
  valueText,
  disabled = false,
  id,
  className,
  'aria-label': ariaLabel
}: SliderProps): React.JSX.Element {
  const autoId = useId()
  const sliderId = id ?? autoId
  const span = max - min
  const pct = span > 0 ? Math.min(100, Math.max(0, ((value - min) / span) * 100)) : 0
  const displayVal = valueText ?? String(value)

  return (
    <div className={cn('flex flex-col gap-1', className)}>
      {(label || valueText !== undefined) && (
        <div className="flex items-baseline justify-between gap-2">
          {label && (
            <label htmlFor={sliderId} className="text-fine font-medium text-ink">
              {label}
            </label>
          )}
          <span className="tnum font-mono text-caption text-ink-2">{displayVal}</span>
        </div>
      )}
      <input
        id={sliderId}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        aria-label={ariaLabel ?? label ?? '滑块'}
        aria-valuetext={displayVal}
        onChange={(e) => onValueChange(Number(e.target.value))}
        className="ui-slider"
        style={{ ['--slider-progress' as string]: `${pct}%` }}
      />
    </div>
  )
}

/* ============================================================================
 * Tabs（Roving Tabindex + 方向键 + 边界安全指示线）
 * ============================================================================ */

export interface TabItem<T extends string = string> {
  value: T
  label: string
  disabled?: boolean
  content?: ReactNode
}

export interface TabsProps<T extends string = string> {
  items: readonly TabItem<T>[]
  value: T
  onChange: (value: T) => void
  'aria-label': string
  className?: string
  listClassName?: string
  panelClassName?: string
}

export function Tabs<T extends string = string>({
  items,
  value,
  onChange,
  'aria-label': ariaLabel,
  className,
  listClassName,
  panelClassName
}: TabsProps<T>): React.JSX.Element {
  const baseId = useId()
  const listRef = useRef<HTMLDivElement | null>(null)
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([])
  const [indicator, setIndicator] = useState<{ left: number; width: number } | null>(null)
  const [ready, setReady] = useState(false)

  const enabledIndexes = items
    .map((item, idx) => (item.disabled ? -1 : idx))
    .filter((idx) => idx !== -1)

  const activeIndex = items.findIndex((i) => i.value === value)

  const syncIndicator = useCallback(() => {
    const activeEl = activeIndex >= 0 ? tabRefs.current[activeIndex] : null
    if (!activeEl || activeEl.offsetWidth === 0) {
      setIndicator(null)
      return
    }
    const next = { left: activeEl.offsetLeft, width: activeEl.offsetWidth }
    setIndicator((prev) =>
      prev && prev.left === next.left && prev.width === next.width ? prev : next
    )
  }, [activeIndex])

  useLayoutEffect(() => {
    syncIndicator()
  }, [syncIndicator, items])

  useEffect(() => {
    if (!indicator || ready) return
    const raf = requestAnimationFrame(() => setReady(true))
    return () => cancelAnimationFrame(raf)
  }, [indicator, ready])

  useEffect(() => {
    const list = listRef.current
    if (!list || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => syncIndicator())
    ro.observe(list)
    const activeEl = activeIndex >= 0 ? tabRefs.current[activeIndex] : null
    if (activeEl) ro.observe(activeEl)
    return () => ro.disconnect()
  }, [activeIndex, syncIndicator])

  const handleKeyDown = (e: KeyboardEvent<HTMLButtonElement>, currentIndex: number): void => {
    if (enabledIndexes.length === 0) return
    const pos = enabledIndexes.indexOf(currentIndex)
    let nextIdx: number | null = null

    if (e.key === 'ArrowRight') {
      nextIdx = enabledIndexes[(pos + 1) % enabledIndexes.length]
    } else if (e.key === 'ArrowLeft') {
      nextIdx = enabledIndexes[(pos - 1 + enabledIndexes.length) % enabledIndexes.length]
    } else if (e.key === 'Home') {
      nextIdx = enabledIndexes[0]
    } else if (e.key === 'End') {
      nextIdx = enabledIndexes[enabledIndexes.length - 1]
    }

    if (nextIdx !== null) {
      e.preventDefault()
      const nextItem = items[nextIdx]
      if (nextItem && !nextItem.disabled) {
        onChange(nextItem.value)
        tabRefs.current[nextIdx]?.focus()
      }
    }
  }

  const activeItem = items.find((i) => i.value === value)
  const hasPanels = items.some((i) => i.content !== undefined)

  return (
    <div className={cn('flex flex-col', className)}>
      <div
        ref={listRef}
        role="tablist"
        aria-label={ariaLabel}
        className={cn(
          'ui-tabs ui-scroll-fade-x relative flex items-center gap-1 overflow-x-auto border-b border-line',
          indicator && 'ui-tabs-animated',
          listClassName
        )}
      >
        {items.map((item, idx) => {
          const selected = item.value === value
          const tabId = `${baseId}-tab-${item.value}`
          return (
            <button
              key={item.value}
              ref={(el) => {
                tabRefs.current[idx] = el
              }}
              id={tabId}
              type="button"
              role="tab"
              aria-selected={selected}
              tabIndex={selected ? 0 : -1}
              disabled={item.disabled}
              onClick={() => onChange(item.value)}
              onKeyDown={(e) => handleKeyDown(e, idx)}
              className={cn(
                'ui-tab min-h-9 shrink-0 select-none px-3.5 py-2 text-fine font-medium transition-colors duration-150',
                'disabled:cursor-not-allowed disabled:opacity-40',
                selected ? 'text-accent' : 'text-ink-3 hover:text-ink'
              )}
            >
              {item.label}
            </button>
          )
        })}
        {indicator && (
          <span
            aria-hidden="true"
            data-ready={ready ? 'true' : undefined}
            className="ui-tab-indicator"
            style={{
              width: indicator.width,
              transform: `translate3d(${indicator.left}px, 0, 0)`
            }}
          />
        )}
      </div>
      {hasPanels && activeItem && (
        <div
          key={activeItem.value}
          role="tabpanel"
          aria-labelledby={`${baseId}-tab-${activeItem.value}`}
          tabIndex={0}
          className={cn('rise-subtle pt-4 focus:outline-none', panelClassName)}
        >
          {activeItem.content}
        </div>
      )}
    </div>
  )
}
