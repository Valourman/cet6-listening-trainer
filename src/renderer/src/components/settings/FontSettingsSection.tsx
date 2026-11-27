import { cn } from '../../lib/cn'
import {
  DEFAULT_READING_FONT_SCALE,
  DEFAULT_UI_FONT_SCALE,
  FONT_SCALE_STEP,
  MAX_READING_FONT_SCALE,
  MAX_UI_FONT_SCALE,
  MIN_READING_FONT_SCALE,
  MIN_UI_FONT_SCALE,
  useSettingsStore
} from '../../stores/settings.store'
import { Button, RefreshIcon, Slider } from '../ui'

const UI_PRESETS = [
  { label: '90%', value: 90 },
  { label: '100% 默认', value: 100 },
  { label: '110%', value: 110 },
  { label: '120%', value: 120 }
] as const

const READING_PRESETS = [
  { label: '小 90%', value: 90 },
  { label: '标准 100%', value: 100 },
  { label: '大 115%', value: 115 },
  { label: '特大 130%', value: 130 }
] as const

export function FontSettingsSection(): React.JSX.Element {
  const uiFontScale = useSettingsStore((s) => s.uiFontScale)
  const readingFontScale = useSettingsStore((s) => s.readingFontScale)
  const setUiFontScale = useSettingsStore((s) => s.setUiFontScale)
  const setReadingFontScale = useSettingsStore((s) => s.setReadingFontScale)
  const resetFontScales = useSettingsStore((s) => s.resetFontScales)

  const isCustomized =
    uiFontScale !== DEFAULT_UI_FONT_SCALE || readingFontScale !== DEFAULT_READING_FONT_SCALE

  const effectiveReadingPx = Math.round((16.5 * uiFontScale * readingFontScale) / 1000) / 10

  return (
    <div className="space-y-3 rounded-card border border-line bg-surface-sunken/70 p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-fine font-semibold text-ink">字体与界面大小</h3>
          <p className="text-micro text-ink-3">
            独立调节全应用界面缩放与听力/阅读正文大小，即时生效
          </p>
        </div>

        {isCustomized && (
          <Button
            variant="ghost"
            size="xs"
            leftIcon={<RefreshIcon size="xs" />}
            onClick={resetFontScales}
          >
            恢复默认
          </Button>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {/* 全局界面缩放 */}
        <div className="space-y-2 rounded-ctl border border-line bg-surface p-3">
          <Slider
            label="全局界面缩放"
            min={MIN_UI_FONT_SCALE}
            max={MAX_UI_FONT_SCALE}
            step={FONT_SCALE_STEP}
            value={uiFontScale}
            onValueChange={setUiFontScale}
            valueText={`${uiFontScale}%`}
          />
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="全局界面缩放预设">
            {UI_PRESETS.map((preset) => {
              const selected = uiFontScale === preset.value
              return (
                <button
                  key={preset.value}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setUiFontScale(preset.value)}
                  className={cn(
                    'min-h-6 rounded-pill border px-2 py-0.5 text-micro font-medium transition-colors',
                    selected
                      ? 'border-accent bg-accent-soft text-accent'
                      : 'border-line bg-surface-sunken text-ink-2 hover:border-line-strong hover:text-ink'
                  )}
                >
                  {preset.label}
                </button>
              )
            })}
          </div>
          <p className="text-micro leading-relaxed text-ink-3">
            等比缩放导航栏、按钮、卡片、标题与面板文字。
          </p>
        </div>

        {/* 阅读与做题正文大小 */}
        <div className="space-y-2 rounded-ctl border border-line bg-surface p-3">
          <Slider
            label="阅读与题目正文"
            min={MIN_READING_FONT_SCALE}
            max={MAX_READING_FONT_SCALE}
            step={FONT_SCALE_STEP}
            value={readingFontScale}
            onValueChange={setReadingFontScale}
            valueText={`${readingFontScale}%`}
          />
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="阅读与题目正文预设">
            {READING_PRESETS.map((preset) => {
              const selected = readingFontScale === preset.value
              return (
                <button
                  key={preset.value}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setReadingFontScale(preset.value)}
                  className={cn(
                    'min-h-6 rounded-pill border px-2 py-0.5 text-micro font-medium transition-colors',
                    selected
                      ? 'border-accent bg-accent-soft text-accent'
                      : 'border-line bg-surface-sunken text-ink-2 hover:border-line-strong hover:text-ink'
                  )}
                >
                  {preset.label}
                </button>
              )
            })}
          </div>
          <p className="text-micro leading-relaxed text-ink-3">
            仅调整听力原文、题干、选项与阅读文章字号（约 {effectiveReadingPx}px）。
          </p>
        </div>
      </div>

      {/* 实时排版预览 */}
      <div className="rounded-ctl border border-line bg-surface px-3.5 py-2.5">
        <div className="mb-1 flex items-center justify-between gap-2">
          <span className="font-mono text-micro uppercase tracking-wider text-ink-3">
            排版效果预览
          </span>
          <span className="tnum font-mono text-micro text-ink-3">
            界面 {uiFontScale}% · 正文 {readingFontScale}%
          </span>
        </div>
        <p lang="en" className="text-reading leading-[1.68] text-ink">
          Listeners are encouraged to focus on key contrasts rather than every single word.
        </p>
        <p className="mt-0.5 text-fine text-ink-3">
          对照中文：精听训练建议先把握转折与重读信息，再核对逐句细节。
        </p>
      </div>
    </div>
  )
}
