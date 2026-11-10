import { Card, SectionLabel } from '../components/ui'
import { useSettingsStore } from '../stores/settings.store'
import { cn } from '../lib/cn'

interface ToggleRowProps {
  title: string
  description: string
  checked: boolean
  onChange: (checked: boolean) => void
}

function ToggleRow({ title, description, checked, onChange }: ToggleRowProps): React.JSX.Element {
  return (
    <div className="flex items-center justify-between gap-6 py-4 border-b border-line/60 last:border-0">
      <div className="min-w-0 flex-1">
        <h3 className="text-[14px] font-medium text-ink">{title}</h3>
        <p className="mt-1 text-[12px] leading-relaxed text-ink-3">{description}</p>
      </div>

      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={cn(
          'relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none',
          checked ? 'bg-brand-600' : 'bg-surface-sunken'
        )}
      >
        <span
          className={cn(
            'pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-sm ring-0 transition duration-200 ease-in-out',
            checked ? 'translate-x-5' : 'translate-x-0'
          )}
        />
      </button>
    </div>
  )
}

export default function SettingsPage(): React.JSX.Element {
  const { hideTranscript, setHideTranscript, hideStem, setHideStem } = useSettingsStore()

  return (
    <div className="space-y-6">
      <div>
        <SectionLabel>训练与展示偏好</SectionLabel>
        <Card className="mt-2 divide-y divide-line/60">
          <ToggleRow
            title="隐藏听力原文（盲听训练）"
            description="在播放和做题时不默认显示逐句听力原文，专注于耳朵辨音理解。面板中仍保留随时点开对照的查看按钮。"
            checked={hideTranscript}
            onChange={setHideTranscript}
          />
          <ToggleRow
            title="隐藏题目题干（考场真题模式）"
            description="在做题卡片与题目列表中隐藏题干，严格还原 CET-6 考试中试卷只印 A-D 选项、题干在音频中念出的考场形式。"
            checked={hideStem}
            onChange={setHideStem}
          />
        </Card>
      </div>

      <div>
        <SectionLabel>关于应用</SectionLabel>
        <Card className="mt-2 py-4">
          <div className="flex items-center justify-between text-[13px]">
            <span className="text-ink-2">CET6 听力训练助手</span>
            <span className="font-mono text-[12px] text-ink-3">v0.1.0 · 2026</span>
          </div>
          <p className="mt-2 text-[12px] leading-relaxed text-ink-4">
            真题精听 · 逐句同步 · 盲听精练 · 自动评分 · 错题回顾
          </p>
        </Card>
      </div>
    </div>
  )
}
