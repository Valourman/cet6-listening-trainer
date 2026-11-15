import { usePlayerStore, PLAYBACK_RATES } from '../../stores/player.store'
import { playerEngine } from '../../lib/player-engine'
import { findNextStart, findPrevStart } from '../../lib/sentences'
import { formatClock } from '../../lib/format'
import { IconButton } from '../ui'
import { cn } from '../../lib/cn'

/** 单独抽出来的叶子组件：只有它订阅 currentTimeMs，父级控制条不订阅 */
function TimeCode(): React.JSX.Element {
  const currentTimeMs = usePlayerStore((s) => s.currentTimeMs)
  const durationMs = usePlayerStore((s) => s.durationMs)

  return (
    <div className="flex shrink-0 items-baseline gap-1 text-[13px] tnum">
      <span className="text-ink">{formatClock(currentTimeMs)}</span>
      <span className="text-ink-4">/</span>
      <span className="text-ink-3">{formatClock(durationMs)}</span>
    </div>
  )
}

interface PlayerControlsProps {
  /** 逐句时间轴（升序毫秒）。空数组代表这套卷还没有对齐数据，跳句按钮置灰 */
  sentenceStarts: number[]
  /** 是否允许暂停/播放 */
  canTogglePlay?: boolean
  /** 是否允许 seek（快退、快进、跳句） */
  canSeek?: boolean
  /** 是否允许调整倍速（模考锁定 1.0x） */
  canChangeRate?: boolean
  /** 控制条整体是否禁用置灰 */
  disabled?: boolean
}

export default function PlayerControls({
  sentenceStarts,
  canTogglePlay = true,
  canSeek = true,
  canChangeRate = true,
  disabled = false
}: PlayerControlsProps): React.JSX.Element {
  const playing = usePlayerStore((s) => s.playing)
  const rate = usePlayerStore((s) => s.rate)

  const hasSentences = sentenceStarts.length > 0

  const jumpSentence = (direction: -1 | 1): void => {
    if (!canSeek || disabled) return
    // 用 getState() 读当前时间：如果在组件里订阅 currentTimeMs，整个控制条会 10Hz 重渲染
    const currentMs = usePlayerStore.getState().currentTimeMs
    const target =
      direction === 1
        ? findNextStart(sentenceStarts, currentMs)
        : findPrevStart(sentenceStarts, currentMs)
    if (target === null) return
    usePlayerStore.getState().seek(target)
  }

  return (
    <div
      className={cn(
        'flex items-center gap-3 transition-opacity duration-200',
        disabled && 'pointer-events-none opacity-40 select-none'
      )}
    >
      <div className="flex shrink-0 items-center gap-0.5">
        <IconButton
          label="上一句（←）"
          disabled={!hasSentences || !canSeek || disabled}
          onClick={() => jumpSentence(-1)}
        >
          <PrevSentenceIcon />
        </IconButton>

        <IconButton
          label="后退 5 秒"
          disabled={!canSeek || disabled}
          onClick={() => {
            if (canSeek && !disabled) playerEngine.skipSeconds(-5)
          }}
        >
          <span className="relative flex items-center">
            <ReplayIcon />
            <span className="absolute inset-0 flex items-center justify-center pt-px text-[8px] font-semibold">
              5
            </span>
          </span>
        </IconButton>

        <button
          type="button"
          disabled={!canTogglePlay || disabled}
          onClick={() => {
            if (canTogglePlay && !disabled) playerEngine.togglePlay()
          }}
          aria-label={
            !canTogglePlay ? '全真模考连播中，不可暂停' : playing ? '暂停（空格）' : '播放（空格）'
          }
          title={
            !canTogglePlay ? '全真模考连播中，不可暂停' : playing ? '暂停（空格）' : '播放（空格）'
          }
          className={cn(
            'mx-1.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-white shadow-md transition-all duration-150',
            !canTogglePlay || disabled
              ? 'cursor-not-allowed bg-slate-400 opacity-60 shadow-none'
              : 'bg-gradient-to-tr from-brand-600 to-indigo-500 shadow-brand-500/25 hover:scale-105 hover:shadow-lg hover:shadow-brand-500/35 active:scale-95'
          )}
        >
          {playing ? <PauseIcon /> : <PlayIcon />}
        </button>

        <IconButton
          label="前进 5 秒"
          disabled={!canSeek || disabled}
          onClick={() => {
            if (canSeek && !disabled) playerEngine.skipSeconds(5)
          }}
        >
          <span className="relative flex items-center">
            <ForwardIcon />
            <span className="absolute inset-0 flex items-center justify-center pt-px text-[8px] font-semibold">
              5
            </span>
          </span>
        </IconButton>

        <IconButton
          label="下一句（→）"
          disabled={!hasSentences || !canSeek || disabled}
          onClick={() => jumpSentence(1)}
        >
          <NextSentenceIcon />
        </IconButton>
      </div>

      <TimeCode />

      {!hasSentences && (
        <span className="min-w-0 truncate text-[11px] text-warn">
          逐句时间轴尚未生成，跳句不可用
        </span>
      )}

      {/* 倍速控件：模考时锁定 1.0x */}
      {!canChangeRate ? (
        <div className="ml-auto flex shrink-0 items-center rounded-ctl bg-surface-sunken px-2.5 py-1 text-[11px] font-medium text-ink-3">
          1.0×
          <span className="ml-1 text-[10px] text-ink-4">锁定</span>
        </div>
      ) : (
        <div className="ml-auto flex shrink-0 items-center rounded-ctl bg-surface-sunken p-0.5">
          {PLAYBACK_RATES.map((value) => {
            const active = Math.abs(rate - value) < 1e-6
            return (
              <button
                key={value}
                type="button"
                onClick={() => usePlayerStore.getState().setRate(value)}
                aria-pressed={active}
                className={cn(
                  'h-6 rounded-[8px] px-2 text-[11px] tnum transition-colors',
                  active ? 'bg-surface text-ink shadow-card' : 'text-ink-3 hover:text-ink-2'
                )}
              >
                {value.toFixed(1)}×
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

function PlayIcon(): React.JSX.Element {
  return (
    <svg
      viewBox="0 0 24 24"
      className="ml-0.5 h-[18px] w-[18px]"
      fill="currentColor"
      aria-hidden="true"
    >
      <path d="M8 5.14v13.72a1 1 0 0 0 1.54.84l10.1-6.86a1 1 0 0 0 0-1.68L9.54 4.3A1 1 0 0 0 8 5.14Z" />
    </svg>
  )
}

function PauseIcon(): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="currentColor" aria-hidden="true">
      <rect x="6.5" y="5" width="4" height="14" rx="1.2" />
      <rect x="13.5" y="5" width="4" height="14" rx="1.2" />
    </svg>
  )
}

function ReplayIcon(): React.JSX.Element {
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-4 w-4"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M3 12a9 9 0 1 0 3.2-6.9" />
      <path d="M3 4.5V10h5.5" />
    </svg>
  )
}

function ForwardIcon(): React.JSX.Element {
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-4 w-4"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M21 12a9 9 0 1 1-3.2-6.9" />
      <path d="M21 4.5V10h-5.5" />
    </svg>
  )
}

function PrevSentenceIcon(): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor" aria-hidden="true">
      <rect x="4" y="5" width="2" height="14" rx="1" />
      <path d="M20 6.3v11.4a1 1 0 0 1-1.53.85l-8.7-5.7a1 1 0 0 1 0-1.7l8.7-5.7A1 1 0 0 1 20 6.3Z" />
    </svg>
  )
}

function NextSentenceIcon(): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor" aria-hidden="true">
      <rect x="18" y="5" width="2" height="14" rx="1" />
      <path d="M4 6.3v11.4a1 1 0 0 0 1.53.85l8.7-5.7a1 1 0 0 0 0-1.7l-8.7-5.7A1 1 0 0 0 4 6.3Z" />
    </svg>
  )
}
