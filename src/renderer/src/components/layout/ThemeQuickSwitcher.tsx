import { useMemo, useRef, type MouseEvent } from 'react'
import { cn } from '../../lib/cn'
import { deriveThemeTokens, type ThemeMode } from '../../lib/theme-engine'
import {
  findThemeById,
  getAllThemes,
  type CustomThemeItem,
  type ResolvedThemeEntry
} from '../../lib/theme-presets'
import {
  DEFAULT_READING_FONT_SCALE,
  FONT_SCALE_STEP,
  MAX_READING_FONT_SCALE,
  MIN_READING_FONT_SCALE
} from '../../stores/settings.store'
import { Button, Divider, IconButton, Popover, Segmented, type SegmentedOption } from '../ui'
import {
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  MinusIcon,
  MonitorIcon,
  MoonIcon,
  PlusIcon,
  SlidersIcon,
  SunIcon
} from '../ui/icons'

export interface ThemeQuickSwitcherProps {
  themeMode: ThemeMode
  activeTheme: ResolvedThemeEntry
  preferredLightThemeId: string
  preferredDarkThemeId: string
  customThemes: readonly CustomThemeItem[]
  readingFontScale: number
  onChangeReadingFontScale: (scale: number) => void
  onSelectMode: (mode: ThemeMode, event?: MouseEvent<HTMLElement>) => void
  onSelectTheme: (themeId: string, event?: MouseEvent<HTMLElement>) => void
  onOpenAppearanceSettings: () => void
}

interface ThemeCardEntry {
  entry: ResolvedThemeEntry
  canvasColor: string
  surfaceColor: string
  accentColor: string
}

const MODE_OPTIONS: readonly SegmentedOption<ThemeMode>[] = [
  { value: 'light', label: '浅色' },
  { value: 'dark', label: '深色' },
  { value: 'system', label: '跟随系统' }
]

const MODE_LABEL: Record<ThemeMode, string> = {
  light: '浅色模式',
  dark: '深色模式',
  system: '跟随系统'
}

function renderModeIcon(mode: ThemeMode): React.JSX.Element {
  if (mode === 'light') return <SunIcon size="sm" />
  if (mode === 'dark') return <MoonIcon size="sm" />
  return <MonitorIcon size="sm" />
}

/** 顶栏主题速选 Popover：模式切换 + 双轨提示 + 浅/深预设与自定义网格 + 外观设置入口 */
export function ThemeQuickSwitcher({
  themeMode,
  activeTheme,
  preferredLightThemeId,
  preferredDarkThemeId,
  customThemes,
  readingFontScale,
  onChangeReadingFontScale,
  onSelectMode,
  onSelectTheme,
  onOpenAppearanceSettings
}: ThemeQuickSwitcherProps): React.JSX.Element {
  const modeClickEventRef = useRef<MouseEvent<HTMLElement> | undefined>(undefined)

  const { lightThemes, darkThemes } = useMemo(() => {
    const all = getAllThemes(customThemes)
    const light: ThemeCardEntry[] = []
    const dark: ThemeCardEntry[] = []

    for (const entry of all) {
      const tokens = deriveThemeTokens(entry.recipe)
      const card: ThemeCardEntry = {
        entry,
        canvasColor: tokens['--color-canvas'],
        surfaceColor: tokens['--color-surface'],
        accentColor: tokens['--color-accent']
      }
      if (entry.recipe.base === 'light') {
        light.push(card)
      } else {
        dark.push(card)
      }
    }

    return { lightThemes: light, darkThemes: dark }
  }, [customThemes])

  const preferredLightTheme = useMemo(
    () => findThemeById(preferredLightThemeId, customThemes),
    [preferredLightThemeId, customThemes]
  )
  const preferredDarkTheme = useMemo(
    () => findThemeById(preferredDarkThemeId, customThemes),
    [preferredDarkThemeId, customThemes]
  )

  const triggerShortLabel =
    themeMode === 'system' ? `系统 · ${activeTheme.shortName}` : activeTheme.shortName
  const modeLabel = MODE_LABEL[themeMode]

  const renderGroup = (title: string, items: readonly ThemeCardEntry[]): React.JSX.Element => (
    <div className="space-y-1.5">
      <p className="text-micro font-medium tracking-wider text-ink-3 uppercase">{title}</p>
      <div className="grid grid-cols-2 gap-1.5">
        {items.map(({ entry, canvasColor, surfaceColor, accentColor }) => {
          const isActive = entry.id === activeTheme.id
          const isSystemPreferred =
            entry.recipe.base === 'light'
              ? entry.id === preferredLightThemeId
              : entry.id === preferredDarkThemeId
          const preferredHint =
            entry.recipe.base === 'light' ? '跟随系统时的浅色首选' : '跟随系统时的深色首选'

          return (
            <button
              key={entry.id}
              type="button"
              aria-pressed={isActive}
              title={
                entry.isCustom
                  ? `${entry.name}（自定义主题）`
                  : `${entry.name} — ${entry.description}`
              }
              onClick={(e) => onSelectTheme(entry.id, e)}
              className={cn(
                'group flex min-w-0 cursor-pointer items-center gap-1.5 rounded-ctl border px-2 py-1.5 text-left transition-[transform,color,background-color,border-color] duration-150 motion-safe:active:scale-[0.97]',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus/40',
                isActive
                  ? 'border-accent/55 bg-accent-soft text-ink'
                  : 'border-line bg-surface text-ink-2 hover:border-accent/45 hover:bg-accent-soft/55 hover:text-ink active:border-accent/65 active:bg-accent-soft'
              )}
            >
              <span aria-hidden="true" className="flex shrink-0 items-center -space-x-1">
                <span
                  className="h-3 w-3 rounded-pill border border-line-strong/45"
                  style={{ backgroundColor: canvasColor }}
                />
                <span
                  className="h-3 w-3 rounded-pill border border-line-strong/45"
                  style={{ backgroundColor: surfaceColor }}
                />
                <span
                  className="h-3 w-3 rounded-pill border border-line-strong/30"
                  style={{ backgroundColor: accentColor }}
                />
              </span>

              <span className="flex min-w-0 flex-1 items-center gap-1">
                <span className="truncate text-caption font-medium">{entry.name}</span>
                {entry.isCustom && (
                  <span className="shrink-0 rounded-xs border border-line-strong/60 px-1 py-0.5 text-micro leading-none text-ink-3">
                    自定
                  </span>
                )}
              </span>

              {isActive ? (
                <CheckIcon size="xs" className="shrink-0 text-accent" />
              ) : isSystemPreferred ? (
                <span
                  role="img"
                  aria-label={preferredHint}
                  title={preferredHint}
                  className="h-1.5 w-1.5 shrink-0 rounded-pill bg-accent/75"
                />
              ) : null}
            </button>
          )
        })}
      </div>
    </div>
  )

  return (
    <Popover
      placement="bottom-end"
      aria-label="外观与主题面板"
      className="w-72 p-3"
      renderTrigger={(triggerProps, { open }) => (
        <Button
          {...triggerProps}
          variant="outline"
          size="sm"
          aria-label={`切换外观与主题，当前为${modeLabel}，主题 ${activeTheme.name}`}
          title={`外观与主题：${modeLabel} · ${activeTheme.name}`}
          leftIcon={renderModeIcon(themeMode)}
          rightIcon={
            <ChevronDownIcon
              size="xs"
              className={cn(
                'opacity-70 transition-opacity duration-150 motion-safe:transition-[transform,opacity] group-hover:opacity-100',
                open && 'rotate-180 opacity-100'
              )}
            />
          }
          className={cn(
            'group app-no-drag min-h-8 cursor-pointer px-2.5',
            open
              ? 'border-accent/55 bg-accent-soft text-accent shadow-sm hover:border-accent/70 hover:bg-accent-soft hover:text-accent'
              : 'border-line-strong/55 bg-surface-sunken/70 text-ink shadow-sm hover:border-accent/50 hover:bg-accent-soft/75 hover:text-accent hover:shadow-sm active:border-accent/65 active:bg-accent-soft active:text-accent active:shadow-[inset_0_1px_2px_oklch(0_0_0/0.12)]'
          )}
        >
          <span className="hidden min-[1140px]:inline">{triggerShortLabel}</span>
        </Button>
      )}
    >
      {({ close }) => (
        <div className="flex flex-col">
          <div
            onClickCapture={(e) => {
              modeClickEventRef.current = e
            }}
          >
            <Segmented
              size="sm"
              fullWidth
              aria-label="外观模式"
              options={MODE_OPTIONS}
              value={themeMode}
              onChange={(nextMode) => {
                const ev = modeClickEventRef.current
                modeClickEventRef.current = undefined
                onSelectMode(nextMode, ev)
              }}
            />
          </div>

          {themeMode === 'system' && (
            <p
              title={`浅色首选：${preferredLightTheme?.name ?? '纸墨编辑部'}；深色首选：${preferredDarkTheme?.name ?? '夜墨编辑部'}`}
              className="mt-2 truncate rounded-sm border border-line bg-surface-sunken px-2 py-1 text-micro text-ink-3"
            >
              浅色用：{preferredLightTheme?.shortName ?? '纸墨'} · 深色用：
              {preferredDarkTheme?.shortName ?? '夜墨'}
            </p>
          )}

          <div className="ui-scroll-shadows mt-2.5 max-h-72 space-y-2.5 overflow-y-auto pr-0.5">
            {renderGroup('浅色主题', lightThemes)}
            {renderGroup('深色主题', darkThemes)}
          </div>

          <Divider className="my-2.5" />

          <div className="mb-2 flex items-center justify-between gap-2 rounded-ctl border border-line bg-surface-sunken/65 px-2.5 py-1.5">
            <span className="text-caption font-medium text-ink-2">阅读字号</span>
            <div className="flex items-center gap-1">
              <IconButton
                label="减小阅读字号"
                size="sm"
                disabled={readingFontScale <= MIN_READING_FONT_SCALE}
                onClick={() => onChangeReadingFontScale(readingFontScale - FONT_SCALE_STEP)}
                className="h-6 w-6"
              >
                <MinusIcon size="xs" />
              </IconButton>
              <button
                type="button"
                title="点击重置阅读字号为 100%"
                onClick={() => onChangeReadingFontScale(DEFAULT_READING_FONT_SCALE)}
                className="tnum min-w-11 cursor-pointer rounded-xs px-1 py-0.5 text-center font-mono text-caption font-medium text-ink transition-colors hover:bg-accent-soft/75 hover:text-accent active:bg-accent-soft"
              >
                {readingFontScale}%
              </button>
              <IconButton
                label="增大阅读字号"
                size="sm"
                disabled={readingFontScale >= MAX_READING_FONT_SCALE}
                onClick={() => onChangeReadingFontScale(readingFontScale + FONT_SCALE_STEP)}
                className="h-6 w-6"
              >
                <PlusIcon size="xs" />
              </IconButton>
            </div>
          </div>

          <Button
            variant="ghost"
            size="sm"
            leftIcon={<SlidersIcon size="sm" className="text-ink-3" />}
            rightIcon={<ChevronRightIcon size="xs" className="text-ink-3" />}
            onClick={() => {
              close()
              onOpenAppearanceSettings()
            }}
            className="w-full justify-between px-2 text-fine font-normal text-ink-2 hover:text-ink"
          >
            <span className="flex-1 text-left">外观主题与字体设置…</span>
          </Button>
        </div>
      )}
    </Popover>
  )
}
