import { usePlayerStore, PLAYBACK_RATES } from '../../stores/player.store'
import { playerEngine } from '../../lib/player-engine'
import { findNextStart, findPrevStart } from '../../lib/sentences'
import { formatClock } from '../../lib/format'

/** 单独抽出来的叶子组件：只有它订阅 currentTimeMs，父级控制条不订阅 */
function TimeCode(): React.JSX.Element {
  const currentTimeMs = usePlayerStore((s) => s.currentTimeMs)
  const durationMs = usePlayerStore((s) => s.durationMs)

  return (
    <div className="font-mono text-sm tabular-nums text-slate-600">
      <span className="text-slate-800">{formatClock(currentTimeMs)}</span>
      <span className="mx-1 text-slate-300">/</span>
      <span>{formatClock(durationMs)}</span>
    </div>
  )
}

interface PlayerControlsProps {
  /** 逐句时间轴（升序毫秒）。空数组代表这套卷还没有对齐数据，跳句按钮置灰 */
  sentenceStarts: number[]
}

export default function PlayerControls({ sentenceStarts }: PlayerControlsProps): React.JSX.Element {
  const playing = usePlayerStore((s) => s.playing)
  const rate = usePlayerStore((s) => s.rate)

  const hasSentences = sentenceStarts.length > 0

  const jumpSentence = (direction: -1 | 1): void => {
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
    <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
      <div className="flex items-center gap-1.5">
        <IconButton
          label="上一句（←）"
          disabled={!hasSentences}
          onClick={() => jumpSentence(-1)}
        >
          <PrevSentenceIcon />
        </IconButton>

        <IconButton label="后退 5 秒" onClick={() => playerEngine.skipSeconds(-5)}>
          <span className="relative flex items-center">
            <ReplayIcon />
            <span className="absolute inset-0 flex items-center justify-center pt-px text-[8px] font-bold">
              5
            </span>
          </span>
        </IconButton>

        <button
          type="button"
          onClick={() => playerEngine.togglePlay()}
          aria-label={playing ? '暂停（空格）' : '播放（空格）'}
          title={playing ? '暂停（空格）' : '播放（空格）'}
          className="mx-1 flex h-12 w-12 items-center justify-center rounded-full bg-brand-500 text-white shadow-sm transition-colors hover:bg-brand-600 active:scale-95"
        >
          {playing ? <PauseIcon /> : <PlayIcon />}
        </button>

        <IconButton label="前进 5 秒" onClick={() => playerEngine.skipSeconds(5)}>
          <span className="relative flex items-center">
            <ForwardIcon />
            <span className="absolute inset-0 flex items-center justify-center pt-px text-[8px] font-bold">
              5
            </span>
          </span>
        </IconButton>

        <IconButton
          label="下一句（→）"
          disabled={!hasSentences}
          onClick={() => jumpSentence(1)}
        >
          <NextSentenceIcon />
        </IconButton>
      </div>

      <div className="h-6 w-px bg-slate-200" />

      <TimeCode />

      <div className="h-6 w-px bg-slate-200" />

      <div className="flex items-center gap-1">
        <span className="mr-1 text-xs text-slate-400">倍速</span>
        {PLAYBACK_RATES.map((value) => {
          const active = Math.abs(rate - value) < 1e-6
          return (
            <button
              key={value}
              type="button"
              onClick={() => usePlayerStore.getState().setRate(value)}
              className={`rounded-md px-2 py-1 font-mono text-xs transition-colors ${
                active
                  ? 'bg-brand-500 font-semibold text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {value.toFixed(1)}×
            </button>
          )
        })}
      </div>

      {!hasSentences && (
        <span className="text-xs text-amber-600">逐句时间轴尚未生成，跳句不可用</span>
      )}
    </div>
  )
}

function IconButton({
  label,
  onClick,
  disabled,
  children
}: {
  label: string
  onClick: () => void
  disabled?: boolean
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className="flex h-9 w-9 items-center justify-center rounded-full text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 disabled:cursor-not-allowed disabled:text-slate-300 disabled:hover:bg-transparent"
    >
      {children}
    </button>
  )
}

function PlayIcon(): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" className="ml-0.5 h-5 w-5" fill="currentColor" aria-hidden="true">
      <path d="M8 5.14v13.72a1 1 0 0 0 1.54.84l10.1-6.86a1 1 0 0 0 0-1.68L9.54 4.3A1 1 0 0 0 8 5.14Z" />
    </svg>
  )
}

function PauseIcon(): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor" aria-hidden="true">
      <rect x="6.5" y="5" width="4" height="14" rx="1.2" />
      <rect x="13.5" y="5" width="4" height="14" rx="1.2" />
    </svg>
  )
}

function ReplayIcon(): React.JSX.Element {
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-5 w-5"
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
      className="h-5 w-5"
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
