import { Fragment } from 'react'
import {
  FIXED_SHORTCUT_ENTRIES,
  SHORTCUT_ACTIONS,
  SHORTCUT_GROUP_METAS,
  getEffectiveShortcutParts,
  isShortcutCustomized
} from '../../lib/shortcuts'
import { useSettingsStore } from '../../stores/settings.store'
import { Button, Dialog, Kbd, SectionLabel } from '../ui'

export interface ShortcutsHelpDialogProps {
  open: boolean
  onClose: () => void
  onCustomizeShortcuts?: () => void
}

/** 全局快捷键帮助浮层：基于原生 <Dialog> 分组实时列出全部生效绑定 */
export function ShortcutsHelpDialog({
  open,
  onClose,
  onCustomizeShortcuts
}: ShortcutsHelpDialogProps): React.JSX.Element {
  const customShortcuts = useSettingsStore((s) => s.customShortcuts)

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      title="键盘快捷键指南"
      description="所有全局快捷键在输入框聚焦或输入法组词时自动暂停，模考模式中锁定跨页跳转。"
      bodyClassName="max-h-[75vh] py-4"
      footer={
        onCustomizeShortcuts ? (
          <div className="flex w-full items-center justify-between gap-2">
            <Button variant="outline" size="sm" onClick={onCustomizeShortcuts}>
              自定义快捷键
            </Button>
            <Button variant="primary" size="sm" onClick={onClose}>
              知道了
            </Button>
          </div>
        ) : (
          <Button variant="primary" size="sm" onClick={onClose}>
            知道了
          </Button>
        )
      }
    >
      <div className="grid grid-cols-1 gap-x-5 gap-y-3 md:grid-cols-2">
        {SHORTCUT_GROUP_METAS.map((group) => {
          const actions = SHORTCUT_ACTIONS.filter((a) => a.group === group.id)
          const fixedItems = FIXED_SHORTCUT_ENTRIES.filter((f) => f.group === group.id)

          return (
            <section key={group.id} className="space-y-1">
              <SectionLabel ruled className="mb-1.5 pb-1">
                {group.title}
              </SectionLabel>
              <ul className="space-y-1">
                {actions.map((action) => {
                  const parts = getEffectiveShortcutParts(action.id, customShortcuts)
                  const customized = isShortcutCustomized(action.id, customShortcuts)
                  return (
                    <li
                      key={action.id}
                      className="flex items-center justify-between gap-2.5 rounded-ctl border border-line bg-surface-sunken/50 px-2.5 py-1"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="text-fine font-medium text-ink">{action.label}</p>
                          {customized && (
                            <span className="rounded-pill border border-accent/30 bg-accent-soft px-1.5 py-0 text-micro font-medium text-accent">
                              已改
                            </span>
                          )}
                        </div>
                        {action.note && <p className="text-caption text-ink-3">{action.note}</p>}
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        {parts.length === 0 ? (
                          <span className="rounded-xs border border-line bg-surface px-1.5 py-0.5 text-micro text-ink-3">
                            已禁用
                          </span>
                        ) : (
                          parts.map((keyLabel, idx) => (
                            <Fragment key={`${keyLabel}-${idx}`}>
                              {idx > 0 && <span className="text-micro text-ink-4">+</span>}
                              <Kbd>{keyLabel}</Kbd>
                            </Fragment>
                          ))
                        )}
                      </div>
                    </li>
                  )
                })}
                {fixedItems.map((item) => (
                  <li
                    key={`${group.id}-fixed-${item.label}`}
                    className="flex items-center justify-between gap-2.5 rounded-ctl border border-line bg-surface-sunken/50 px-2.5 py-1"
                  >
                    <div className="min-w-0">
                      <p className="text-fine font-medium text-ink">{item.label}</p>
                      {item.note && <p className="text-caption text-ink-3">{item.note}</p>}
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      {item.keys.map((keyLabel, idx) => (
                        <Fragment key={`${keyLabel}-${idx}`}>
                          {idx > 0 && <span className="text-micro text-ink-4">+</span>}
                          <Kbd>{keyLabel}</Kbd>
                        </Fragment>
                      ))}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )
        })}
      </div>
    </Dialog>
  )
}
