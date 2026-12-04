import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode
} from 'react'
import { cn } from '../../lib/cn'
import {
  AlertCircleIcon,
  AlertTriangleIcon,
  CheckCircleIcon,
  CloseIcon,
  InfoIcon
} from './icons'
import { IconButton } from './primitives'

/* ============================================================================
 * Top-layer 退场辅助（遵循 modern-web-guidance: animate-to-from-top-layer）
 * ============================================================================ */

let cachedCanTransitionDisplay: boolean | undefined

function canTransitionDisplay(): boolean {
  if (cachedCanTransitionDisplay !== undefined) return cachedCanTransitionDisplay
  if (typeof window === 'undefined' || !document.body) return false
  if (!window.CSS?.supports?.('transition-behavior', 'allow-discrete')) {
    cachedCanTransitionDisplay = false
    return false
  }
  const probe = document.createElement('div')
  probe.style.cssText = 'transition: display 1s allow-discrete !important; display: block;'
  document.body.appendChild(probe)
  void getComputedStyle(probe).display
  probe.style.display = 'none'
  cachedCanTransitionDisplay = getComputedStyle(probe).display === 'block'
  probe.remove()
  return cachedCanTransitionDisplay
}

function supportsTopLayerExit(): boolean {
  if (typeof window === 'undefined') return false
  return Boolean(window.CSS?.supports?.('overlay', 'auto') && canTransitionDisplay())
}

async function closeDialogWithAnimation(dialog: HTMLDialogElement): Promise<void> {
  if (!dialog.open) return
  if (!supportsTopLayerExit()) {
    if (dialog.hasAttribute('data-closing')) return
    dialog.setAttribute('data-closing', '')
    const animations = dialog.getAnimations({ subtree: true })
    if (animations.length > 0) {
      await Promise.race([
        Promise.allSettled(animations.map((a) => a.finished)),
        new Promise<void>((resolve) => setTimeout(resolve, 600))
      ])
    }
    if (!dialog.hasAttribute('data-closing')) return
    dialog.removeAttribute('data-closing')
  }
  if (dialog.open) dialog.close()
}

/* ============================================================================
 * Dialog（原生 <dialog> + showModal() + @starting-style + closedby 回退）
 * ============================================================================ */

const DIALOG_WIDTH = {
  sm: 'max-w-md',
  md: 'max-w-xl',
  lg: 'max-w-2xl',
  xl: 'max-w-5xl'
}

export interface DialogProps {
  open: boolean
  onClose: () => void
  title: string
  description?: string
  size?: 'sm' | 'md' | 'lg' | 'xl'
  /** 是否允许点击遮罩背景关闭（默认 true） */
  lightDismiss?: boolean
  footer?: ReactNode
  children: ReactNode
  className?: string
  bodyClassName?: string
}

export function Dialog({
  open,
  onClose,
  title,
  description,
  size = 'md',
  lightDismiss = true,
  footer,
  children,
  className,
  bodyClassName
}: DialogProps): React.JSX.Element {
  const titleId = useId()
  const descId = useId()
  const dialogRef = useRef<HTMLDialogElement | null>(null)
  const programmaticClosingRef = useRef(false)
  const needsFocusRestoreRef = useRef(false)
  const previousFocusRef = useRef<HTMLElement | null>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  const restorePreviousFocus = useCallback(() => {
    if (!needsFocusRestoreRef.current) return
    needsFocusRestoreRef.current = false
    const prev = previousFocusRef.current
    previousFocusRef.current = null
    requestAnimationFrame(() => {
      if (
        prev &&
        prev.isConnected &&
        prev !== document.body &&
        !prev.closest('dialog:not([open])') &&
        prev.offsetParent !== null
      ) {
        prev.focus({ preventScroll: true })
        return
      }
      const fallback = document.querySelector<HTMLElement>('main h1, [data-focus-fallback]')
      if (fallback && fallback.isConnected) {
        if (!fallback.hasAttribute('tabindex')) {
          fallback.setAttribute('tabindex', '-1')
        }
        fallback.focus({ preventScroll: true })
      }
    })
  }, [])

  // 同步受控 open 状态到原生 showModal / close（打开前记录焦点，关闭后归还）
  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return

    if (open) {
      programmaticClosingRef.current = false
      if (!dialog.open) {
        previousFocusRef.current =
          document.activeElement instanceof HTMLElement ? document.activeElement : null
        needsFocusRestoreRef.current = true
        dialog.removeAttribute('data-closing')
        dialog.showModal()
      }
    } else if (dialog.open) {
      programmaticClosingRef.current = true
      void closeDialogWithAnimation(dialog).then(() => {
        if (!dialog.open) {
          restorePreviousFocus()
        }
      })
    }
  }, [open, restorePreviousFocus])

  // 组件在打开态直接卸载时，确保关闭原生 top-layer 并归还焦点
  useEffect(() => {
    const dialog = dialogRef.current
    return () => {
      if (dialog?.open) {
        programmaticClosingRef.current = true
        dialog.close()
      }
      restorePreviousFocus()
    }
  }, [restorePreviousFocus])

  // 受控关闭拦截：Esc、遮罩点击统一先通知父组件 onClose，由 open 状态驱动退场动画与 dialog.close()
  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return

    const handleCancel = (e: Event): void => {
      e.preventDefault()
      onCloseRef.current()
    }

    const handleClose = (): void => {
      dialog.returnValue = ''
      const wasProgrammatic = programmaticClosingRef.current
      programmaticClosingRef.current = false
      restorePreviousFocus()
      if (!wasProgrammatic) {
        onCloseRef.current()
      }
    }

    dialog.addEventListener('cancel', handleCancel)
    dialog.addEventListener('close', handleClose)

    let cleanupBackdrop: (() => void) | undefined
    if (lightDismiss) {
      let pressedOutside = false
      const isBackdropPointer = (e: PointerEvent): boolean => {
        if (e.target !== dialog) return false
        const r = dialog.getBoundingClientRect()
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom
      }
      const onDown = (e: PointerEvent): void => {
        pressedOutside = isBackdropPointer(e)
      }
      const onUp = (e: PointerEvent): void => {
        if (pressedOutside && isBackdropPointer(e)) {
          onCloseRef.current()
        }
        pressedOutside = false
      }
      dialog.addEventListener('pointerdown', onDown)
      dialog.addEventListener('pointerup', onUp)
      cleanupBackdrop = () => {
        dialog.removeEventListener('pointerdown', onDown)
        dialog.removeEventListener('pointerup', onUp)
      }
    }

    return () => {
      dialog.removeEventListener('cancel', handleCancel)
      dialog.removeEventListener('close', handleClose)
      cleanupBackdrop?.()
    }
  }, [lightDismiss, restorePreviousFocus])

  const requestClose = useCallback(() => {
    onCloseRef.current()
  }, [])

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={description ? descId : undefined}
      className={cn(
        'ui-dialog m-auto w-full rounded-lg border border-line bg-surface p-0 text-ink shadow-lg',
        DIALOG_WIDTH[size],
        className
      )}
    >
      <div className="flex flex-col">
        <header className="flex items-start justify-between gap-4 border-b border-line px-6 py-4">
          <div className="min-w-0">
            <h2 id={titleId} className="text-title font-semibold text-ink">
              {title}
            </h2>
            {description && (
              <p id={descId} className="mt-1 text-fine text-ink-3">
                {description}
              </p>
            )}
          </div>
          <IconButton label="关闭弹窗" size="sm" onClick={requestClose} className="shrink-0">
            <CloseIcon size="sm" />
          </IconButton>
        </header>

        <div
          className={cn(
            'ui-scroll-shadows overflow-y-auto px-6 text-body text-ink-2',
            bodyClassName ?? 'max-h-96 py-5'
          )}
        >
          {children}
        </div>

        {footer && (
          <footer className="flex items-center justify-end gap-2 border-t border-line bg-surface-sunken px-6 py-3.5">
            {footer}
          </footer>
        )}
      </div>
    </dialog>
  )
}

/* ============================================================================
 * Popover（Popover API + CSS Anchor Positioning + 边界自动翻转）
 * ============================================================================ */

export type PopoverPlacement = 'bottom-start' | 'bottom' | 'bottom-end' | 'top' | 'right' | 'left'
export type PopoverRole = 'dialog' | 'group' | 'none'

export interface PopoverTriggerProps {
  popoverTarget: string
  'aria-expanded': boolean
  'aria-haspopup'?: 'dialog'
  'data-state': 'open' | 'closed'
  style: React.CSSProperties
}

export interface PopoverTriggerState {
  open: boolean
}

export interface PopoverProps {
  renderTrigger: (props: PopoverTriggerProps, state: PopoverTriggerState) => ReactNode
  children: ReactNode | ((helpers: { close: () => void }) => ReactNode)
  placement?: PopoverPlacement
  /** 面板语义角色：默认 dialog（配对 aria-haspopup="dialog"）；按钮组可传 group 或 none 避免误标 */
  role?: PopoverRole
  'aria-label'?: string
  className?: string
}

function toCssAnchorIdent(rawId: string): string {
  return `--anchor-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`
}

export function Popover({
  renderTrigger,
  children,
  placement = 'bottom-start',
  role = 'dialog',
  'aria-label': ariaLabel,
  className
}: PopoverProps): React.JSX.Element {
  const rawId = useId()
  const popoverId = `pop-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`
  const anchorName = toCssAnchorIdent(rawId)
  const panelRef = useRef<HTMLDivElement | null>(null)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    const el = panelRef.current
    if (!el) return

    const syncOpenState = (e?: Event): void => {
      const nextState = (e as { newState?: string } | undefined)?.newState
      if (nextState === 'open' || nextState === 'closed') {
        setOpen(nextState === 'open')
        return
      }
      try {
        setOpen(el.matches(':popover-open'))
      } catch {
        setOpen(false)
      }
    }

    el.addEventListener('toggle', syncOpenState)
    return () => el.removeEventListener('toggle', syncOpenState)
  }, [])

  const close = useCallback(() => {
    const el = panelRef.current as (HTMLDivElement & { hidePopover?: () => void }) | null
    el?.hidePopover?.()
  }, [])

  return (
    <>
      {renderTrigger(
        {
          popoverTarget: popoverId,
          'aria-expanded': open,
          ...(role === 'dialog' ? { 'aria-haspopup': 'dialog' as const } : {}),
          'data-state': open ? 'open' : 'closed',
          style: { ['anchorName' as string]: anchorName }
        },
        { open }
      )}
      <div
        ref={panelRef}
        id={popoverId}
        popover="auto"
        role={role === 'none' ? undefined : role}
        aria-label={ariaLabel}
        data-placement={placement}
        style={{ ['positionAnchor' as string]: anchorName }}
        className={cn(
          'ui-popover ui-popover-anchored my-1.5 rounded-card border border-line-strong bg-surface p-3 text-body text-ink shadow-float',
          className
        )}
      >
        {typeof children === 'function' ? children({ close }) : children}
      </div>
    </>
  )
}

/* ============================================================================
 * Tooltip（Popover API hint/auto 回退 + WCAG 1.4.13 Hoverable/Dismissible）
 * ============================================================================ */

let cachedSupportsHint: boolean | undefined
function supportsHintPopover(): boolean {
  if (cachedSupportsHint !== undefined) return cachedSupportsHint
  if (typeof document === 'undefined') return false
  const probe = document.createElement('div') as HTMLDivElement & { popover?: string }
  if (!('popover' in probe)) {
    cachedSupportsHint = false
    return false
  }
  probe.popover = 'hint'
  cachedSupportsHint = probe.popover === 'hint'
  return cachedSupportsHint
}

export interface TooltipProps {
  content: ReactNode
  placement?: PopoverPlacement
  children: (triggerProps: {
    'aria-describedby': string
    title: undefined
    onMouseEnter: () => void
    onMouseLeave: () => void
    onFocus: () => void
    onBlur: () => void
    onPointerUp: (event: React.PointerEvent<HTMLElement>) => void
    style: React.CSSProperties
  }) => ReactNode
  className?: string
}

export function Tooltip({
  content,
  placement = 'top',
  children,
  className
}: TooltipProps): React.JSX.Element {
  const rawId = useId()
  const tooltipId = `tip-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`
  const anchorName = toCssAnchorIdent(rawId)
  const tipRef = useRef<HTMLDivElement | null>(null)
  const closeTimerRef = useRef<number | null>(null)

  const clearTimer = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
  }, [])

  const show = useCallback(() => {
    clearTimer()
    const el = tipRef.current as (HTMLDivElement & { showPopover?: () => void }) | null
    if (!el) return
    try {
      if (!el.matches(':popover-open')) {
        el.showPopover?.()
      }
    } catch {
      // 忽略尚未挂载或重复触发
    }
  }, [clearTimer])

  const scheduleHide = useCallback(() => {
    clearTimer()
    closeTimerRef.current = window.setTimeout(() => {
      const el = tipRef.current as (HTMLDivElement & { hidePopover?: () => void }) | null
      if (!el) return
      try {
        if (el.matches(':popover-open')) {
          el.hidePopover?.()
        }
      } catch {
        // 忽略关闭竞争
      }
    }, 100)
  }, [clearTimer])

  useEffect(() => () => clearTimer(), [clearTimer])

  // 点击触发器会轻关闭 hint/auto popover；若指针仍停留在触发器上且未打开模态框，
  // 待 React 提交（文案如「折叠→展开」已更新）后重新显示，保证状态切换可见且再悬停稳定
  const handlePointerUp = useCallback(
    (event: React.PointerEvent<HTMLElement>) => {
      if (event.pointerType !== 'mouse') return
      const trigger = event.currentTarget
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          if (!trigger.isConnected || !trigger.matches(':hover')) return
          if (document.querySelector('dialog[open]')) return
          show()
        })
      })
    },
    [show]
  )

  const popoverMode = (supportsHintPopover() ? 'hint' : 'auto') as 'auto'

  return (
    <>
      {children({
        'aria-describedby': tooltipId,
        title: undefined,
        onMouseEnter: show,
        onMouseLeave: scheduleHide,
        onFocus: show,
        onBlur: scheduleHide,
        onPointerUp: handlePointerUp,
        style: { ['anchorName' as string]: anchorName }
      })}
      <div
        ref={tipRef}
        id={tooltipId}
        role="tooltip"
        popover={popoverMode}
        data-placement={placement}
        onMouseEnter={clearTimer}
        onMouseLeave={scheduleHide}
        style={{ ['positionAnchor' as string]: anchorName }}
        className={cn(
          'app-no-drag ui-popover ui-popover-anchored rounded-ctl border border-line-strong bg-surface px-2.5 py-1.5 text-caption text-ink shadow-md',
          className
        )}
      >
        {content}
      </div>
    </>
  )
}

/* ============================================================================
 * Toast 队列（popover="manual" 顶层容器 + aria-live + 悬停/聚焦防消失）
 * ============================================================================ */

export type ToastTone = 'info' | 'success' | 'warn' | 'error'

export interface ToastOptions {
  tone?: ToastTone
  title?: string
  durationMs?: number
}

interface ToastItem {
  id: string
  tone: ToastTone
  title?: string
  message: string
  durationMs: number
}

type ToastListener = (items: ToastItem[]) => void

const listeners = new Set<ToastListener>()
let toastQueue: ToastItem[] = []
let seq = 0

function emit(): void {
  const snapshot = [...toastQueue]
  listeners.forEach((fn) => fn(snapshot))
}

function pushToast(message: string, options: ToastOptions = {}): string {
  const id = `toast-${++seq}`
  const item: ToastItem = {
    id,
    tone: options.tone ?? 'info',
    title: options.title,
    message,
    durationMs: options.durationMs ?? 4000
  }
  toastQueue = [...toastQueue.slice(-4), item]
  emit()
  return id
}

function dismissToast(id?: string): void {
  if (!id) {
    toastQueue = []
  } else {
    toastQueue = toastQueue.filter((t) => t.id !== id)
  }
  emit()
}

export const toast = {
  show: pushToast,
  info: (message: string, opts?: Omit<ToastOptions, 'tone'>) =>
    pushToast(message, { ...opts, tone: 'info' }),
  success: (message: string, opts?: Omit<ToastOptions, 'tone'>) =>
    pushToast(message, { ...opts, tone: 'success' }),
  warn: (message: string, opts?: Omit<ToastOptions, 'tone'>) =>
    pushToast(message, { ...opts, tone: 'warn' }),
  error: (message: string, opts?: Omit<ToastOptions, 'tone'>) =>
    pushToast(message, { ...opts, tone: 'error' }),
  dismiss: dismissToast
}

const TOAST_TONE_STYLE: Record<ToastTone, string> = {
  info: 'border-line-strong bg-surface text-ink',
  success: 'border-ok/40 bg-surface text-ink',
  warn: 'border-warn/40 bg-surface text-ink',
  error: 'border-bad/40 bg-surface text-ink'
}

const TOAST_TONE_ICON: Record<ToastTone, ReactNode> = {
  info: <InfoIcon size="sm" className="shrink-0 text-accent" />,
  success: <CheckCircleIcon size="sm" className="shrink-0 text-ok" />,
  warn: <AlertTriangleIcon size="sm" className="shrink-0 text-warn" />,
  error: <AlertCircleIcon size="sm" className="shrink-0 text-bad" />
}

function ToastCard({ item }: { item: ToastItem }): React.JSX.Element {
  const [paused, setPaused] = useState(false)
  const [closing, setClosing] = useState(false)
  const closeTimerRef = useRef<number | null>(null)

  const triggerClose = useCallback(() => {
    if (closing) return
    const reduced =
      typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
    if (reduced) {
      dismissToast(item.id)
      return
    }
    setClosing(true)
    closeTimerRef.current = window.setTimeout(() => {
      dismissToast(item.id)
    }, 150)
  }, [closing, item.id])

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current)
      }
    }
  }, [])

  useEffect(() => {
    if (paused || closing || item.durationMs <= 0) return
    const timer = window.setTimeout(triggerClose, item.durationMs)
    return () => window.clearTimeout(timer)
  }, [item.durationMs, paused, closing, triggerClose])

  return (
    <div
      data-closing={closing ? 'true' : undefined}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      className={cn(
        'rise ui-toast pointer-events-auto flex w-80 items-start gap-2.5 rounded-card border p-3.5 shadow-float',
        TOAST_TONE_STYLE[item.tone]
      )}
    >
      <div className="mt-0.5">{TOAST_TONE_ICON[item.tone]}</div>
      <div className="min-w-0 flex-1">
        {item.title && <p className="text-fine font-semibold text-ink">{item.title}</p>}
        <p className="text-fine leading-relaxed text-ink-2">{item.message}</p>
      </div>
      <IconButton
        label="关闭通知"
        size="sm"
        onClick={triggerClose}
        className="-mr-1 -mt-1 shrink-0"
      >
        <CloseIcon size="xs" />
      </IconButton>
    </div>
  )
}

export function ToastProvider({ children }: { children: ReactNode }): React.JSX.Element {
  const [items, setItems] = useState<ToastItem[]>(() => [...toastQueue])
  const regionRef = useRef<HTMLDivElement | null>(null)
  const prevToastIdsRef = useRef<Set<string>>(new Set())

  useEffect(() => {
    listeners.add(setItems)
    return () => {
      listeners.delete(setItems)
    }
  }, [])

  useEffect(() => {
    const el = regionRef.current as (HTMLDivElement & {
      showPopover?: () => void
      hidePopover?: () => void
    }) | null
    if (!el) return
    const hasAdded = items.some((item) => !prevToastIdsRef.current.has(item.id))
    prevToastIdsRef.current = new Set(items.map((item) => item.id))
    try {
      const isOpen = el.matches(':popover-open')
      if (items.length > 0) {
        if (!isOpen) {
          el.showPopover?.()
        } else if (hasAdded && document.querySelector('dialog[open]')) {
          el.hidePopover?.()
          el.showPopover?.()
        }
      } else if (isOpen) {
        el.hidePopover?.()
      }
    } catch {
      // 忽略浏览器环境兼容异常
    }
  }, [items])

  const latestAnnouncement = items[items.length - 1]
    ? `${items[items.length - 1].title ? items[items.length - 1].title + '：' : ''}${items[items.length - 1].message}`
    : ''

  return (
    <>
      {children}
      <p className="visually-hidden">通知播报</p>
      <div aria-live="polite" aria-atomic="true" className="visually-hidden">
        {latestAnnouncement}
      </div>
      <div
        ref={regionRef}
        popover="manual"
        role="region"
        aria-label="应用通知"
        className="pointer-events-none fixed inset-auto bottom-5 right-5 m-0 flex flex-col gap-2 border-0 bg-transparent p-0"
      >
        {items.map((item) => (
          <ToastCard key={item.id} item={item} />
        ))}
      </div>
    </>
  )
}
