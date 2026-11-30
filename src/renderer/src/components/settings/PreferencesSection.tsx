import { useShallow } from 'zustand/react/shallow'
import { useSettingsStore } from '../../stores/settings.store'
import { Badge, Divider, InlineAlert, Input, LockIcon, SectionLabel, Slider, Switch } from '../ui'

interface PreferencesSectionProps {
  lockPreferences: boolean
}

export function PreferencesSection({
  lockPreferences
}: PreferencesSectionProps): React.JSX.Element {
  const {
    hideTranscript,
    setHideTranscript,
    hideStem,
    setHideStem,
    highlightOptionFocus,
    setHighlightOptionFocus,
    clickWordLookup,
    setClickWordLookup,
    examTargetDate,
    setExamTargetDate,
    dailyGoalMinutes,
    setDailyGoalMinutes
  } = useSettingsStore(
    useShallow((s) => ({
      hideTranscript: s.hideTranscript,
      setHideTranscript: s.setHideTranscript,
      hideStem: s.hideStem,
      setHideStem: s.setHideStem,
      highlightOptionFocus: s.highlightOptionFocus,
      setHighlightOptionFocus: s.setHighlightOptionFocus,
      clickWordLookup: s.clickWordLookup,
      setClickWordLookup: s.setClickWordLookup,
      examTargetDate: s.examTargetDate,
      setExamTargetDate: s.setExamTargetDate,
      dailyGoalMinutes: s.dailyGoalMinutes,
      setDailyGoalMinutes: s.setDailyGoalMinutes
    }))
  )

  return (
    <section id="settings-group-preferences" className="space-y-4">
      <SectionLabel
        index="01"
        ruled
        aside={
          lockPreferences ? (
            <Badge tone="brand" className="gap-1">
              <LockIcon size="xs" />
              模考期间锁定
            </Badge>
          ) : (
            <Badge tone="ok">实时自动生效</Badge>
          )
        }
      >
        训练偏好
      </SectionLabel>

      {lockPreferences && (
        <InlineAlert tone="info">
          全真模考模式进行中，已自动强制开启盲听与隐藏题干，模考结束前不可修改。
        </InlineAlert>
      )}

      <Switch
        label="隐藏听力原文（盲听训练）"
        description="播放与做题时不默认显示逐句原文，面板中仍可随时点开对照。"
        checked={lockPreferences ? true : hideTranscript}
        disabled={lockPreferences}
        onCheckedChange={setHideTranscript}
      />

      <Switch
        label="隐藏题目题干（考场模式）"
        description="题干在音频中念出，界面只保留 A-D 选项，还原真实考场形式。"
        checked={lockPreferences ? true : hideStem}
        disabled={lockPreferences}
        onCheckedChange={setHideStem}
      />

      <Switch
        label="选项差异焦点词高亮（自主练习）"
        description="自主练习时淡化同题 4 个选项的共有骨架，突出各自独有核心实词，培养考场扫读习惯。"
        checked={lockPreferences ? false : highlightOptionFocus}
        disabled={lockPreferences}
        onCheckedChange={setHighlightOptionFocus}
      />

      <Switch
        label="选项点击查词（自主练习与复盘）"
        description="点击选项中任意英文单词或划选短语即可弹出释义与发音，不会误触改选答案。"
        checked={lockPreferences ? false : clickWordLookup}
        disabled={lockPreferences}
        onCheckedChange={setClickWordLookup}
      />

      <Divider />

      <SectionLabel index="01-B" ruled>
        备考计划与每日目标
      </SectionLabel>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Input
          label="目标四六级考期（倒计时）"
          type="date"
          value={examTargetDate}
          onChange={(e) => setExamTargetDate(e.target.value)}
          hint="设置后将在首页学习总控台实时展示距考试剩余天数"
        />

        <div className="space-y-1.5">
          <Slider
            label="每日专注时长目标"
            value={dailyGoalMinutes}
            valueText={`${dailyGoalMinutes} 分钟`}
            min={10}
            max={180}
            step={5}
            onValueChange={setDailyGoalMinutes}
          />
          <p className="text-caption text-ink-3">
            首页「今日学习总控台」将按此目标统计今日达标进度。
          </p>
        </div>
      </div>
    </section>
  )
}
