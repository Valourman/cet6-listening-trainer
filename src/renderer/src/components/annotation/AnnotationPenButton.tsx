import { useShallow } from 'zustand/react/shallow'
import { cn } from '../../lib/cn'
import { getEffectiveShortcutLabel } from '../../lib/shortcuts'
import { useAnnotationStore } from '../../stores/annotation.store'
import { useSettingsStore } from '../../stores/settings.store'
import { Button, PenLineIcon, Tooltip } from '../ui'

export interface AnnotationPenButtonProps {
  /** 紧凑模式（用于精听页、模考考场顶栏，仅显示图标与状态点） */
  compact?: boolean
  className?: string
}

/** 顶栏做题圈点笔开关按钮 */
export function AnnotationPenButton({
  compact = false,
  className
}: AnnotationPenButtonProps): React.JSX.Element {
  const { panelOpen, tool, activeContextKey, strokesByContext, togglePanel } = useAnnotationStore(
    useShallow((s) => ({
      panelOpen: s.panelOpen,
      tool: s.tool,
      activeContextKey: s.activeContextKey,
      strokesByContext: s.strokesByContext,
      togglePanel: s.togglePanel
    }))
  )
  const customShortcuts = useSettingsStore((s) => s.customShortcuts)
  const toggleKeyLabel = getEffectiveShortcutLabel('annotation.toggle', customShortcuts, '')
  const penLabel = toggleKeyLabel ? `做题圈点笔 (${toggleKeyLabel})` : '做题圈点笔'

  const strokeCount = strokesByContext[activeContextKey]?.length ?? 0
  const hasStrokes = strokeCount > 0

  const ariaLabel = hasStrokes
    ? `${penLabel}，当前页已有 ${strokeCount} 笔`
    : penLabel

  const triggerText = panelOpen
    ? tool === 'cursor'
      ? '圈点 · 指针'
      : '圈点中'
    : hasStrokes
      ? `圈点 · ${strokeCount}`
      : '圈点'

  return (
    <Tooltip content={penLabel} placement="bottom">
      {(tipProps) => (
        <Button
          {...tipProps}
          variant="outline"
          size="sm"
          aria-label={ariaLabel}
          aria-pressed={panelOpen}
          data-tool={tool}
          onClick={togglePanel}
          leftIcon={
            <PenLineIcon
              size="sm"
              className={cn(
                'transition-colors duration-150',
                panelOpen ? 'text-accent' : 'text-ink-2 group-hover:text-accent'
              )}
            />
          }
          className={cn(
            'group app-no-drag min-h-8 cursor-pointer',
            compact ? 'px-2' : 'px-2.5',
            panelOpen
              ? 'border-accent/55 bg-accent-soft text-accent shadow-sm hover:border-accent/70 hover:bg-accent-soft hover:text-accent'
              : 'border-line-strong/55 bg-surface-sunken/70 text-ink shadow-sm hover:border-accent/50 hover:bg-accent-soft/75 hover:text-accent hover:shadow-sm active:border-accent/65 active:bg-accent-soft active:text-accent active:shadow-[inset_0_1px_2px_oklch(0_0_0/0.12)]',
            className
          )}
        >
          {!compact && (
            <span className="hidden min-[1140px]:inline">{triggerText}</span>
          )}
          {!panelOpen && hasStrokes && (
            <span
              aria-hidden="true"
              className={cn(
                'h-1.5 w-1.5 rounded-pill bg-accent/75',
                !compact && 'min-[1140px]:hidden'
              )}
            />
          )}
        </Button>
      )}
    </Tooltip>
  )
}
