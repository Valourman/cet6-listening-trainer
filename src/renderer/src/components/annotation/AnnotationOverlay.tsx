import { useEffect } from 'react'
import {
  hasOpenModal,
  hasOpenPopover,
  isImeComposing,
  isShortcutRecording,
  isTextInputTarget,
  matchesShortcut,
  type ShortcutActionId
} from '../../lib/shortcuts'
import { useAnnotationStore, type AnnotationTool } from '../../stores/annotation.store'
import { useSettingsStore } from '../../stores/settings.store'
import { AnnotationCanvas } from './AnnotationCanvas'
import { AnnotationToolbar } from './AnnotationToolbar'

const TOOL_SHORTCUT_ACTIONS: ReadonlyArray<{
  actionId: ShortcutActionId
  tool: AnnotationTool
}> = [
  { actionId: 'annotation.toolCursor', tool: 'cursor' },
  { actionId: 'annotation.toolHighlighter', tool: 'highlighter' },
  { actionId: 'annotation.toolLine', tool: 'line' },
  { actionId: 'annotation.toolEraser', tool: 'eraser' }
]

/** 全局做题圈点覆盖层：组合渲染透明画布、浮动工具条与统一快捷键 */
export function AnnotationOverlay(): React.JSX.Element {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (isShortcutRecording()) return
      if (isImeComposing(event)) return

      const custom = useSettingsStore.getState().customShortcuts

      // 随时开关圈点工具条（模考锁定态也可用）
      if (matchesShortcut(event, 'annotation.toggle', custom)) {
        if (hasOpenModal() || isTextInputTarget(event.target)) return
        event.preventDefault()
        event.stopImmediatePropagation()
        useAnnotationStore.getState().togglePanel()
        return
      }

      const state = useAnnotationStore.getState()
      if (!state.panelOpen) return
      if (hasOpenModal() || hasOpenPopover()) return
      if (isTextInputTarget(event.target)) return

      // 撤销
      if (matchesShortcut(event, 'annotation.undo', custom)) {
        event.preventDefault()
        event.stopImmediatePropagation()
        state.undo()
        return
      }

      // 重做
      if (matchesShortcut(event, 'annotation.redo', custom)) {
        event.preventDefault()
        event.stopImmediatePropagation()
        state.redo()
        return
      }

      // Esc：绘制/擦除态退回指针做题，不抢占 PlayerPage 在 cursor 态下的 A-B 清除
      if (
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        !event.shiftKey &&
        event.key === 'Escape'
      ) {
        if (state.tool !== 'cursor') {
          event.preventDefault()
          event.stopImmediatePropagation()
          state.setTool('cursor')
        }
        return
      }

      // 切换工具；若当前已是该绘制工具则切回 cursor，若已在 cursor 再按 V 则回到 lastDrawTool
      for (const item of TOOL_SHORTCUT_ACTIONS) {
        if (matchesShortcut(event, item.actionId, custom)) {
          event.preventDefault()
          event.stopImmediatePropagation()
          const nextTool =
            item.tool === 'cursor'
              ? state.tool === 'cursor'
                ? state.lastDrawTool
                : 'cursor'
              : state.tool === item.tool
                ? 'cursor'
                : item.tool
          state.setTool(nextTool)
          return
        }
      }
    }

    // 捕获阶段监听，确保非 cursor 态按下 Esc 时先于 PlayerPage 等冒泡监听拦截
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [])

  return (
    <>
      <AnnotationCanvas />
      <AnnotationToolbar />
    </>
  )
}
