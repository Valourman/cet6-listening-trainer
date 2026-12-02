import { useEffect, useRef, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { cn } from '../../lib/cn'
import { getEffectiveShortcutLabel, type ShortcutActionId } from '../../lib/shortcuts'
import { useSettingsStore } from '../../stores/settings.store'
import {
  ANNOTATION_COLORS,
  ANNOTATION_SIZES,
  useAnnotationStore,
  type AnnotationSizeId,
  type AnnotationTool
} from '../../stores/annotation.store'
import {
  CloseIcon,
  CursorArrowIcon,
  EraserIcon,
  EyeIcon,
  EyeOffIcon,
  GripVerticalIcon,
  HighlighterIcon,
  IconButton,
  PenLineIcon,
  RedoIcon,
  SlashLineIcon,
  TrashIcon,
  UndoIcon,
  toast
} from '../ui'

const SAFE_MARGIN = 12

interface ToolbarPosition {
  x: number
  y: number
}

interface DragOrigin {
  pointerId: number
  startX: number
  startY: number
  originX: number
  originY: number
  width: number
  height: number
}

const TOOL_OPTIONS: ReadonlyArray<{
  id: AnnotationTool
  baseLabel: string
  actionId?: ShortcutActionId
  renderIcon: () => React.JSX.Element
}> = [
  {
    id: 'cursor',
    baseLabel: '指针做题',
    actionId: 'annotation.toolCursor',
    renderIcon: () => <CursorArrowIcon size="sm" />
  },
  { id: 'pen', baseLabel: '圈点笔', renderIcon: () => <PenLineIcon size="sm" /> },
  {
    id: 'highlighter',
    baseLabel: '荧光笔',
    actionId: 'annotation.toolHighlighter',
    renderIcon: () => <HighlighterIcon size="sm" />
  },
  {
    id: 'line',
    baseLabel: '直线',
    actionId: 'annotation.toolLine',
    renderIcon: () => <SlashLineIcon size="sm" />
  },
  {
    id: 'eraser',
    baseLabel: '整笔橡皮擦',
    actionId: 'annotation.toolEraser',
    renderIcon: () => <EraserIcon size="sm" />
  }
]

const SIZE_DOT_CLASS: Record<AnnotationSizeId, string> = {
  sm: 'h-1.5 w-1.5',
  md: 'h-2.5 w-2.5',
  lg: 'h-3.5 w-3.5'
}

function clampToolbarPosition(
  x: number,
  y: number,
  width: number,
  height: number
): ToolbarPosition {
  if (typeof window === 'undefined') return { x, y }
  const maxX = Math.max(SAFE_MARGIN, window.innerWidth - width - SAFE_MARGIN)
  const maxY = Math.max(SAFE_MARGIN, window.innerHeight - height - SAFE_MARGIN)
  return {
    x: Math.min(maxX, Math.max(SAFE_MARGIN, x)),
    y: Math.min(maxY, Math.max(SAFE_MARGIN, y))
  }
}

/** 浮动做题圈点工具条：默认底部居中，支持拖拽重定位与视口安全边距钳制 */
export function AnnotationToolbar(): React.JSX.Element | null {
  const {
    panelOpen,
    tool,
    colorId,
    sizeId,
    visible,
    activeContextKey,
    strokesByContext,
    undoStackByContext,
    redoStackByContext,
    setTool,
    setColorId,
    setSizeId,
    toggleVisible,
    undo,
    redo,
    clearContext,
    closePanel
  } = useAnnotationStore(
    useShallow((s) => ({
      panelOpen: s.panelOpen,
      tool: s.tool,
      colorId: s.colorId,
      sizeId: s.sizeId,
      visible: s.visible,
      activeContextKey: s.activeContextKey,
      strokesByContext: s.strokesByContext,
      undoStackByContext: s.undoStackByContext,
      redoStackByContext: s.redoStackByContext,
      setTool: s.setTool,
      setColorId: s.setColorId,
      setSizeId: s.setSizeId,
      toggleVisible: s.toggleVisible,
      undo: s.undo,
      redo: s.redo,
      clearContext: s.clearContext,
      closePanel: s.closePanel
    }))
  )

  const toolbarRef = useRef<HTMLDivElement | null>(null)
  const dragRef = useRef<DragOrigin | null>(null)
  const [position, setPosition] = useState<ToolbarPosition | null>(null)
  const [dragging, setDragging] = useState(false)
  const customShortcuts = useSettingsStore((s) => s.customShortcuts)

  const [surfaceState, setSurfaceState] = useState<{ isStudio: boolean; isDark: boolean }>(() => {
    if (typeof document === 'undefined') return { isStudio: false, isDark: false }
    const isStudio = Boolean(
      document.querySelector('[data-surface="studio"]:not([data-annotation-toolbar])')
    )
    const isDark = isStudio || document.documentElement.dataset.theme === 'dark'
    return { isStudio, isDark }
  })

  useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return

    let rafId = 0
    const syncSurface = (): void => {
      const isStudio = Boolean(
        document.querySelector('[data-surface="studio"]:not([data-annotation-toolbar])')
      )
      const isDark = isStudio || document.documentElement.dataset.theme === 'dark'
      setSurfaceState((prev) =>
        prev.isStudio === isStudio && prev.isDark === isDark ? prev : { isStudio, isDark }
      )
    }

    syncSurface()

    const observer = new MutationObserver(() => {
      if (rafId) cancelAnimationFrame(rafId)
      rafId = requestAnimationFrame(() => {
        rafId = 0
        syncSurface()
      })
    })
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['data-surface', 'data-theme', 'data-theme-rev']
    })

    return () => {
      if (rafId) cancelAnimationFrame(rafId)
      observer.disconnect()
    }
  }, [panelOpen])

  const isStudioSurface = surfaceState.isStudio
  const isDarkTheme = surfaceState.isDark

  const hasDraggedPosition = position !== null
  useEffect(() => {
    if (!panelOpen || !hasDraggedPosition) return

    const handleResize = (): void => {
      const el = toolbarRef.current
      if (!el) return
      const rect = el.getBoundingClientRect()
      setPosition((prev) => {
        if (!prev) return prev
        const next = clampToolbarPosition(prev.x, prev.y, rect.width, rect.height)
        if (next.x === prev.x && next.y === prev.y) return prev
        return next
      })
    }

    window.addEventListener('resize', handleResize)
    return () => window.removeEventListener('resize', handleResize)
  }, [panelOpen, hasDraggedPosition])

  if (!panelOpen) return null

  const strokeCount = strokesByContext[activeContextKey]?.length ?? 0
  const canUndo = (undoStackByContext[activeContextKey]?.length ?? 0) > 0
  const canRedo = (redoStackByContext[activeContextKey]?.length ?? 0) > 0
  const isDrawMode = tool === 'pen' || tool === 'highlighter' || tool === 'line'
  const showHintBelow = position !== null && position.y < 52

  const handleGripPointerDown = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0) return
    const toolbarEl = toolbarRef.current
    if (!toolbarEl) return
    e.preventDefault()
    e.stopPropagation()

    const rect = toolbarEl.getBoundingClientRect()
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: rect.left,
      originY: rect.top,
      width: rect.width,
      height: rect.height
    }
    setDragging(true)
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  const handleGripPointerMove = (e: React.PointerEvent<HTMLDivElement>): void => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== e.pointerId) return
    const nextX = drag.originX + (e.clientX - drag.startX)
    const nextY = drag.originY + (e.clientY - drag.startY)
    setPosition(clampToolbarPosition(nextX, nextY, drag.width, drag.height))
  }

  const endDrag = (e: React.PointerEvent<HTMLDivElement>): void => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== e.pointerId) return
    dragRef.current = null
    setDragging(false)
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
    }
  }

  const undoKeyLabel = getEffectiveShortcutLabel('annotation.undo', customShortcuts, '')
  const redoKeyLabel = getEffectiveShortcutLabel('annotation.redo', customShortcuts, '')
  const toggleKeyLabel = getEffectiveShortcutLabel('annotation.toggle', customShortcuts, '')

  const withShortcutLabel = (base: string, actionId?: ShortcutActionId): string => {
    if (!actionId) return base
    const keyLabel = getEffectiveShortcutLabel(actionId, customShortcuts, '')
    return keyLabel ? `${base} (${keyLabel})` : base
  }

  const handleClear = (): void => {
    if (strokeCount === 0) return
    clearContext(activeContextKey)
    toast.info(
      undoKeyLabel
        ? `已清空当前页圈点，可按 ${undoKeyLabel} 撤销`
        : '已清空当前页圈点，可点击撤销按钮恢复'
    )
  }

  return (
    <div
      ref={toolbarRef}
      data-annotation-toolbar="true"
      data-surface={isStudioSurface ? 'studio' : undefined}
      role="toolbar"
      aria-label="做题圈点画笔工具条"
      style={{
        ...(position !== null ? { left: position.x, top: position.y } : {}),
        ...(isStudioSurface ? { backgroundColor: 'transparent' } : {})
      }}
      className={cn(
        'fixed z-[45] select-none',
        position === null && 'bottom-5 left-1/2 -translate-x-1/2'
      )}
    >
      {isDrawMode && (
        <div
          aria-hidden="true"
          className={cn(
            'pointer-events-none absolute left-1/2 -translate-x-1/2 whitespace-nowrap',
            'rounded-pill border border-line-strong/60 bg-surface/90 px-2.5 py-0.5 text-micro text-ink-3 shadow-sm backdrop-blur-sm',
            showHintBelow ? 'top-full mt-2' : 'bottom-full mb-2'
          )}
        >
          按住 Shift 画直线 · 滚轮照常翻页
        </div>
      )}

      <div className="flex items-center gap-1 rounded-pill border border-line-strong/70 bg-surface/95 px-2 py-1.5 shadow-lg backdrop-blur-md">
        {/* 拖拽抓手 */}
        <div
          role="presentation"
          title="按住拖拽移动工具条 · 双击复位"
          onDoubleClick={() => setPosition(null)}
          onPointerDown={handleGripPointerDown}
          onPointerMove={handleGripPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          className={cn(
            'flex h-7 w-5 shrink-0 touch-none items-center justify-center rounded-ctl text-ink-3 transition-colors hover:bg-surface-sunken hover:text-ink',
            dragging ? 'cursor-grabbing text-ink' : 'cursor-grab'
          )}
        >
          <GripVerticalIcon size="xs" />
        </div>

        {/* 5 个工具切换 */}
        <div className="flex items-center gap-0.5" role="group" aria-label="画笔工具">
          {TOOL_OPTIONS.map((item) => (
            <IconButton
              key={item.id}
              label={withShortcutLabel(item.baseLabel, item.actionId)}
              size="sm"
              active={tool === item.id}
              onClick={() => setTool(item.id)}
              className="rounded-pill"
            >
              {item.renderIcon()}
            </IconButton>
          ))}
        </div>

        <div aria-hidden="true" className="mx-0.5 h-5 w-px shrink-0 bg-line-strong/60" />

        {/* 5 个墨色圆点 */}
        <div className="flex items-center gap-1 px-0.5" role="group" aria-label="墨色选择">
          {ANNOTATION_COLORS.map((preset) => {
            const hex = isDarkTheme ? preset.darkHex : preset.lightHex
            const selected = colorId === preset.id
            return (
              <button
                key={preset.id}
                type="button"
                title={`墨色：${preset.label}`}
                aria-label={`墨色：${preset.label}`}
                aria-pressed={selected}
                onClick={() => setColorId(preset.id)}
                className={cn(
                  'inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-full motion-safe:transition-transform motion-safe:duration-150 motion-safe:hover:scale-110 motion-safe:active:scale-95',
                  selected && 'bg-surface-sunken ring-2 ring-accent ring-offset-1 ring-offset-surface'
                )}
              >
                <span
                  aria-hidden="true"
                  className="h-3.5 w-3.5 rounded-full border border-line-strong/60 shadow-xs"
                  style={{ backgroundColor: hex }}
                />
              </button>
            )
          })}
        </div>

        {/* 3 档粗细按钮 */}
        <div className="flex items-center gap-0.5 pl-0.5" role="group" aria-label="笔迹粗细">
          {ANNOTATION_SIZES.map((preset) => {
            const selected = sizeId === preset.id
            return (
              <IconButton
                key={preset.id}
                label={`粗细：${preset.label}`}
                size="sm"
                active={selected}
                onClick={() => setSizeId(preset.id)}
                className="rounded-pill"
              >
                <span
                  aria-hidden="true"
                  className={cn('rounded-full bg-current', SIZE_DOT_CLASS[preset.id])}
                />
              </IconButton>
            )
          })}
        </div>

        <div aria-hidden="true" className="mx-0.5 h-5 w-px shrink-0 bg-line-strong/60" />

        {/* 历史与显隐/清空/收起操作 */}
        <div className="flex items-center gap-0.5" role="group" aria-label="画布操作">
          <IconButton
            label={undoKeyLabel ? `撤销 (${undoKeyLabel})` : '撤销'}
            size="sm"
            disabled={!canUndo}
            onClick={() => undo()}
            className="rounded-pill"
          >
            <UndoIcon size="sm" />
          </IconButton>

          <IconButton
            label={redoKeyLabel ? `重做 (${redoKeyLabel})` : '重做'}
            size="sm"
            disabled={!canRedo}
            onClick={() => redo()}
            className="rounded-pill"
          >
            <RedoIcon size="sm" />
          </IconButton>

          <IconButton
            label={visible ? '隐藏当前笔迹' : '显示当前笔迹'}
            size="sm"
            active={!visible}
            onClick={toggleVisible}
            className="rounded-pill"
          >
            {visible ? <EyeIcon size="sm" /> : <EyeOffIcon size="sm" />}
          </IconButton>

          <IconButton
            label="清空当前页圈点"
            size="sm"
            disabled={strokeCount === 0}
            onClick={handleClear}
            className="rounded-pill hover:border-bad/45 hover:bg-bad-soft/80 hover:text-bad"
          >
            <TrashIcon size="sm" />
          </IconButton>

          <IconButton
            label={toggleKeyLabel ? `收起圈点工具条 (${toggleKeyLabel})` : '收起圈点工具条'}
            size="sm"
            onClick={closePanel}
            className="rounded-pill"
          >
            <CloseIcon size="sm" />
          </IconButton>
        </div>
      </div>
    </div>
  )
}
