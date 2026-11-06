import { useEffect, useMemo, useState } from 'react'
import type { PaperDetail } from '@shared/types/domain'
import { buildAudioUrl } from '@shared/audio-url'
import { call } from '../lib/ipc'
import { playerEngine } from '../lib/player-engine'
import { findNextStart, findPrevStart, toSentenceStarts } from '../lib/sentences'
import { usePlayerStore } from '../stores/player.store'
import Waveform from '../components/player/Waveform'
import PlayerControls from '../components/player/PlayerControls'
import LoopControls from '../components/player/LoopControls'
import QuestionList from '../components/player/QuestionList'
import TranscriptPanel from '../components/transcript/TranscriptPanel'

interface PlayerPageProps {
  paperId: number
  onBack: () => void
}

type LoadState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; detail: PaperDetail }

export default function PlayerPage({ paperId, onBack }: PlayerPageProps): React.JSX.Element {
  const [state, setState] = useState<LoadState>({ status: 'loading' })
  const [audioError, setAudioError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    setState({ status: 'loading' })
    setAudioError(null)
    usePlayerStore.getState().reset()

    call(() => window.api.paper.detail(paperId))
      .then((detail) => {
        if (!cancelled) setState({ status: 'ready', detail })
      })
      .catch((error: unknown) => {
        if (cancelled) return
        setState({
          status: 'error',
          message: error instanceof Error ? error.message : String(error)
        })
      })

    return () => {
      cancelled = true
    }
  }, [paperId])

  const detail = state.status === 'ready' ? state.detail : null

  const sentenceStarts = useMemo(() => {
    if (!detail) return []
    return toSentenceStarts(detail.sections.flatMap((section) => section.transcripts))
  }, [detail])

  const audioUrl = detail?.audio ? buildAudioUrl(detail.audio.absolutePath) : null

  // 快捷键：挂载时绑定、卸载时解绑，绝不把监听漏在 window 上
  useEffect(() => {
    if (!detail || !audioUrl) return

    const jumpSentence = (direction: -1 | 1): void => {
      if (sentenceStarts.length === 0) return
      const currentMs = usePlayerStore.getState().currentTimeMs
      const target =
        direction === 1
          ? findNextStart(sentenceStarts, currentMs)
          : findPrevStart(sentenceStarts, currentMs)
      if (target === null) return
      usePlayerStore.getState().seek(target)
    }

    const onKeyDown = (event: KeyboardEvent): void => {
      const target = event.target as HTMLElement | null
      if (target) {
        const tag = target.tagName
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable) {
          return
        }
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return

      switch (event.key) {
        case ' ':
          // 必须拦默认行为：否则页面会滚动，焦点在按钮上还会额外触发一次 click
          event.preventDefault()
          playerEngine.togglePlay()
          break
        case 'ArrowLeft':
          event.preventDefault()
          jumpSentence(-1)
          break
        case 'ArrowRight':
          event.preventDefault()
          jumpSentence(1)
          break
        case '[':
          event.preventDefault()
          {
            const store = usePlayerStore.getState()
            store.markA(Math.round(store.currentTimeMs))
          }
          break
        case ']':
          event.preventDefault()
          {
            const store = usePlayerStore.getState()
            store.markB(Math.round(store.currentTimeMs))
          }
          break
        case 'Escape':
          event.preventDefault()
          usePlayerStore.getState().clearLoop()
          break
        default:
          break
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [detail, audioUrl, sentenceStarts])

  return (
    <div className="flex h-full flex-col bg-slate-50 text-slate-900">
      <header className="shrink-0 border-b border-slate-200 bg-white px-6 py-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="flex items-center gap-1 rounded-md px-2 py-1 text-sm text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800"
          >
            <svg
              viewBox="0 0 24 24"
              className="h-4 w-4"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M15 18l-6-6 6-6" />
            </svg>
            返回列表
          </button>

          <div className="h-4 w-px bg-slate-200" />

          <h1 className="truncate text-sm font-semibold text-slate-800">
            {detail
              ? `${detail.paper.year}年${detail.paper.month}月 第${detail.paper.setNo}套`
              : '加载中…'}
          </h1>
          {detail && (
            <span className="truncate text-xs text-slate-400" title={detail.paper.title}>
              {detail.paper.title} · {detail.paper.questionCount} 题
            </span>
          )}

          <div className="ml-auto flex items-center gap-3 text-[11px] text-slate-400">
            <span>
              <Kbd>空格</Kbd> 播放/暂停
            </span>
            <span>
              <Kbd>←</Kbd>
              <Kbd>→</Kbd> 跳句
            </span>
            <span>
              <Kbd>[</Kbd>
              <Kbd>]</Kbd> A/B 点
            </span>
            <span>
              <Kbd>Esc</Kbd> 清除
            </span>
          </div>
        </div>
      </header>

      <main className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
        {state.status === 'loading' && (
          <div className="flex h-64 items-center justify-center text-sm text-slate-400">
            正在载入试卷…
          </div>
        )}

        {state.status === 'error' && (
          <div className="mx-auto mt-10 max-w-lg rounded-xl border border-red-200 bg-red-50 p-5">
            <h2 className="text-sm font-semibold text-red-700">试卷加载失败</h2>
            <p className="mt-2 selectable break-words font-mono text-xs text-red-600">
              {state.message}
            </p>
            <button
              type="button"
              onClick={onBack}
              className="mt-4 rounded-md bg-white px-3 py-1.5 text-xs font-medium text-red-700 shadow-sm hover:bg-red-100"
            >
              返回列表
            </button>
          </div>
        )}

        {state.status === 'ready' && (
          <div className="mx-auto flex max-w-6xl flex-col gap-4">
            {!state.detail.audio || !audioUrl ? (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-5">
                <h2 className="text-sm font-semibold text-amber-800">这套试卷没有音频</h2>
                <p className="mt-1.5 text-xs text-amber-700">
                  数据库里缺少 audio_assets 记录，播放器无法工作。请重新执行导入流程。
                </p>
              </div>
            ) : (
              <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <Waveform
                  url={audioUrl}
                  peaks={state.detail.audio.peaks}
                  knownDurationMs={state.detail.audio.durationMs}
                  onError={(message) => setAudioError(message)}
                />

                {audioError && (
                  <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-600">
                    音频加载失败：{audioError}
                    <span className="ml-1 text-red-400">
                      （文件路径：{state.detail.audio.absolutePath}）
                    </span>
                  </div>
                )}

                <div className="mt-4">
                  <PlayerControls sentenceStarts={sentenceStarts} />
                </div>

                <div className="mt-3 border-t border-slate-100 pt-3">
                  <LoopControls />
                </div>
              </section>
            )}

            <TranscriptPanel sections={state.detail.sections} onSeek={seekTo} />

            <QuestionList sections={state.detail.sections} />
          </div>
        )}
      </main>
    </div>
  )
}

/** 模块级函数：身份恒定，不会让 TranscriptPanel 的 96 行因 props 变化而重渲染 */
function seekTo(ms: number): void {
  usePlayerStore.getState().seek(ms)
}

function Kbd({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <kbd className="mx-0.5 rounded border border-slate-200 bg-slate-50 px-1 py-0.5 font-mono text-[10px] text-slate-500">
      {children}
    </kbd>
  )
}
