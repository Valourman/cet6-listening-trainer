import type { ButtonHTMLAttributes, MouseEvent, ReactNode } from 'react'
import { cn } from '../../lib/cn'
import type { ThemePreference } from '../../stores/settings.store'
import { Button, IconButton, Kbd, Tooltip } from '../ui'
import {
  HelpCircleIcon,
  MonitorIcon,
  MoonIcon,
  SearchIcon,
  SettingsIcon,
  SidebarToggleIcon,
  SunIcon
} from '../ui/icons'
import { ErrorBoundary } from './ErrorBoundary'

export type ContentWidth = 'wide' | 'default' | 'narrow' | 'read'

export interface AppShellTab<T extends string = string> {
  id: T
  label: string
  shortcut?: string
  icon?: ReactNode
}

const WIDTH_CLASS: Record<ContentWidth, string> = {
  wide: 'max-w-[1600px]',
  default: 'max-w-[1360px]',
  narrow: 'max-w-[960px]',
  read: 'max-w-[720px]'
}

/** 按语义宽度档位居中约束内容区宽度，供 AppShell 与全屏/长文本块复用 */
export function ContentContainer({
  width = 'default',
  className,
  children
}: {
  width?: ContentWidth
  className?: string
  children: ReactNode
}): React.JSX.Element {
  return <div className={cn('mx-auto w-full', WIDTH_CLASS[width], className)}>{children}</div>
}

/** 本地声波音标品牌徽标 SVG（零远程图片、零 emoji） */
function BrandMark(): React.JSX.Element {
  return (
    <span
      aria-hidden="true"
      className="brand-mark flex h-7 w-7 shrink-0 items-center justify-center rounded-sm border border-line-strong bg-surface-sunken text-accent transition-colors duration-150 hover:border-accent/50"
    >
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <line className="brand-wave-line" x1="5" y1="9" x2="5" y2="15" />
        <line className="brand-wave-line" x1="9.5" y1="5" x2="9.5" y2="19" />
        <line className="brand-wave-line" x1="14" y1="8" x2="14" y2="16" />
        <line className="brand-wave-line" x1="18.5" y1="3" x2="18.5" y2="21" />
      </svg>
    </span>
  )
}

const THEME_META: Record<
  ThemePreference,
  { shortLabel: string; fullLabel: string; nextLabel: string }
> = {
  light: { shortLabel: '浅色', fullLabel: '浅色 Paper', nextLabel: '深色 Ink' },
  dark: { shortLabel: '深色', fullLabel: '深色 Ink', nextLabel: '跟随系统' },
  system: { shortLabel: '系统', fullLabel: '跟随系统', nextLabel: '浅色 Paper' }
}

function renderThemeIcon(theme: ThemePreference): ReactNode {
  if (theme === 'light') return <SunIcon size="sm" />
  if (theme === 'dark') return <MoonIcon size="sm" />
  return <MonitorIcon size="sm" />
}

export interface AppShellProps<T extends string = string> {
  tabs: AppShellTab<T>[]
  active: T
  onTabChange: (id: T) => void
  onOpenSettings: () => void
  onOpenCommandPalette?: () => void
  onOpenShortcuts?: () => void
  sidebarCollapsed?: boolean
  onToggleSidebar?: () => void
  /** 新版顶栏主题速选插槽，传入后替代旧版单点循环按钮 */
  themeSwitcher?: ReactNode
  /** @deprecated 兼容旧调用方，任务 6 接入 themeSwitcher 后移除 */
  theme?: ThemePreference
  /** @deprecated 兼容旧调用方，任务 6 接入 themeSwitcher 后移除 */
  onCycleTheme?: (event?: MouseEvent<HTMLElement>) => void
  onGoHome?: () => void
  width?: ContentWidth
  /** 仅开发环境使用的附加顶栏入口，生产构建不传入 */
  devActions?: ReactNode
  children: ReactNode
}

/** 三区应用骨架：T2 拖拽顶栏 + 可折叠侧边导航 + View Transitions 内容区 */
export function AppShell<T extends string = string>({
  tabs,
  active,
  onTabChange,
  onOpenSettings,
  onOpenCommandPalette,
  onOpenShortcuts,
  sidebarCollapsed = false,
  onToggleSidebar,
  themeSwitcher,
  theme = 'system',
  onCycleTheme,
  onGoHome,
  width = 'default',
  devActions,
  children
}: AppShellProps<T>): React.JSX.Element {
  const activeTabMeta = tabs.find((item) => item.id === active)
  const themeMeta = THEME_META[theme]

  return (
    <div className="flex h-full flex-col bg-canvas text-ink">
      {/* T2 自定义标题栏区域：右侧预留 Windows 窗口控制按钮安全宽度 */}
      <header className="vt-app-header app-drag-region app-titlebar-safe-end flex h-12 shrink-0 items-center justify-between gap-3 border-b border-line bg-surface pl-3">
        {/* 左区：侧栏折叠开关 + 品牌标识 + 当前语境 */}
        <div className="flex min-w-0 items-center gap-2.5">
          {onToggleSidebar && (
            <Tooltip
              content={sidebarCollapsed ? '展开侧边导航' : '折叠侧边导航'}
              placement="bottom-start"
            >
              {(triggerProps) => (
                <IconButton
                  {...triggerProps}
                  label={sidebarCollapsed ? '展开侧边导航' : '折叠侧边导航'}
                  aria-expanded={!sidebarCollapsed}
                  size="sm"
                  onClick={onToggleSidebar}
                  className="app-no-drag shrink-0"
                >
                  <SidebarToggleIcon size="sm" />
                </IconButton>
              )}
            </Tooltip>
          )}

          <div className="flex min-w-0 items-center gap-2.5">
            <BrandMark />
            <div className="flex min-w-0 items-baseline gap-2">
              <span className="truncate text-body font-semibold tracking-tight text-ink">
                CET4/6 听力训练
              </span>
              <span className="hidden font-mono text-micro tracking-wider text-ink-3 uppercase lg:inline">
                Editorial Audio
              </span>
              {activeTabMeta && (
                <span className="hidden text-caption text-ink-3 xl:inline">
                  / {activeTabMeta.label}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* 右区：命令面板 + 主题切换 + 快捷键帮助 + DEV + 设置（全员 no-drag） */}
        <div className="app-no-drag flex shrink-0 items-center gap-1.5">
          {onOpenCommandPalette && (
            <button
              type="button"
              onClick={onOpenCommandPalette}
              aria-label="打开全局命令面板 (Ctrl+K)"
              className="flex min-h-8 items-center gap-2 rounded-ctl border border-line bg-surface-sunken px-2.5 text-fine text-ink-2 transition-colors hover:border-line-strong hover:text-ink"
            >
              <SearchIcon size="sm" className="text-ink-3" />
              <span className="hidden sm:inline">搜索 / 跳转</span>
              <Kbd className="hidden md:inline-flex">Ctrl K</Kbd>
            </button>
          )}

          {themeSwitcher ??
            (onCycleTheme && (
              <Tooltip
                content={`当前：${themeMeta.fullLabel}（点击切换至 ${themeMeta.nextLabel}）`}
                placement="bottom"
              >
                {(triggerProps) => (
                  <Button
                    {...triggerProps}
                    variant="ghost"
                    size="sm"
                    onClick={onCycleTheme}
                    aria-label={`切换主题，当前为${themeMeta.fullLabel}`}
                    leftIcon={renderThemeIcon(theme)}
                    className="min-h-8 px-2.5"
                  >
                    <span className="hidden min-[1140px]:inline">{themeMeta.shortLabel}</span>
                  </Button>
                )}
              </Tooltip>
            ))}

          {onOpenShortcuts && (
            <Tooltip content="键盘快捷键指南 (?)" placement="bottom">
              {(triggerProps) => (
                <IconButton
                  {...triggerProps}
                  label="键盘快捷键指南"
                  size="sm"
                  onClick={onOpenShortcuts}
                  className="min-h-8 min-w-8"
                >
                  <HelpCircleIcon size="sm" />
                </IconButton>
              )}
            </Tooltip>
          )}

          {devActions}

          <Button
            variant="outline"
            size="sm"
            leftIcon={<SettingsIcon size="sm" />}
            onClick={onOpenSettings}
            className="min-h-8"
          >
            模型与设置
          </Button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        {/* 可折叠侧边导航 */}
        <aside
          className={cn(
            'vt-app-sidebar app-sidebar-panel flex shrink-0 flex-col justify-between border-r border-line bg-surface py-3',
            sidebarCollapsed ? 'w-16 px-2' : 'w-48 px-2.5 min-[1280px]:w-56'
          )}
        >
          <nav className="flex flex-col gap-1" aria-label="主导航">
            {tabs.map((item) => {
              const isSelected = active === item.id
              const renderNavButton = (
                triggerProps?: ButtonHTMLAttributes<HTMLButtonElement>,
                itemKey?: T
              ): React.JSX.Element => (
                <button
                  key={itemKey}
                  type="button"
                  onClick={() => onTabChange(item.id)}
                  aria-current={isSelected ? 'page' : undefined}
                  aria-label={sidebarCollapsed ? item.label : undefined}
                  className={cn(
                    'group relative flex min-h-9 w-full items-center rounded-ctl text-fine transition-[transform,color,background-color] duration-150 motion-safe:active:scale-[0.985]',
                    sidebarCollapsed ? 'justify-center px-2' : 'justify-between gap-2.5 px-3',
                    isSelected
                      ? 'bg-accent-soft font-medium text-accent'
                      : 'text-ink-3 hover:bg-surface-sunken hover:text-ink'
                  )}
                  {...triggerProps}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      'app-nav-indicator absolute left-0 top-1/2 h-4 w-0.5 -translate-y-1/2 rounded-pill bg-accent',
                      isSelected ? 'scale-y-100 opacity-100' : 'scale-y-50 opacity-0'
                    )}
                  />
                  <span className="flex min-w-0 items-center gap-2.5">
                    {item.icon && (
                      <span
                        className={cn(
                          'shrink-0 transition-colors',
                          isSelected ? 'text-accent' : 'text-ink-3 group-hover:text-ink'
                        )}
                      >
                        {item.icon}
                      </span>
                    )}
                    {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                  </span>
                  {!sidebarCollapsed && item.shortcut && (
                    <span
                      className={cn(
                        'shrink-0 font-mono text-micro',
                        isSelected ? 'text-accent/80' : 'text-ink-4'
                      )}
                    >
                      ^{item.shortcut}
                    </span>
                  )}
                </button>
              )

              if (sidebarCollapsed) {
                const tipText = item.shortcut
                  ? `${item.label} (Ctrl+${item.shortcut})`
                  : item.label
                return (
                  <Tooltip key={item.id} content={tipText} placement="bottom-start">
                    {(triggerProps) => renderNavButton(triggerProps)}
                  </Tooltip>
                )
              }

              return renderNavButton(undefined, item.id)
            })}
          </nav>

          {/* 侧栏底部语境提示与快速帮助 */}
          <div className="mt-4 border-t border-line pt-3">
            {sidebarCollapsed ? (
              <div className="flex justify-center">
                {onOpenShortcuts && (
                  <Tooltip content="快捷键指南 (?)" placement="top">
                    {(triggerProps) => (
                      <IconButton
                        {...triggerProps}
                        label="快捷键指南"
                        size="sm"
                        onClick={onOpenShortcuts}
                      >
                        <HelpCircleIcon size="sm" />
                      </IconButton>
                    )}
                  </Tooltip>
                )}
              </div>
            ) : (
              <div className="flex items-center justify-between px-2 text-caption text-ink-3">
                <span>Ctrl+K 快速搜卷</span>
                <Kbd>?</Kbd>
              </div>
            )}
          </div>
        </aside>

        {/* 独立滚动内容区（overflow-x-clip 避免破坏内层 sticky） */}
        <main className="vt-app-main min-h-0 flex-1 overflow-y-auto overflow-x-clip">
          <ContentContainer width={width} className="px-6 py-6 sm:px-8">
            <ErrorBoundary key={active} onGoHome={onGoHome}>
              {children}
            </ErrorBoundary>
          </ContentContainer>
        </main>
      </div>
    </div>
  )
}
