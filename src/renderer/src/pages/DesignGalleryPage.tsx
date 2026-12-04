import { useMemo, useState } from 'react'
import { echarts, type EChartsOption } from '../lib/echarts-setup'
import {
  AlertCircleIcon,
  AlertTriangleIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  Badge,
  BarChartIcon,
  BookOpenIcon,
  Button,
  CheckCircleIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronUpIcon,
  CloseIcon,
  CommandIcon,
  CompassIcon,
  CopyIcon,
  Dialog,
  Divider,
  EmptyState,
  ExternalLinkIcon,
  EyeIcon,
  EyeOffIcon,
  FileTextIcon,
  FilterIcon,
  FlagIcon,
  HeadphonesIcon,
  HelpCircleIcon,
  IconButton,
  InfoIcon,
  InlineAlert,
  Input,
  Kbd,
  KeyboardIcon,
  LibraryIcon,
  LockIcon,
  MinusIcon,
  MoonIcon,
  MonitorIcon,
  PauseIcon,
  PenLineIcon,
  PlayIcon,
  PlusIcon,
  Popover,
  ProgressRing,
  RefreshIcon,
  RepeatIcon,
  RotateCcwIcon,
  RotateCwIcon,
  SearchIcon,
  SectionLabel,
  Segmented,
  Select,
  SettingsIcon,
  SidebarToggleIcon,
  Skeleton,
  SlidersIcon,
  Slider,
  SparklesIcon,
  Spinner,
  SunIcon,
  Surface,
  Switch,
  Tabs,
  TargetIcon,
  Textarea,
  Tooltip,
  TrashIcon,
  VolumeIcon,
  WaveformIcon,
  toast,
  type SegmentedOption,
  type TabItem
} from '../components/ui'
import { Chart, axisBase, tooltipBase, type ChartPalette } from '../components/stats'
import type { ThemeMode } from '../lib/theme-engine'
import { useSettingsStore } from '../stores/settings.store'

interface DesignGalleryPageProps {
  onExit?: () => void
}

const THEME_OPTIONS: SegmentedOption<ThemeMode>[] = [
  { label: '浅色 Paper', value: 'light' },
  { label: '深色 Ink', value: 'dark' },
  { label: '跟随系统', value: 'system' }
]

const ICON_SHOWCASE = [
  { name: 'CheckIcon', Icon: CheckIcon },
  { name: 'CloseIcon', Icon: CloseIcon },
  { name: 'PlusIcon', Icon: PlusIcon },
  { name: 'MinusIcon', Icon: MinusIcon },
  { name: 'SearchIcon', Icon: SearchIcon },
  { name: 'ExternalLinkIcon', Icon: ExternalLinkIcon },
  { name: 'CopyIcon', Icon: CopyIcon },
  { name: 'TrashIcon', Icon: TrashIcon },
  { name: 'PenLineIcon', Icon: PenLineIcon },
  { name: 'SlidersIcon', Icon: SlidersIcon },
  { name: 'FilterIcon', Icon: FilterIcon },
  { name: 'RefreshIcon', Icon: RefreshIcon },
  { name: 'ArrowLeftIcon', Icon: ArrowLeftIcon },
  { name: 'ArrowRightIcon', Icon: ArrowRightIcon },
  { name: 'ChevronLeftIcon', Icon: ChevronLeftIcon },
  { name: 'ChevronRightIcon', Icon: ChevronRightIcon },
  { name: 'ChevronDownIcon', Icon: ChevronDownIcon },
  { name: 'ChevronUpIcon', Icon: ChevronUpIcon },
  { name: 'CommandIcon', Icon: CommandIcon },
  { name: 'KeyboardIcon', Icon: KeyboardIcon },
  { name: 'HelpCircleIcon', Icon: HelpCircleIcon },
  { name: 'SidebarToggleIcon', Icon: SidebarToggleIcon },
  { name: 'AlertTriangleIcon', Icon: AlertTriangleIcon },
  { name: 'AlertCircleIcon', Icon: AlertCircleIcon },
  { name: 'InfoIcon', Icon: InfoIcon },
  { name: 'CheckCircleIcon', Icon: CheckCircleIcon },
  { name: 'SparklesIcon', Icon: SparklesIcon },
  { name: 'LockIcon', Icon: LockIcon },
  { name: 'EyeIcon', Icon: EyeIcon },
  { name: 'EyeOffIcon', Icon: EyeOffIcon },
  { name: 'PlayIcon', Icon: PlayIcon },
  { name: 'PauseIcon', Icon: PauseIcon },
  { name: 'RotateCcwIcon', Icon: RotateCcwIcon },
  { name: 'RotateCwIcon', Icon: RotateCwIcon },
  { name: 'HeadphonesIcon', Icon: HeadphonesIcon },
  { name: 'VolumeIcon', Icon: VolumeIcon },
  { name: 'RepeatIcon', Icon: RepeatIcon },
  { name: 'FlagIcon', Icon: FlagIcon },
  { name: 'BookOpenIcon', Icon: BookOpenIcon },
  { name: 'LibraryIcon', Icon: LibraryIcon },
  { name: 'TargetIcon', Icon: TargetIcon },
  { name: 'FileTextIcon', Icon: FileTextIcon },
  { name: 'BarChartIcon', Icon: BarChartIcon },
  { name: 'CompassIcon', Icon: CompassIcon },
  { name: 'SettingsIcon', Icon: SettingsIcon },
  { name: 'SunIcon', Icon: SunIcon },
  { name: 'MoonIcon', Icon: MoonIcon },
  { name: 'MonitorIcon', Icon: MonitorIcon },
  { name: 'WaveformIcon', Icon: WaveformIcon }
] as const

const COLOR_SWATCHES = [
  { token: '--color-canvas', cls: 'bg-canvas', label: 'canvas' },
  { token: '--color-surface', cls: 'bg-surface', label: 'surface' },
  { token: '--color-surface-sunken', cls: 'bg-surface-sunken', label: 'sunken' },
  { token: '--color-accent', cls: 'bg-accent', label: 'accent' },
  { token: '--color-accent-soft', cls: 'bg-accent-soft', label: 'accent-soft' },
  { token: '--color-ok', cls: 'bg-ok', label: 'ok' },
  { token: '--color-warn', cls: 'bg-warn', label: 'warn' },
  { token: '--color-bad', cls: 'bg-bad', label: 'bad' },
  { token: '--color-wave-unplayed', cls: 'bg-wave-unplayed', label: 'wave-unplayed' },
  { token: '--color-wave-played', cls: 'bg-wave-played', label: 'wave-played' },
  { token: '--color-wave-active', cls: 'bg-wave-active', label: 'wave-active' }
] as const

function buildDemoTrendOption(p: ChartPalette): EChartsOption {
  return {
    backgroundColor: 'transparent',
    textStyle: { color: p.ink2, fontSize: 11, fontFamily: p.fontSans },
    grid: { left: 36, right: 12, top: 14, bottom: 22 },
    tooltip: { trigger: 'axis', ...tooltipBase(p) },
    xAxis: {
      type: 'category',
      data: ['06-01', '06-05', '06-10', '06-15', '06-20'],
      boundaryGap: false,
      ...axisBase(p)
    },
    yAxis: {
      type: 'value',
      min: 50,
      max: 100,
      ...axisBase(p),
      axisLabel: { color: p.ink3, fontSize: 11, fontFamily: p.fontMono, formatter: '{value}%' }
    },
    series: [
      {
        name: '准确率',
        type: 'line',
        smooth: true,
        symbolSize: 6,
        data: [68, 72, 76, 84, 88],
        lineStyle: { color: p.accent, width: 2 },
        itemStyle: { color: p.accent },
        areaStyle: {
          color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
            { offset: 0, color: p.accent },
            { offset: 1, color: p.surface }
          ]),
          opacity: 0.25
        }
      }
    ]
  }
}

interface ContextPreviewProps {
  title: string
  subtitle: string
  themeAttr?: 'light' | 'dark'
  surfaceAttr?: 'studio'
}

function ContextPreviewColumn({
  title,
  subtitle,
  themeAttr,
  surfaceAttr
}: ContextPreviewProps): React.JSX.Element {
  const [checked, setChecked] = useState(true)

  return (
    <div
      data-theme={themeAttr}
      data-surface={surfaceAttr}
      className="flex flex-col gap-4 rounded-card border border-line bg-canvas p-5 text-ink"
    >
      <div className="flex items-baseline justify-between border-b border-line pb-3">
        <div>
          <h3 className="font-display text-heading text-ink">{title}</h3>
          <p className="font-mono text-caption text-ink-3">{subtitle}</p>
        </div>
        <Badge tone="brand">WCAG AA</Badge>
      </div>

      {/* 语义色卡 */}
      <div className="grid grid-cols-4 gap-2">
        {COLOR_SWATCHES.slice(0, 8).map((item) => (
          <div key={item.token} className="flex flex-col gap-1">
            <div className={`h-6 w-full rounded-sm border border-line ${item.cls}`} />
            <span className="truncate font-mono text-micro text-ink-3">{item.label}</span>
          </div>
        ))}
      </div>

      {/* 表面与文字层级 */}
      <Surface elevation="raised" padding="sm" className="space-y-3">
        <div className="flex items-center justify-between">
          <span className="font-mono text-caption text-ink-3">01 · SECTION A</span>
          <span className="tnum font-mono text-caption text-accent">03:42 / 26:15</span>
        </div>
        <p className="font-sans text-body leading-relaxed text-ink">
          Good morning, ladies and gentlemen. Today we examine acoustic memory.
        </p>
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge tone="sectionA">Section A</Badge>
          <Badge tone="ok">已掌握</Badge>
          <Badge tone="warn">盲听</Badge>
          <Badge tone="bad">错题</Badge>
        </div>
        <div className="flex items-center justify-between gap-2 pt-1">
          <div className="flex items-center gap-1.5">
            <Button variant="primary" size="xs" leftIcon={<PlayIcon size="xs" />}>
              播放
            </Button>
            <Button variant="outline" size="xs">
              交卷
            </Button>
          </div>
          <Switch checked={checked} onCheckedChange={setChecked} />
        </div>
      </Surface>

      {/* 声波骨架与实时作用域 ECharts */}
      <Skeleton variant="waveform" bars={18} className="h-12" />

      <div className="rounded-ctl border border-line bg-surface p-2">
        <Chart getOption={buildDemoTrendOption} className="h-40" />
      </div>
    </div>
  )
}

function GalleryBody({ onExit }: DesignGalleryPageProps): React.JSX.Element {
  const themeMode = useSettingsStore((s) => s.themeMode)
  const setThemeMode = useSettingsStore((s) => s.setThemeMode)

  const [segVal, setSegVal] = useState<'all' | 'CET4' | 'CET6'>('CET6')
  const [tabVal, setTabVal] = useState<'tokens' | 'controls' | 'overlays'>('tokens')
  const [switchA, setSwitchA] = useState(true)
  const [switchB, setSwitchB] = useState(false)
  const [speed, setSpeed] = useState(1.0)
  const [inputVal, setInputVal] = useState('')
  const [selectVal, setSelectVal] = useState('cet6')
  const [dialogOpen, setDialogOpen] = useState(false)
  const [alertVisible, setAlertVisible] = useState(true)
  const [activeIconBtn, setActiveIconBtn] = useState(true)

  const tabItems = useMemo<TabItem<'tokens' | 'controls' | 'overlays'>[]>(
    () => [
      {
        value: 'tokens',
        label: 'Token 与排版',
        content: (
          <p className="text-fine text-ink-2">
            全部语义 Token 已迁移至 OKLCH 色域，支持 Light / Dark / Studio Console 三重作用域自动求值。
          </p>
        )
      },
      {
        value: 'controls',
        label: '表单与输入',
        content: (
          <p className="text-fine text-ink-2">
            所有交互控件均满足最小 24×24px 点击热区、清晰 :focus-visible 焦点环及完整键盘可达性。
          </p>
        )
      },
      {
        value: 'overlays',
        label: '顶层弹层',
        content: (
          <p className="text-fine text-ink-2">
            Dialog 基于原生 showModal()，Popover / Tooltip 基于 Popover API + CSS Anchor Positioning。
          </p>
        )
      }
    ],
    []
  )

  return (
    <div className="h-full overflow-y-auto bg-canvas text-ink">
      <header
        data-app-header="true"
        className="app-drag-region app-titlebar-safe-end sticky top-0 z-20 border-b border-line bg-surface py-4 pl-8"
      >
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4">
          <div className="flex items-baseline gap-4">
            <h1 className="font-display text-display text-ink">Design System Gallery</h1>
            <span className="font-mono text-caption text-ink-3">
              DEV ONLY · PHASE 2 · EDITORIAL × STUDIO
            </span>
          </div>

          <div className="app-no-drag flex items-center gap-3">
            <Segmented
              aria-label="全局主题切换"
              options={THEME_OPTIONS}
              value={themeMode}
              onChange={setThemeMode}
            />
            {onExit && (
              <Button variant="outline" size="sm" leftIcon={<ArrowLeftIcon size="sm" />} onClick={onExit}>
                返回应用
              </Button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-10 px-8 py-8">
        {/* 1. 三语境并排对比区：Light / Dark / Studio */}
        <section>
          <SectionLabel index="01" ruled aside="Light / Dark / Studio Console 实时作用域隔离">
            三套主题语境并排对比（含实时 ECharts 与声波骨架）
          </SectionLabel>
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
            <ContextPreviewColumn
              title="Editorial Light"
              subtitle='[data-theme="light"]'
              themeAttr="light"
            />
            <ContextPreviewColumn
              title="Editorial Dark"
              subtitle='[data-theme="dark"]'
              themeAttr="dark"
            />
            <ContextPreviewColumn
              title="Studio Console"
              subtitle='[data-surface="studio"]'
              surfaceAttr="studio"
            />
          </div>
        </section>

        {/* 2. 离线字体与字号阶梯 */}
        <section>
          <SectionLabel index="02" ruled aside="OFL-1.1 本地 .woff2 · 零 CDN 请求">
            离线字体栈与语义字号阶梯
          </SectionLabel>
          <Surface elevation="raised" padding="lg" className="space-y-6">
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <div className="space-y-4">
                <div>
                  <span className="font-mono text-micro text-ink-3">
                    --text-display-xl · Instrument Serif
                  </span>
                  <p className="font-display text-display-xl leading-none text-ink">2026.06 CET-6</p>
                </div>
                <div>
                  <span className="font-mono text-micro text-ink-3">
                    --text-display · Display Serif
                  </span>
                  <p className="font-display text-display text-ink">
                    Academic Listening &amp; Acoustic Review
                  </p>
                </div>
                <div>
                  <span className="font-mono text-micro text-ink-3">
                    --text-heading · Plus Jakarta Sans / 系统中文栈
                  </span>
                  <p className="text-heading font-semibold text-ink">
                    真题精听控制台 · Editorial Listening
                  </p>
                </div>
                <div>
                  <span className="font-mono text-micro text-ink-3">
                    --text-title / --text-body / --text-fine / --text-caption / --text-micro
                  </span>
                  <div className="mt-1 flex flex-wrap items-baseline gap-4 text-ink-2">
                    <span className="text-title font-medium text-ink">Title 16px</span>
                    <span className="text-body">Body 14px 标准正文</span>
                    <span className="text-fine">Fine 13px 紧凑操作</span>
                    <span className="text-caption text-ink-3">Caption 12px 元数据</span>
                    <span className="text-micro text-ink-3">Micro 11px 角标</span>
                  </div>
                </div>
              </div>

              <div className="space-y-4 border-t border-line pt-4 lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0">
                <div>
                  <span className="font-mono text-micro text-ink-3">
                    --text-reading (16–17px clamp) · Newsreader / Reading Serif
                  </span>
                  <blockquote className="selectable mt-2 max-w-prose font-serif text-reading leading-relaxed text-ink">
                    “Listening comprehension requires sustained attention to rhythm, stress, and
                    subtle shifts in a speaker&apos;s attitude rather than isolated vocabulary
                    recognition.”
                  </blockquote>
                </div>
                <Divider />
                <div className="flex flex-wrap items-center gap-4">
                  <div>
                    <span className="block font-mono text-micro text-ink-3">
                      --font-mono · JetBrains Mono (.tnum)
                    </span>
                    <span className="tnum font-mono text-heading text-accent">
                      04:18.52 / 26:15.00
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Kbd>Space</Kbd>
                    <Kbd>Ctrl</Kbd>
                    <Kbd>K</Kbd>
                    <Kbd>?</Kbd>
                  </div>
                </div>
              </div>
            </div>
          </Surface>
        </section>

        {/* 3. 基础按钮、徽章、提示与进度 */}
        <section>
          <SectionLabel index="03" ruled aside="100% 向后兼容 11 个旧导出 + 新增扩展状态">
            基础原语与交互状态矩阵
          </SectionLabel>
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <Surface elevation="raised" padding="md" className="space-y-4">
              <p className="text-fine font-medium text-ink">Button 变体、尺寸与状态</p>
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="primary">Primary 主操作</Button>
                <Button variant="subtle">Subtle 次操作</Button>
                <Button variant="outline">Outline 描边</Button>
                <Button variant="ghost">Ghost 幽灵</Button>
                <Button variant="danger">Danger 危险</Button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="primary" size="xs">
                  xs 紧凑
                </Button>
                <Button variant="primary" size="sm" leftIcon={<SparklesIcon size="xs" />}>
                  sm 图标
                </Button>
                <Button variant="primary" size="md" loading>
                  loading 中
                </Button>
                <Button variant="outline" size="lg" disabled>
                  disabled 禁用
                </Button>
              </div>
              <Divider />
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <IconButton
                    label="收藏标记"
                    active={activeIconBtn}
                    onClick={() => setActiveIconBtn((v) => !v)}
                  >
                    <FlagIcon filled={activeIconBtn} size="sm" />
                  </IconButton>
                  <IconButton label="播放音频" variant="outline">
                    <PlayIcon size="sm" />
                  </IconButton>
                  <IconButton label="禁用按钮" variant="subtle" disabled>
                    <SettingsIcon size="sm" />
                  </IconButton>
                  <Spinner size="sm" />
                  <Spinner size="md" />
                </div>
                <Segmented options={['all', 'CET4', 'CET6'].map((v) => ({ label: v, value: v as 'all' | 'CET4' | 'CET6' }))} value={segVal} onChange={setSegVal} />
              </div>
            </Surface>

            <Surface elevation="raised" padding="md" className="space-y-4">
              <p className="text-fine font-medium text-ink">Badge、ProgressRing、Skeleton 与 Alert</p>
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="neutral">Neutral</Badge>
                <Badge tone="brand">Brand</Badge>
                <Badge tone="ok">正确 88%</Badge>
                <Badge tone="warn">估算分</Badge>
                <Badge tone="bad">需复盘</Badge>
                <Badge tone="sectionA">01 · SECTION A</Badge>
                <Badge tone="sectionB">02 · SECTION B</Badge>
                <Badge tone="sectionC">03 · SECTION C</Badge>
              </div>

              <div className="flex flex-wrap items-center gap-6">
                <ProgressRing value={86} size="md" tone="accent" label="总正确率" />
                <ProgressRing value={100} size="md" tone="ok" label="已完成" />
                <ProgressRing value={45} size="sm" tone="warn" label="听写进度" />
                <div className="min-w-44 flex-1">
                  <Skeleton variant="waveform" bars={20} />
                </div>
              </div>

              {alertVisible ? (
                <InlineAlert
                  tone="warn"
                  onDismiss={() => setAlertVisible(false)}
                  action={
                    <Button size="xs" variant="outline" onClick={() => toast.info('已同步设置')}>
                      立即核对
                    </Button>
                  }
                >
                  模考模式下听力原文与题干偏好处于锁定状态。
                </InlineAlert>
              ) : (
                <Button size="sm" variant="ghost" onClick={() => setAlertVisible(true)}>
                  重新显示行内提示条
                </Button>
              )}
            </Surface>
          </div>
        </section>

        {/* 4. 表单控件与顶层原语（Dialog / Popover / Tooltip / Toast） */}
        <section>
          <SectionLabel index="04" ruled aside="原生 <dialog> · Popover API + Anchor · Toast 队列">
            表单控件、Tabs 与顶层弹层交互
          </SectionLabel>
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <Surface elevation="raised" padding="md" className="space-y-4">
              <Input
                label="检索真题或关键词"
                placeholder="输入年份如 2025.12 或关键词…"
                value={inputVal}
                onChange={(e) => setInputVal(e.target.value)}
                leftIcon={<SearchIcon size="sm" />}
                hint="支持键盘快捷键 Ctrl+K 唤起全局命令面板"
              />
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Select
                  label="考试级别"
                  value={selectVal}
                  onChange={(e) => setSelectVal(e.target.value)}
                  options={[
                    { label: 'CET-6 大学英语六级', value: 'cet6' },
                    { label: 'CET-4 大学英语四级', value: 'cet4' }
                  ]}
                />
                <Slider
                  label="精听播放倍速"
                  min={0.5}
                  max={1.75}
                  step={0.05}
                  value={speed}
                  onValueChange={setSpeed}
                  valueText={`${speed.toFixed(2)}x`}
                />
              </div>
              <Textarea label="听写笔记 / 复盘备忘" placeholder="记录连读弱读或生词…" rows={2} />
              <div className="space-y-3 border-t border-line pt-3">
                <Switch
                  checked={switchA}
                  onCheckedChange={setSwitchA}
                  label="盲听模式（隐藏原文）"
                  description="练习时隐藏英文脚本，专注音频细节辨识"
                />
                <Switch
                  checked={switchB}
                  onCheckedChange={setSwitchB}
                  label="自动跟随当前句"
                  description="手动滚动后自动暂停跟随 3 秒"
                />
              </div>
            </Surface>

            <Surface elevation="raised" padding="md" className="space-y-5">
              <Tabs
                aria-label="组件分类演示"
                items={tabItems}
                value={tabVal}
                onChange={setTabVal}
              />

              <Divider label="Top-Layer 原生交互演示" />

              <div className="flex flex-wrap items-center gap-3">
                <Button variant="primary" onClick={() => setDialogOpen(true)}>
                  打开原生 Dialog
                </Button>

                <Popover
                  renderTrigger={(props) => (
                    <Button variant="outline" {...props}>
                      打开 Anchor Popover
                    </Button>
                  )}
                >
                  {({ close }) => (
                    <div className="w-60 space-y-2">
                      <p className="text-fine font-semibold text-ink">Popover API + Anchor</p>
                      <p className="text-caption leading-relaxed text-ink-3">
                        支持自动边界翻转（flip-block / flip-inline）与点击外部轻关闭。
                      </p>
                      <div className="flex justify-end">
                        <Button size="xs" variant="subtle" onClick={close}>
                          收起
                        </Button>
                      </div>
                    </div>
                  )}
                </Popover>

                <Tooltip content="按 Esc 可随时关闭，指针移入提示框不会消失（WCAG 1.4.13）">
                  {(triggerProps) => (
                    <Button variant="ghost" leftIcon={<HelpCircleIcon size="sm" />} {...triggerProps}>
                      悬停 / 聚焦 Tooltip
                    </Button>
                  )}
                </Tooltip>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" variant="subtle" onClick={() => toast.info('已保存草稿至本地')}>
                  Toast Info
                </Button>
                <Button
                  size="sm"
                  variant="subtle"
                  onClick={() => toast.success('已加入生词本', { title: '加入成功' })}
                >
                  Toast Success
                </Button>
                <Button size="sm" variant="subtle" onClick={() => toast.warn('网络离线，已切换本地缓存')}>
                  Toast Warn
                </Button>
                <Button size="sm" variant="subtle" onClick={() => toast.error('音频文件校验失败')}>
                  Toast Error
                </Button>
              </div>

              <EmptyState
                compact
                title="无错题记录"
                hint="完成真题交卷后，错题会自动归档到此处便于集中复习。"
              />
            </Surface>
          </div>
        </section>

        {/* 5. 统一本地 SVG 图标全集 */}
        <section>
          <SectionLabel index="05" ruled aside="viewBox 0 0 24 24 · strokeWidth 1.75 · 零 Emoji">
            统一本地 SVG 图标全集（{ICON_SHOWCASE.length} 个）
          </SectionLabel>
          <Surface elevation="raised" padding="md">
            <div className="grid grid-cols-3 gap-3 sm:grid-cols-5 md:grid-cols-7 lg:grid-cols-10">
              {ICON_SHOWCASE.map(({ name, Icon }) => (
                <div
                  key={name}
                  className="flex flex-col items-center justify-center gap-2 rounded-ctl border border-line bg-surface-sunken/50 p-3 text-ink-2"
                >
                  <Icon size="md" className="text-ink" />
                  <span className="w-full truncate text-center font-mono text-micro text-ink-3">
                    {name.replace(/Icon$/, '')}
                  </span>
                </div>
              ))}
            </div>
          </Surface>
        </section>
      </main>

      <Dialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        title="原生 <dialog> 模态框演示"
        description="使用 showModal()、@starting-style 进退场与 overscroll-behavior: contain"
        footer={
          <>
            <Button variant="ghost" onClick={() => setDialogOpen(false)}>
              取消
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                setDialogOpen(false)
                toast.success('已确认操作')
              }}
            >
              确认提交
            </Button>
          </>
        }
      >
        <p className="leading-relaxed">
          浏览器原生管理顶层渲染、焦点限制与 Esc / 点击遮罩轻关闭，无需手动维护 focus-trap。
        </p>
      </Dialog>
    </div>
  )
}

export default function DesignGalleryPage(props: DesignGalleryPageProps): React.JSX.Element {
  return <GalleryBody {...props} />
}
