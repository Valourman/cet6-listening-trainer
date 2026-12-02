import type { AnnotationPoint, AnnotationStroke } from '../stores/annotation.store'

export interface DrawStrokeOptions {
  tool: 'pen' | 'highlighter' | 'line'
  color: string
  baseWidth: number
  pointerType?: string
  isEraserHighlighted?: boolean
}

function shouldSkipHitElement(el: Element, ignoreEl?: Element | null): boolean {
  if (ignoreEl && (el === ignoreEl || ignoreEl.contains(el))) return true
  if (el.closest('[data-annotation-toolbar]')) return true
  if (el.closest('[data-annotation-canvas]')) return true
  return false
}

export function isScrollableContainer(el: HTMLElement): boolean {
  if (typeof window === 'undefined') return false
  const style = window.getComputedStyle(el)
  const canScrollY =
    (style.overflowY === 'auto' || style.overflowY === 'scroll') &&
    el.scrollHeight > el.clientHeight + 2
  const canScrollX =
    (style.overflowX === 'auto' || style.overflowX === 'scroll') &&
    el.scrollWidth > el.clientWidth + 2

  if (!canScrollY && !canScrollX) return false

  if (el === document.body || el === document.documentElement) {
    return el.scrollTop > 0 || el.scrollLeft > 0
  }

  return true
}

/**
 * 从光标坐标向下穿透忽略节点，查找最近的可滚动容器，用于绑定局部滚动锚点。
 */
export function findScrollAnchor(
  clientX: number,
  clientY: number,
  ignoreEl?: Element | null
): HTMLElement | null {
  if (typeof document === 'undefined') return null
  const stack = document.elementsFromPoint(clientX, clientY)
  for (const el of stack) {
    if (shouldSkipHitElement(el, ignoreEl)) continue
    if (!(el instanceof HTMLElement)) continue
    if (isScrollableContainer(el)) {
      return el
    }
  }
  return null
}

/**
 * 查找用于滚轮透传的最佳可滚动容器：优先命中仍可沿本次滚轮方向继续滚动的内层容器。
 */
export function findWheelScrollTarget(
  clientX: number,
  clientY: number,
  deltaX: number,
  deltaY: number,
  ignoreEl?: Element | null
): HTMLElement | null {
  if (typeof document === 'undefined' || typeof window === 'undefined') return null
  const stack = document.elementsFromPoint(clientX, clientY)
  let fallback: HTMLElement | null = null

  for (const el of stack) {
    if (shouldSkipHitElement(el, ignoreEl)) continue
    if (!(el instanceof HTMLElement)) continue
    if (!isScrollableContainer(el)) continue

    if (!fallback) {
      fallback = el
    }

    const style = window.getComputedStyle(el)
    const allowY = style.overflowY === 'auto' || style.overflowY === 'scroll'
    const allowX = style.overflowX === 'auto' || style.overflowX === 'scroll'

    const canAdvanceY =
      allowY &&
      deltaY !== 0 &&
      (deltaY > 0
        ? el.scrollTop + el.clientHeight < el.scrollHeight - 1
        : el.scrollTop > 1)

    const canAdvanceX =
      allowX &&
      deltaX !== 0 &&
      (deltaX > 0
        ? el.scrollLeft + el.clientWidth < el.scrollWidth - 1
        : el.scrollLeft > 1)

    if (canAdvanceY || canAdvanceX) {
      return el
    }
  }

  return fallback
}

/** 将视口坐标转换为锚点容器内容区坐标；无锚点时保持视口坐标。 */
export function toStrokePoint(
  clientX: number,
  clientY: number,
  anchorEl?: HTMLElement | null,
  pressure?: number
): AnnotationPoint {
  if (anchorEl && anchorEl.isConnected) {
    const rect = anchorEl.getBoundingClientRect()
    const pt: AnnotationPoint = {
      x: clientX - rect.left + anchorEl.scrollLeft,
      y: clientY - rect.top + anchorEl.scrollTop
    }
    if (pressure !== undefined) pt.pressure = pressure
    return pt
  }
  const pt: AnnotationPoint = { x: clientX, y: clientY }
  if (pressure !== undefined) pt.pressure = pressure
  return pt
}

/** 将存储坐标还原为当前帧视口坐标。 */
export function toViewportPoint(
  pt: AnnotationPoint,
  anchorEl?: HTMLElement | null
): AnnotationPoint {
  if (anchorEl && anchorEl.isConnected) {
    const rect = anchorEl.getBoundingClientRect()
    const vp: AnnotationPoint = {
      x: pt.x - anchorEl.scrollLeft + rect.left,
      y: pt.y - anchorEl.scrollTop + rect.top
    }
    if (pt.pressure !== undefined) vp.pressure = pt.pressure
    return vp
  }
  return pt.pressure !== undefined
    ? { x: pt.x, y: pt.y, pressure: pt.pressure }
    : { x: pt.x, y: pt.y }
}

interface XY {
  x: number
  y: number
}

function pointToSegmentDistance(p: XY, a: XY, b: XY): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const lenSq = dx * dx + dy * dy
  if (lenSq <= 1e-8) {
    return Math.hypot(p.x - a.x, p.y - a.y)
  }
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq))
  const projX = a.x + t * dx
  const projY = a.y + t * dy
  return Math.hypot(p.x - projX, p.y - projY)
}

function cross(o: XY, a: XY, b: XY): number {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x)
}

function onSegment(p: XY, a: XY, b: XY): boolean {
  return (
    p.x >= Math.min(a.x, b.x) - 1e-6 &&
    p.x <= Math.max(a.x, b.x) + 1e-6 &&
    p.y >= Math.min(a.y, b.y) - 1e-6 &&
    p.y <= Math.max(a.y, b.y) + 1e-6
  )
}

function segmentsIntersect(a1: XY, a2: XY, b1: XY, b2: XY): boolean {
  const d1 = cross(b1, b2, a1)
  const d2 = cross(b1, b2, a2)
  const d3 = cross(a1, a2, b1)
  const d4 = cross(a1, a2, b2)

  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) {
    return true
  }
  if (Math.abs(d1) <= 1e-6 && onSegment(a1, b1, b2)) return true
  if (Math.abs(d2) <= 1e-6 && onSegment(a2, b1, b2)) return true
  if (Math.abs(d3) <= 1e-6 && onSegment(b1, a1, a2)) return true
  if (Math.abs(d4) <= 1e-6 && onSegment(b2, a1, a2)) return true
  return false
}

function segmentToSegmentDistance(a1: XY, a2: XY, b1: XY, b2: XY): number {
  if (segmentsIntersect(a1, a2, b1, b2)) return 0
  return Math.min(
    pointToSegmentDistance(a1, b1, b2),
    pointToSegmentDistance(a2, b1, b2),
    pointToSegmentDistance(b1, a1, a2),
    pointToSegmentDistance(b2, a1, a2)
  )
}

/** 视口坐标系下判断橡皮擦拖拽线段是否命中整条笔画。 */
export function strokeHitsSegment(
  stroke: AnnotationStroke,
  p1: XY,
  p2: XY,
  threshold: number
): boolean {
  if (stroke.points.length === 0) return false

  const anchorEl = stroke.anchorEl?.deref() ?? null
  if (stroke.anchorEl && (!anchorEl || !anchorEl.isConnected)) {
    return false
  }

  const vpPoints = stroke.points.map((pt) => toViewportPoint(pt, anchorEl))
  if (vpPoints.length === 1) {
    return pointToSegmentDistance(vpPoints[0], p1, p2) <= threshold
  }

  for (let i = 0; i < vpPoints.length - 1; i++) {
    if (segmentToSegmentDistance(vpPoints[i], vpPoints[i + 1], p1, p2) <= threshold) {
      return true
    }
  }
  return false
}

function getPressureAdjustedWidth(baseWidth: number, pressure?: number): number {
  if (pressure === undefined || !Number.isFinite(pressure)) return baseWidth
  const clamped = Math.max(0.15, Math.min(1, pressure))
  return baseWidth * (0.65 + 0.7 * clamped)
}

/**
 * 绘制平滑笔迹：
 * - line：起止直线
 * - highlighter：globalAlpha=0.30 单次路径描边防止重叠色斑
 * - pen：二次贝塞尔中点平滑，并在手写笔压感存在时微调线宽
 */
export function drawSmoothStroke(
  ctx: CanvasRenderingContext2D,
  points: readonly AnnotationPoint[],
  options: DrawStrokeOptions
): void {
  if (points.length === 0) return

  ctx.save()
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.strokeStyle = options.color
  ctx.fillStyle = options.color

  const baseAlpha = options.tool === 'highlighter' ? 0.3 : 1
  ctx.globalAlpha = options.isEraserHighlighted ? baseAlpha * 0.38 : baseAlpha

  if (points.length === 1) {
    const r =
      (options.pointerType === 'pen' && options.tool === 'pen'
        ? getPressureAdjustedWidth(options.baseWidth, points[0].pressure)
        : options.baseWidth) / 2
    ctx.beginPath()
    ctx.arc(points[0].x, points[0].y, r, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
    return
  }

  if (options.tool === 'line') {
    const first = points[0]
    const last = points[points.length - 1]
    ctx.lineWidth = options.baseWidth
    ctx.beginPath()
    ctx.moveTo(first.x, first.y)
    ctx.lineTo(last.x, last.y)
    ctx.stroke()
    ctx.restore()
    return
  }

  const usePenPressure =
    options.tool === 'pen' &&
    (options.pointerType === 'pen' ||
      (options.pointerType === undefined && points.some((pt) => pt.pressure !== undefined)))

  if (points.length === 2) {
    const w = usePenPressure
      ? getPressureAdjustedWidth(
          options.baseWidth,
          points[0].pressure !== undefined && points[1].pressure !== undefined
            ? (points[0].pressure + points[1].pressure) / 2
            : (points[0].pressure ?? points[1].pressure)
        )
      : options.baseWidth
    ctx.lineWidth = w
    ctx.beginPath()
    ctx.moveTo(points[0].x, points[0].y)
    ctx.lineTo(points[1].x, points[1].y)
    ctx.stroke()
    ctx.restore()
    return
  }

  if (usePenPressure) {
    const firstMidX = (points[0].x + points[1].x) / 2
    const firstMidY = (points[0].y + points[1].y) / 2
    ctx.lineWidth = getPressureAdjustedWidth(options.baseWidth, points[0].pressure)
    ctx.beginPath()
    ctx.moveTo(points[0].x, points[0].y)
    ctx.lineTo(firstMidX, firstMidY)
    ctx.stroke()

    let prevMidX = firstMidX
    let prevMidY = firstMidY
    for (let i = 1; i < points.length - 1; i++) {
      const midX = (points[i].x + points[i + 1].x) / 2
      const midY = (points[i].y + points[i + 1].y) / 2
      ctx.lineWidth = getPressureAdjustedWidth(options.baseWidth, points[i].pressure)
      ctx.beginPath()
      ctx.moveTo(prevMidX, prevMidY)
      ctx.quadraticCurveTo(points[i].x, points[i].y, midX, midY)
      ctx.stroke()
      prevMidX = midX
      prevMidY = midY
    }

    const last = points[points.length - 1]
    ctx.lineWidth = getPressureAdjustedWidth(options.baseWidth, last.pressure)
    ctx.beginPath()
    ctx.moveTo(prevMidX, prevMidY)
    ctx.lineTo(last.x, last.y)
    ctx.stroke()
    ctx.restore()
    return
  }

  ctx.lineWidth = options.baseWidth
  ctx.beginPath()
  ctx.moveTo(points[0].x, points[0].y)
  const firstMidX = (points[0].x + points[1].x) / 2
  const firstMidY = (points[0].y + points[1].y) / 2
  ctx.lineTo(firstMidX, firstMidY)

  for (let i = 1; i < points.length - 1; i++) {
    const midX = (points[i].x + points[i + 1].x) / 2
    const midY = (points[i].y + points[i + 1].y) / 2
    ctx.quadraticCurveTo(points[i].x, points[i].y, midX, midY)
  }

  const last = points[points.length - 1]
  ctx.lineTo(last.x, last.y)
  ctx.stroke()
  ctx.restore()
}
