import { Fragment } from 'react'
import { SHORTCUT_GROUPS } from '../../lib/shortcuts'
import { Button, Dialog, Kbd, SectionLabel } from '../ui'

export interface ShortcutsHelpDialogProps {
  open: boolean
  onClose: () => void
}

/** 全局快捷键帮助浮层：基于原生 <Dialog> 分组列出全部真实绑定 */
export function ShortcutsHelpDialog({
  open,
  onClose
}: ShortcutsHelpDialogProps): React.JSX.Element {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      title="键盘快捷键指南"
      description="所有全局快捷键在输入框聚焦或输入法组词时自动暂停，模考模式中锁定跨页跳转。"
      bodyClassName="max-h-[75vh] py-4"
      footer={
        <Button variant="primary" size="sm" onClick={onClose}>
          知道了
        </Button>
      }
    >
      <div className="grid grid-cols-1 gap-x-5 gap-y-3 md:grid-cols-2">
        {SHORTCUT_GROUPS.map((group) => (
          <section key={group.id} className="space-y-1">
            <SectionLabel ruled className="mb-1.5 pb-1">
              {group.title}
            </SectionLabel>
            <ul className="space-y-1">
              {group.items.map((item) => (
                <li
                  key={`${group.id}-${item.label}`}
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
        ))}
      </div>
    </Dialog>
  )
}
