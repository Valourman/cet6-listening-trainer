import { cn } from '../../lib/cn'
import { speakUSWord } from '../../lib/pronounce'
import { useSettingsStore } from '../../stores/settings.store'
import { IconButton, VolumeIcon } from '../ui'

interface AutoPronounceToggleProps {
  /** 切换为开启后若需要立即触发回调（例如朗读当前卡片单词） */
  onEnable?: () => void
  className?: string
}

/**
 * 一键开关「背词自动播放美式发音」，状态持久化于 settings.store。
 */
export function AutoPronounceToggle({
  onEnable,
  className
}: AutoPronounceToggleProps): React.JSX.Element {
  const enabled = useSettingsStore((s) => s.vocabAutoPronounceUS)
  const setEnabled = useSettingsStore((s) => s.setVocabAutoPronounceUS)

  const handleToggle = (): void => {
    const next = !enabled
    setEnabled(next)
    if (next) {
      onEnable?.()
    }
  }

  return (
    <button
      type="button"
      role="switch"
      aria-checked={enabled}
      aria-label="背单词自动播放美式发音"
      title={
        enabled
          ? '美式发音自动播报已开启：进入或切换单词时自动朗读美音，点击关闭'
          : '美式发音自动播报已关闭：点击开启切词自动朗读美音'
      }
      onClick={handleToggle}
      className={cn(
        'inline-flex h-8 shrink-0 items-center gap-1.5 rounded-ctl border px-2.5 text-caption font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus/40',
        enabled
          ? 'border-accent/40 bg-accent-soft text-accent hover:border-accent/60'
          : 'border-line bg-surface-sunken text-ink-3 hover:border-line-strong hover:text-ink',
        className
      )}
    >
      <VolumeIcon size="xs" className={cn(!enabled && 'opacity-55')} />
      <span className="whitespace-nowrap">美音自动播：{enabled ? '开' : '关'}</span>
    </button>
  )
}

interface USPronounceButtonProps {
  word: string
  /** 是否以紧凑图标模式渲染（用于列表卡片 / 弹窗） */
  compact?: boolean
  /** 快捷键提示文案（如 "R" 或 "Alt+R"） */
  shortcutHint?: string
  className?: string
}

/**
 * 带「US」标识的美式发音手动重播按钮。
 */
export function USPronounceButton({
  word,
  compact = false,
  shortcutHint,
  className
}: USPronounceButtonProps): React.JSX.Element {
  const label = shortcutHint
    ? `播放 ${word} 美式发音 (${shortcutHint})`
    : `播放 ${word} 美式发音`

  if (compact) {
    return (
      <IconButton
        label={label}
        size="sm"
        onClick={() => speakUSWord(word)}
        className={className}
      >
        <VolumeIcon size="xs" />
      </IconButton>
    )
  }

  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={() => speakUSWord(word)}
      className={cn(
        'inline-flex h-8 shrink-0 items-center gap-1 rounded-pill border border-line bg-surface-sunken/80 px-2.5 text-caption font-medium text-ink-2 transition-colors duration-150 hover:border-accent/50 hover:bg-accent-soft hover:text-accent active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus/40',
        className
      )}
    >
      <VolumeIcon size="xs" />
      <span className="font-mono text-micro font-semibold tracking-wider uppercase">US</span>
    </button>
  )
}
