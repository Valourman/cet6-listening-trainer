import { useEffect, useMemo } from 'react'
import type { AmbientDuckingMode } from '@shared/types/domain'
import { useShallow } from 'zustand/react/shallow'
import { cn } from '../../lib/cn'
import { useAmbientStore } from '../../stores/ambient.store'
import { DEFAULT_AMBIENT_TRACK_VOLUME, useSettingsStore } from '../../stores/settings.store'
import {
  AmbientSoundIcon,
  Badge,
  Button,
  ChevronDownIcon,
  Divider,
  FolderOpenIcon,
  Popover,
  RefreshIcon,
  Segmented,
  Slider,
  Spinner,
  Switch,
  type SegmentedOption
} from '../ui'

export interface AmbientMixerPopoverProps {
  /** 紧凑模式（用于精听页、模考考场顶栏，仅显示图标与激活点） */
  compact?: boolean
  className?: string
}

const DUCKING_MODE_OPTIONS: readonly SegmentedOption<AmbientDuckingMode>[] = [
  { value: 'duck', label: '自动压低' },
  { value: 'pause', label: '自动暂停' },
  { value: 'mix', label: '保持混音' }
]

const DUCKING_MODE_DESC: Record<AmbientDuckingMode, string> = {
  duck: '播放听力、错题原音或单词发音时，环境音自动压低至 30%',
  pause: '播放听力、错题原音或单词发音时暂停，结束后自动恢复',
  mix: '与真题听力、模考音频叠加混播，用于模拟考场抗干扰训练'
}

/** 顶栏白噪音与环境声场快捷混音面板 */
export function AmbientMixerPopover({
  compact = false,
  className
}: AmbientMixerPopoverProps): React.JSX.Element {
  const {
    tracks,
    tracksLoaded,
    loadingTracks,
    playing,
    foregroundActive,
    loadTracks,
    setPlaying,
    openFolder
  } = useAmbientStore(
    useShallow((s) => ({
      tracks: s.tracks,
      tracksLoaded: s.tracksLoaded,
      loadingTracks: s.loadingTracks,
      playing: s.playing,
      foregroundActive: s.foregroundActive,
      loadTracks: s.loadTracks,
      setPlaying: s.setPlaying,
      openFolder: s.openFolder
    }))
  )

  const {
    ambientMasterVolume,
    ambientDuckingMode,
    ambientTracks,
    setAmbientMasterVolume,
    setAmbientDuckingMode,
    setAmbientTrackState
  } = useSettingsStore(
    useShallow((s) => ({
      ambientMasterVolume: s.ambientMasterVolume,
      ambientDuckingMode: s.ambientDuckingMode,
      ambientTracks: s.ambientTracks,
      setAmbientMasterVolume: s.setAmbientMasterVolume,
      setAmbientDuckingMode: s.setAmbientDuckingMode,
      setAmbientTrackState: s.setAmbientTrackState
    }))
  )

  useEffect(() => {
    if (!tracksLoaded && !loadingTracks) {
      void loadTracks()
    }
  }, [tracksLoaded, loadingTracks, loadTracks])

  const activeTracksCount = useMemo(
    () => tracks.filter((t) => ambientTracks[t.id]?.enabled).length,
    [tracks, ambientTracks]
  )

  const isDucked = playing && foregroundActive && ambientDuckingMode !== 'mix'
  const isActuallyAudible = playing && activeTracksCount > 0

  const statusBadge = useMemo(() => {
    if (!playing) return { tone: 'neutral' as const, label: '已暂停' }
    if (activeTracksCount === 0) return { tone: 'warn' as const, label: '未选音轨' }
    if (foregroundActive && ambientDuckingMode === 'pause') {
      return { tone: 'warn' as const, label: '已避让' }
    }
    if (foregroundActive && ambientDuckingMode === 'duck') {
      return { tone: 'warn' as const, label: '已压低' }
    }
    return { tone: 'brand' as const, label: `播放中 · ${activeTracksCount} 轨` }
  }, [playing, activeTracksCount, foregroundActive, ambientDuckingMode])

  const triggerTitle = useMemo(() => {
    if (!playing) return '专注声场（已暂停，点击开启白噪音混音）'
    if (isDucked) {
      return ambientDuckingMode === 'pause'
        ? '专注声场（已避让前台音频）'
        : '专注声场（已自动压低音量）'
    }
    if (activeTracksCount > 0) {
      return `专注声场（播放中 · ${activeTracksCount} 条音轨）`
    }
    return '专注声场（请至少开启一条音轨）'
  }, [playing, isDucked, ambientDuckingMode, activeTracksCount])

  const triggerText = isActuallyAudible
    ? isDucked
      ? '声场避让'
      : `声场 · ${activeTracksCount}`
    : '声场'

  return (
    <Popover
      placement="bottom-end"
      aria-label="专注声场混音面板"
      className="w-80 p-3"
      renderTrigger={(triggerProps, { open }) => (
        <Button
          {...triggerProps}
          variant="outline"
          size="sm"
          aria-label={triggerTitle}
          title={triggerTitle}
          leftIcon={
            <AmbientSoundIcon
              size="sm"
              className={cn(
                'transition-colors duration-150',
                isActuallyAudible
                  ? isDucked
                    ? 'text-warn'
                    : 'text-accent'
                  : 'text-ink-2 group-hover:text-accent'
              )}
            />
          }
          rightIcon={
            compact ? undefined : (
              <ChevronDownIcon
                size="xs"
                className={cn(
                  'opacity-70 transition-opacity duration-150 motion-safe:transition-[transform,opacity] group-hover:opacity-100',
                  open && 'rotate-180 opacity-100'
                )}
              />
            )
          }
          className={cn(
            'group app-no-drag min-h-8 cursor-pointer',
            compact ? 'px-2' : 'px-2.5',
            open || isActuallyAudible
              ? 'border-accent/55 bg-accent-soft text-accent shadow-sm hover:border-accent/70 hover:bg-accent-soft hover:text-accent'
              : 'border-line-strong/55 bg-surface-sunken/70 text-ink shadow-sm hover:border-accent/50 hover:bg-accent-soft/75 hover:text-accent hover:shadow-sm active:border-accent/65 active:bg-accent-soft active:text-accent active:shadow-[inset_0_1px_2px_oklch(0_0_0/0.12)]',
            className
          )}
        >
          {!compact && (
            <span className="hidden min-[1140px]:inline">{triggerText}</span>
          )}
          {compact && isActuallyAudible && (
            <span
              aria-hidden="true"
              className={cn(
                'h-1.5 w-1.5 rounded-pill',
                isDucked ? 'bg-warn' : 'bg-accent'
              )}
            />
          )}
        </Button>
      )}
    >
      <div className="space-y-3">
        {/* 顶部总控栏 */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <span className="text-fine font-semibold text-ink">专注声场</span>
            <Badge tone={statusBadge.tone} className="px-2 py-0 text-micro leading-4">
              {statusBadge.label}
            </Badge>
          </div>
          <Switch
            checked={playing}
            onCheckedChange={setPlaying}
            aria-label="总开关：播放或暂停专注声场"
          />
        </div>

        {/* 总音量 */}
        <Slider
          label="总音量"
          min={0}
          max={100}
          step={1}
          value={ambientMasterVolume}
          valueText={`${ambientMasterVolume}%`}
          onValueChange={setAmbientMasterVolume}
        />

        <Divider />

        {/* 听力联动策略 */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-micro font-medium tracking-wider text-ink-3 uppercase">
              听力与发音联动
            </span>
          </div>
          <Segmented
            size="sm"
            fullWidth
            aria-label="听力与发音联动模式"
            options={DUCKING_MODE_OPTIONS}
            value={ambientDuckingMode}
            onChange={setAmbientDuckingMode}
          />
          <p className="text-micro leading-relaxed text-ink-3">
            {DUCKING_MODE_DESC[ambientDuckingMode]}
          </p>
        </div>

        <Divider />

        {/* 多音轨混音列表 */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-micro font-medium tracking-wider text-ink-3 uppercase">
              多轨混音
            </span>
            {playing && activeTracksCount === 0 && tracks.length > 0 && (
              <span className="text-micro text-warn">请至少开启一条音轨</span>
            )}
          </div>

          {loadingTracks && tracks.length === 0 ? (
            <div className="flex items-center justify-center gap-2 py-4 text-caption text-ink-3">
              <Spinner size="sm" />
              <span>正在扫描环境音轨…</span>
            </div>
          ) : tracks.length === 0 ? (
            <div className="rounded-ctl border border-dashed border-line-strong bg-surface-sunken px-3 py-3 text-center text-caption leading-relaxed text-ink-3">
              未检测到音频文件。可点击下方「打开音频目录」放入 .opus / .mp3 / .m4a 文件后刷新。
            </div>
          ) : (
            <div className="ui-scroll-shadows max-h-56 space-y-2.5 overflow-y-auto pr-0.5">
              {tracks.map((track) => {
                const pref = ambientTracks[track.id] ?? {
                  enabled: false,
                  volume: DEFAULT_AMBIENT_TRACK_VOLUME
                }
                return (
                  <div
                    key={track.id}
                    className={cn(
                      'rounded-ctl border px-2.5 py-2 transition-colors duration-150',
                      pref.enabled
                        ? 'border-accent/40 bg-accent-soft/35'
                        : 'border-line bg-surface-sunken/45'
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span className="truncate text-caption font-medium text-ink">
                          {track.name}
                        </span>
                        {track.isCustom && (
                          <Badge
                            tone="neutral"
                            className="shrink-0 px-1.5 py-0 text-micro leading-4"
                          >
                            自定义
                          </Badge>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <span className="tnum font-mono text-micro text-ink-3">
                          {pref.volume}%
                        </span>
                        <Switch
                          checked={pref.enabled}
                          aria-label={`开关音轨 ${track.name}`}
                          onCheckedChange={(checked) => {
                            setAmbientTrackState(track.id, { enabled: checked })
                            if (checked && !playing) {
                              setPlaying(true)
                            }
                          }}
                        />
                      </div>
                    </div>
                    <div className="mt-1.5">
                      <Slider
                        min={0}
                        max={100}
                        step={1}
                        value={pref.volume}
                        aria-label={`${track.name}音量`}
                        onValueChange={(vol) =>
                          setAmbientTrackState(track.id, { volume: vol })
                        }
                      />
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        <Divider />

        {/* 底部目录与刷新操作 */}
        <div className="flex items-center justify-between gap-2">
          <Button
            variant="ghost"
            size="xs"
            leftIcon={<FolderOpenIcon size="xs" />}
            onClick={() => void openFolder()}
          >
            打开音频目录
          </Button>
          <Button
            variant="ghost"
            size="xs"
            leftIcon={<RefreshIcon size="xs" />}
            disabled={loadingTracks}
            onClick={() => void loadTracks(true)}
          >
            {loadingTracks ? '扫描中…' : '刷新列表'}
          </Button>
        </div>
      </div>
    </Popover>
  )
}
