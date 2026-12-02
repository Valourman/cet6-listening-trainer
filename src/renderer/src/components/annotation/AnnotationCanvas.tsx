import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type WheelEvent as ReactWheelEvent
} from 'react'
import {
  drawSmoothStroke,
  findScrollAnchor,
  findWheelScrollTarget,
  strokeHitsSegment,
  toStrokePoint,
  toViewportPoint
} from '../../lib/annotation-geometry'
import { hasOpenModal, hasOpenPopover } from '../../lib/shortcuts'
import {
  ANNOTATION_COLORS,
  ANNOTATION_SIZES,
  useAnnotationStore,
  type AnnotationColorId,
  type AnnotationDrawTool,
  type AnnotationPoint,
  type AnnotationSizeId,
  type AnnotationStroke
} from '../../stores/annotation.store'

interface DraftStrokeSession {
  pointerId: number
  contextKey: string
  tool: AnnotationDrawTool
  colorId: AnnotationColorId
  sizeId: AnnotationSizeId
  pointerType: string
  anchorEl: HTMLElement | null
  anchorRef?: WeakRef<HTMLElement>
  startPoint: AnnotationPoint
  points: AnnotationPoint[]
  shiftPressed: boolean
}

interface EraserSession {
  pointerId: number
  contextKey: string
  lastPoint: AnnotationPoint
  hitIds: Set<string>
}

const EXCLUDED_POINTER_SELECTOR =
  '[data-app-header], [data-annotation-toolbar], dialog[open], [role="dialog"][aria-modal="true"]'
const MIN_POINT_DISTANCE_PX = 1.5
const ERASER_BASE_RADIUS_PX = 12

function generateStrokeId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `stroke-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`
}

function isDarkSurface(anchorEl?: HTMLElement | null): boolean {
  if (typeof document === 'undefined') return false

  if (anchorEl && anchorEl.isConnected) {
    const scoped = anchorEl.closest('[data-surface], [data-theme]')
    if (scoped) {
      if (scoped.getAttribute('data-surface') === 'studio') return true
      const scopedTheme = scoped.getAttribute('data-theme')
      if (scopedTheme === 'dark') return true
      if (scopedTheme === 'light') return false
    }
  }

  const root = document.documentElement
  const rootTheme = root.getAttribute('data-theme')
  if (rootTheme === 'dark') return true
  if (rootTheme === 'light') return false
  if (root.classList.contains('dark')) return true
  if (root.getAttribute('data-surface') === 'studio') return true
  return false
}

function resolveColorHex(colorId: AnnotationColorId, anchorEl?: HTMLElement | null): string {
  const preset = ANNOTATION_COLORS.find((item) => item.id === colorId) ?? ANNOTATION_COLORS[0]
  return isDarkSurface(anchorEl) ? preset.darkHex : preset.lightHex
}

function resolveStrokeWidth(tool: AnnotationDrawTool, sizeId: AnnotationSizeId): number {
  const preset = ANNOTATION_SIZES.find((item) => item.id === sizeId) ?? ANNOTATION_SIZES[1]
  return tool === 'highlighter' ? preset.highlighterWidth : preset.penWidth
}

function isPointInsideExcludedRegion(
  clientX: number,
  clientY: number,
  canvasEl: HTMLCanvasElement
): boolean {
  if (typeof document === 'undefined') return false
  const stack = document.elementsFromPoint(clientX, clientY)
  for (const el of stack) {
    if (el === canvasEl || canvasEl.contains(el)) continue
    if (el.closest(EXCLUDED_POINTER_SELECTOR)) return true
  }
  return false
}

function computeEraserThreshold(stroke: AnnotationStroke): number {
  const width = resolveStrokeWidth(stroke.tool, stroke.sizeId)
  return ERASER_BASE_RADIUS_PX + width / 2
}

/**
 * 全屏透明圈点画布：
 * - 固定覆盖 fixed inset-0 z-[35]，支持高 DPI 缩放；
 * - 仅在开启绘制工具且无 Modal/Popover 遮挡时接管指针，其余时间全透传；
 * - 支持局部滚动容器锚定与裁剪、滚轮透传、Shift 直线、整笔橡皮擦与明暗双色。
 */
export function AnnotationCanvas(): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const rafIdRef = useRef<number>(0)
  const draftSessionRef = useRef<DraftStrokeSession | null>(null)
  const eraserSessionRef = useRef<EraserSession | null>(null)

  const panelOpen = useAnnotationStore((s) => s.panelOpen)
  const tool = useAnnotationStore((s) => s.tool)
  const visible = useAnnotationStore((s) => s.visible)
  const activeContextKey = useAnnotationStore((s) => s.activeContextKey)
  const activeStrokes = useAnnotationStore((s) => s.strokesByContext[s.activeContextKey])

  const [blockedByOverlay, setBlockedByOverlay] = useState<boolean>(
    () => hasOpenModal() || hasOpenPopover()
  )

  const renderCanvas = useCallback(() => {
    const canvas = canvasRef.current
    if (!canvas || typeof window === 'undefined') return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const dpr = window.devicePixelRatio || 1
    const viewportW = window.innerWidth
    const viewportH = window.innerHeight
    const targetW = Math.max(1, Math.round(viewportW * dpr))
    const targetH = Math.max(1, Math.round(viewportH * dpr))

    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW
      canvas.height = targetH
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, viewportW, viewportH)

    const store = useAnnotationStore.getState()
    if (!store.visible) return

    const strokes = store.strokesByContext[store.activeContextKey] ?? []
    const eraserHitIds = eraserSessionRef.current?.hitIds

    for (const stroke of strokes) {
      let anchorEl: HTMLElement | null = null
      if (stroke.anchorEl) {
        anchorEl = stroke.anchorEl.deref() ?? null
        if (!anchorEl || !anchorEl.isConnected) continue
      }

      const vpPoints = stroke.points.map((pt) => toViewportPoint(pt, anchorEl))
      const color = resolveColorHex(stroke.colorId, anchorEl)
      const baseWidth = resolveStrokeWidth(stroke.tool, stroke.sizeId)
      const isEraserHighlighted = Boolean(eraserHitIds?.has(stroke.id))

      if (anchorEl) {
        const rect = anchorEl.getBoundingClientRect()
        if (rect.width <= 0 || rect.height <= 0) continue
        ctx.save()
        ctx.beginPath()
        ctx.rect(rect.left, rect.top, rect.width, rect.height)
        ctx.clip()
        drawSmoothStroke(ctx, vpPoints, {
          tool: stroke.tool,
          color,
          baseWidth,
          isEraserHighlighted
        })
        ctx.restore()
      } else {
        drawSmoothStroke(ctx, vpPoints, {
          tool: stroke.tool,
          color,
          baseWidth,
          isEraserHighlighted
        })
      }
    }

    const draft = draftSessionRef.current
    if (draft && draft.contextKey === store.activeContextKey) {
      const anchorEl = draft.anchorEl
      if (anchorEl && !anchorEl.isConnected) return

      const rawPoints =
        draft.tool === 'line' || draft.shiftPressed
          ? [draft.startPoint, draft.points[draft.points.length - 1] ?? draft.startPoint]
          : draft.points
      const vpPoints = rawPoints.map((pt) => toViewportPoint(pt, anchorEl))
      const color = resolveColorHex(draft.colorId, anchorEl)
      const baseWidth = resolveStrokeWidth(draft.tool, draft.sizeId)

      if (anchorEl) {
        const rect = anchorEl.getBoundingClientRect()
        if (rect.width <= 0 || rect.height <= 0) return
        ctx.save()
        ctx.beginPath()
        ctx.rect(rect.left, rect.top, rect.width, rect.height)
        ctx.clip()
        drawSmoothStroke(ctx, vpPoints, {
          tool: draft.tool,
          color,
          baseWidth,
          pointerType: draft.pointerType
        })
        ctx.restore()
      } else {
        drawSmoothStroke(ctx, vpPoints, {
          tool: draft.tool,
          color,
          baseWidth,
          pointerType: draft.pointerType
        })
      }
    }
  }, [])

  const scheduleRedraw = useCallback(() => {
    if (typeof window === 'undefined') return
    if (rafIdRef.current) return
    rafIdRef.current = window.requestAnimationFrame(() => {
      rafIdRef.current = 0
      renderCanvas()
    })
  }, [renderCanvas])

  const hasActiveStrokes = (activeStrokes?.length ?? 0) > 0
  const needsRedrawObservers = panelOpen || hasActiveStrokes

  useEffect(() => {
    scheduleRedraw()
  }, [activeContextKey, activeStrokes, visible, scheduleRedraw])

  useEffect(() => {
    if (typeof document === 'undefined') return
    if (!panelOpen) {
      setBlockedByOverlay(false)
      return
    }

    const syncOverlayBlocked = (): void => {
      const nextBlocked = hasOpenModal() || hasOpenPopover()
      setBlockedByOverlay((prev) => (prev === nextBlocked ? prev : nextBlocked))
    }

    syncOverlayBlocked()

    const overlayObserver = new MutationObserver(() => {
      syncOverlayBlocked()
    })
    overlayObserver.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['open', 'aria-modal', 'popover', 'class']
    })

    document.addEventListener('toggle', syncOverlayBlocked, true)

    return () => {
      overlayObserver.disconnect()
      document.removeEventListener('toggle', syncOverlayBlocked, true)
    }
  }, [panelOpen])

  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return
    if (!needsRedrawObservers) return

    const handleShiftChange = (e: KeyboardEvent): void => {
      const draft = draftSessionRef.current
      if (!draft || e.key !== 'Shift') return
      const nextShift = e.type === 'keydown'
      if (draft.shiftPressed !== nextShift) {
        draft.shiftPressed = nextShift
        scheduleRedraw()
      }
    }

    const themeObserver = new MutationObserver(() => {
      scheduleRedraw()
    })
    themeObserver.observe(document.documentElement, {
      attributes: true,
      subtree: true,
      attributeFilter: ['data-theme', 'data-surface', 'data-theme-rev']
    })

    window.addEventListener('scroll', scheduleRedraw, { capture: true, passive: true })
    window.addEventListener('resize', scheduleRedraw, { passive: true })
    window.addEventListener('keydown', handleShiftChange)
    window.addEventListener('keyup', handleShiftChange)

    return () => {
      if (rafIdRef.current) {
        window.cancelAnimationFrame(rafIdRef.current)
        rafIdRef.current = 0
      }
      themeObserver.disconnect()
      window.removeEventListener('scroll', scheduleRedraw, { capture: true })
      window.removeEventListener('resize', scheduleRedraw)
      window.removeEventListener('keydown', handleShiftChange)
      window.removeEventListener('keyup', handleShiftChange)
    }
  }, [needsRedrawObservers, scheduleRedraw])

  // 若工具切回 cursor 或面板关闭/弹窗出现，清理未完成会话防止悬空高亮
  useEffect(() => {
    if (!panelOpen || tool === 'cursor' || blockedByOverlay) {
      if (draftSessionRef.current || eraserSessionRef.current) {
        draftSessionRef.current = null
        eraserSessionRef.current = null
        scheduleRedraw()
      }
    }
  }, [panelOpen, tool, blockedByOverlay, scheduleRedraw])

  const collectEraserHits = useCallback(
    (contextKey: string, p1: AnnotationPoint, p2: AnnotationPoint, hitIds: Set<string>): boolean => {
      const strokes = useAnnotationStore.getState().strokesByContext[contextKey] ?? []
      let added = false
      for (const stroke of strokes) {
        if (hitIds.has(stroke.id)) continue
        if (strokeHitsSegment(stroke, p1, p2, computeEraserThreshold(stroke))) {
          hitIds.add(stroke.id)
          added = true
        }
      }
      return added
    },
    []
  )

  const handlePointerDown = (e: ReactPointerEvent<HTMLCanvasElement>): void => {
    if (e.pointerType === 'mouse' && e.button !== 0) return

    const canvas = canvasRef.current
    if (!canvas) return

    const state = useAnnotationStore.getState()
    if (!state.panelOpen || state.tool === 'cursor') return
    if (hasOpenModal() || hasOpenPopover()) return
    if (isPointInsideExcludedRegion(e.clientX, e.clientY, canvas)) return

    e.currentTarget.setPointerCapture(e.pointerId)

    if (state.tool === 'eraser') {
      const pt = { x: e.clientX, y: e.clientY }
      const hitIds = new Set<string>()
      const added = collectEraserHits(state.activeContextKey, pt, pt, hitIds)
      eraserSessionRef.current = {
        pointerId: e.pointerId,
        contextKey: state.activeContextKey,
        lastPoint: pt,
        hitIds
      }
      if (added) scheduleRedraw()
      return
    }

    const anchorEl = findScrollAnchor(e.clientX, e.clientY, canvas)
    const pressure = e.pointerType === 'pen' ? e.pressure : undefined
    const startPoint = toStrokePoint(e.clientX, e.clientY, anchorEl, pressure)

    draftSessionRef.current = {
      pointerId: e.pointerId,
      contextKey: state.activeContextKey,
      tool: state.tool,
      colorId: state.colorId,
      sizeId: state.sizeId,
      pointerType: e.pointerType,
      anchorEl,
      anchorRef: anchorEl ? new WeakRef(anchorEl) : undefined,
      startPoint,
      points: [startPoint],
      shiftPressed: e.shiftKey
    }
    scheduleRedraw()
  }

  const handlePointerMove = (e: ReactPointerEvent<HTMLCanvasElement>): void => {
    const eraser = eraserSessionRef.current
    if (eraser && eraser.pointerId === e.pointerId) {
      const nextPt = { x: e.clientX, y: e.clientY }
      const added = collectEraserHits(eraser.contextKey, eraser.lastPoint, nextPt, eraser.hitIds)
      eraser.lastPoint = nextPt
      if (added) scheduleRedraw()
      return
    }

    const draft = draftSessionRef.current
    if (!draft || draft.pointerId !== e.pointerId) return

    const pressure = draft.pointerType === 'pen' ? e.pressure : undefined
    const nextPt = toStrokePoint(e.clientX, e.clientY, draft.anchorEl, pressure)
    draft.shiftPressed = e.shiftKey

    if (draft.tool === 'line') {
      draft.points = [draft.startPoint, nextPt]
      scheduleRedraw()
      return
    }

    const lastPt = draft.points[draft.points.length - 1]
    if (!lastPt || Math.hypot(nextPt.x - lastPt.x, nextPt.y - lastPt.y) >= MIN_POINT_DISTANCE_PX) {
      draft.points.push(nextPt)
      scheduleRedraw()
    } else if (draft.shiftPressed) {
      draft.points[draft.points.length - 1] = nextPt
      scheduleRedraw()
    }
  }

  const finishPointerInteraction = (
    e: ReactPointerEvent<HTMLCanvasElement>,
    cancelled: boolean
  ): void => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
    }

    const eraser = eraserSessionRef.current
    if (eraser && eraser.pointerId === e.pointerId) {
      const ids = Array.from(eraser.hitIds)
      const ctxKey = eraser.contextKey
      eraserSessionRef.current = null
      if (!cancelled && ids.length > 0) {
        useAnnotationStore.getState().eraseStrokes(ctxKey, ids)
      }
      scheduleRedraw()
      return
    }

    const draft = draftSessionRef.current
    if (!draft || draft.pointerId !== e.pointerId) return

    draftSessionRef.current = null

    if (cancelled) {
      scheduleRedraw()
      return
    }

    const pressure = draft.pointerType === 'pen' ? e.pressure : undefined
    const endPt = toStrokePoint(e.clientX, e.clientY, draft.anchorEl, pressure)
    const isLineMode = draft.tool === 'line' || draft.shiftPressed || e.shiftKey

    let finalPoints: AnnotationPoint[]
    if (isLineMode) {
      const dist = Math.hypot(endPt.x - draft.startPoint.x, endPt.y - draft.startPoint.y)
      finalPoints = dist >= MIN_POINT_DISTANCE_PX ? [draft.startPoint, endPt] : [draft.startPoint]
    } else {
      finalPoints = draft.points.length > 0 ? draft.points : [draft.startPoint]
    }

    useAnnotationStore.getState().addStroke(draft.contextKey, {
      id: generateStrokeId(),
      tool: draft.tool,
      colorId: draft.colorId,
      sizeId: draft.sizeId,
      points: finalPoints,
      anchorEl: draft.anchorRef
    })
    scheduleRedraw()
  }

  const handleWheel = (e: ReactWheelEvent<HTMLCanvasElement>): void => {
    const target = findWheelScrollTarget(
      e.clientX,
      e.clientY,
      e.deltaX,
      e.deltaY,
      canvasRef.current
    )
    if (target) {
      target.scrollBy({ left: e.deltaX, top: e.deltaY })
    } else if (typeof window !== 'undefined') {
      window.scrollBy({ left: e.deltaX, top: e.deltaY })
    }
    scheduleRedraw()
  }

  const isDrawingActive = panelOpen && tool !== 'cursor'
  const canInteract = isDrawingActive && !blockedByOverlay

  return (
    <canvas
      ref={canvasRef}
      data-annotation-canvas="true"
      aria-hidden="true"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={(e) => finishPointerInteraction(e, false)}
      onPointerCancel={(e) => finishPointerInteraction(e, true)}
      onWheel={handleWheel}
      className={
        canInteract
          ? 'pointer-events-auto fixed inset-0 z-[35] h-full w-full touch-none select-none cursor-crosshair'
          : 'pointer-events-none fixed inset-0 z-[35] h-full w-full select-none'
      }
    />
  )
}
