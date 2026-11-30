import { useShallow } from 'zustand/react/shallow'
import { cn } from '../../lib/cn'
import {
  DEFAULT_READING_FONT_SCALE,
  DEFAULT_READING_OPTION_FONT_SCALE,
  DEFAULT_READING_STEM_FONT_SCALE,
  FONT_SCALE_STEP,
  MAX_READING_FONT_SCALE,
  MAX_READING_OPTION_FONT_SCALE,
  MAX_READING_STEM_FONT_SCALE,
  MIN_READING_FONT_SCALE,
  MIN_READING_OPTION_FONT_SCALE,
  MIN_READING_STEM_FONT_SCALE,
  useSettingsStore
} from '../../stores/settings.store'
import {
  Button,
  Divider,
  IconButton,
  MinusIcon,
  PlusIcon,
  Popover,
  RefreshIcon,
  Slider,
  SlidersIcon
} from '../ui'

const READING_TYPOGRAPHY_PRESETS = [
  { label: '标准', reading: 100, stem: 100, option: 100 },
  { label: '舒适', reading: 105, stem: 110, option: 110 },
  { label: '大字', reading: 115, stem: 120, option: 120 },
  { label: '特大', reading: 125, stem: 135, option: 135 }
] as const

/** 阅读做题现场字号快捷调节 Popover（文章正文 / 题干 / 选项独立实时生效） */
export function ReadingTypographyPopover(): React.JSX.Element {
  const {
    readingFontScale,
    readingStemFontScale,
    readingOptionFontScale,
    setReadingFontScale,
    setReadingStemFontScale,
    setReadingOptionFontScale,
    resetReadingFontScales
  } = useSettingsStore(
    useShallow((s) => ({
      readingFontScale: s.readingFontScale,
      readingStemFontScale: s.readingStemFontScale,
      readingOptionFontScale: s.readingOptionFontScale,
      setReadingFontScale: s.setReadingFontScale,
      setReadingStemFontScale: s.setReadingStemFontScale,
      setReadingOptionFontScale: s.setReadingOptionFontScale,
      resetReadingFontScales: s.resetReadingFontScales
    }))
  )

  const isCustomized =
    readingFontScale !== DEFAULT_READING_FONT_SCALE ||
    readingStemFontScale !== DEFAULT_READING_STEM_FONT_SCALE ||
    readingOptionFontScale !== DEFAULT_READING_OPTION_FONT_SCALE

  const controls = [
    {
      key: 'stem',
      label: '阅读题干',
      hint: '约 16px 基准（含长篇匹配陈述句）',
      value: readingStemFontScale,
      min: MIN_READING_STEM_FONT_SCALE,
      max: MAX_READING_STEM_FONT_SCALE,
      defaultValue: DEFAULT_READING_STEM_FONT_SCALE,
      onChange: setReadingStemFontScale,
      decreaseLabel: '减小阅读题干字号',
      increaseLabel: '增大阅读题干字号'
    },
    {
      key: 'option',
      label: '阅读选项',
      hint: '约 15px 基准（含选词词卡与匹配按钮）',
      value: readingOptionFontScale,
      min: MIN_READING_OPTION_FONT_SCALE,
      max: MAX_READING_OPTION_FONT_SCALE,
      defaultValue: DEFAULT_READING_OPTION_FONT_SCALE,
      onChange: setReadingOptionFontScale,
      decreaseLabel: '减小阅读选项字号',
      increaseLabel: '增大阅读选项字号'
    },
    {
      key: 'passage',
      label: '文章正文',
      hint: '约 16.5px 基准（左栏阅读原文）',
      value: readingFontScale,
      min: MIN_READING_FONT_SCALE,
      max: MAX_READING_FONT_SCALE,
      defaultValue: DEFAULT_READING_FONT_SCALE,
      onChange: setReadingFontScale,
      decreaseLabel: '减小文章正文字号',
      increaseLabel: '增大文章正文字号'
    }
  ] as const

  return (
    <Popover
      placement="bottom-end"
      className="w-80 p-3.5"
      renderTrigger={(triggerProps, { open }) => (
        <Button
          {...triggerProps}
          size="xs"
          variant="outline"
          leftIcon={<SlidersIcon size="xs" />}
          aria-label="自定义阅读文章、题干与选项字号"
          title="自定义阅读文章、题干与选项字号"
          className={cn(
            'gap-1.5',
            (open || isCustomized) && 'border-accent/55 bg-accent-soft text-accent'
          )}
        >
          <span>字号</span>
          {isCustomized && (
            <span aria-hidden="true" className="h-1.5 w-1.5 rounded-pill bg-accent" />
          )}
        </Button>
      )}
    >
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-fine font-semibold text-ink">阅读字号设置</p>
            <p className="text-micro text-ink-3">题干、选项与正文独立调节，即时生效</p>
          </div>
          {isCustomized && (
            <Button
              size="xs"
              variant="ghost"
              leftIcon={<RefreshIcon size="xs" />}
              onClick={resetReadingFontScales}
            >
              恢复默认
            </Button>
          )}
        </div>

        <div className="grid grid-cols-4 gap-1.5" role="group" aria-label="阅读字号快捷预设">
          {READING_TYPOGRAPHY_PRESETS.map((preset) => {
            const active =
              readingFontScale === preset.reading &&
              readingStemFontScale === preset.stem &&
              readingOptionFontScale === preset.option
            return (
              <button
                key={preset.label}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setReadingFontScale(preset.reading)
                  setReadingStemFontScale(preset.stem)
                  setReadingOptionFontScale(preset.option)
                }}
                className={cn(
                  'min-h-7 cursor-pointer rounded-ctl border px-2 py-1 text-caption font-medium transition-colors',
                  active
                    ? 'border-accent bg-accent-soft text-accent'
                    : 'border-line bg-surface-sunken text-ink-2 hover:border-line-strong hover:text-ink'
                )}
              >
                {preset.label}
              </button>
            )
          })}
        </div>

        <Divider />

        <div className="space-y-2.5">
          {controls.map((item) => (
            <div
              key={item.key}
              className="space-y-1.5 rounded-ctl border border-line bg-surface-sunken/55 px-2.5 py-2"
            >
              <Slider
                label={item.label}
                min={item.min}
                max={item.max}
                step={FONT_SCALE_STEP}
                value={item.value}
                onValueChange={item.onChange}
                valueText={`${item.value}%`}
              />
              <div className="flex items-center justify-between gap-2">
                <span className="text-micro text-ink-3">{item.hint}</span>
                <div className="flex shrink-0 items-center gap-1">
                  <IconButton
                    label={item.decreaseLabel}
                    size="sm"
                    disabled={item.value <= item.min}
                    onClick={() => item.onChange(item.value - FONT_SCALE_STEP)}
                    className="h-6 w-6"
                  >
                    <MinusIcon size="xs" />
                  </IconButton>
                  <button
                    type="button"
                    title={`点击重置${item.label}为 100%`}
                    onClick={() => item.onChange(item.defaultValue)}
                    className="tnum min-w-10 cursor-pointer rounded-xs px-1 py-0.5 text-center font-mono text-micro text-ink-2 transition-colors hover:bg-accent-soft hover:text-accent"
                  >
                    100%
                  </button>
                  <IconButton
                    label={item.increaseLabel}
                    size="sm"
                    disabled={item.value >= item.max}
                    onClick={() => item.onChange(item.value + FONT_SCALE_STEP)}
                    className="h-6 w-6"
                  >
                    <PlusIcon size="xs" />
                  </IconButton>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </Popover>
  )
}
