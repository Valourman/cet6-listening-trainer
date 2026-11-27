import { Suspense, lazy, useCallback, useEffect, useRef, useState, type MouseEvent } from 'react'
import { flushSync } from 'react-dom'
import type { AttemptMode, PaperSummary, StatsOverview } from '@shared/types/domain'
import { call } from './lib/ipc'
import { hasOpenModal, hasOtherOpenModal, isImeComposing, isTextInputTarget } from './lib/shortcuts'
import { applyThemeToDocument, resolveTheme } from './lib/theme'
import { useSettingsStore, type ThemePreference } from './stores/settings.store'
import {
  AppShell,
  CommandPalette,
  ErrorBoundary,
  PageLoadingState,
  ShortcutsHelpDialog,
  type CommandPaletteTabItem,
  type ContentWidth
} from './components/layout'
import {
  BarChartIcon,
  BookOpenIcon,
  Button,
  CompassIcon,
  FileTextIcon,
  LibraryIcon,
  PenLineIcon,
  TargetIcon,
  ToastProvider
} from './components/ui'
import PaperLibraryPage, {
  type LevelFilter,
  type StartSessionOptions,
  type StatusFilter
} from './pages/PaperLibraryPage'
import PlayerPage from './pages/PlayerPage'
import TopicDrillPage from './pages/TopicDrillPage'
import WrongBookPage from './pages/WrongBookPage'
import VocabPage from './pages/VocabPage'
import StatsPage from './pages/StatsPage'
import ResourcesPage from './pages/ResourcesPage'
import WritingTranslationPage from './pages/WritingTranslationPage'
import SettingsModal from './components/settings/SettingsModal'

const DesignGalleryPage = import.meta.env.DEV
  ? lazy(() => import('./pages/DesignGalleryPage'))
  : null

type Tab =
  | 'library'
  | 'topic'
  | 'writing-translation'
  | 'wrongbook'
  | 'vocab'
  | 'stats'
  | 'resources'

interface ActivePaperSession {
  paperId: number
  mode: AttemptMode
}

const TABS: (CommandPaletteTabItem & { id: Tab })[] = [
  {
    id: 'library',
    label: '真题库',
    shortcut: '1',
    keywords: 'library papers zhentiku 真题 试卷',
    icon: <LibraryIcon size="sm" />
  },
  {
    id: 'topic',
    label: '专项训练',
    shortcut: '2',
    keywords: 'topic drill zhuanxiang 主题 专项',
    icon: <TargetIcon size="sm" />
  },
  {
    id: 'writing-translation',
    label: '写作与翻译',
    shortcut: '3',
    keywords: 'writing translation xiezuo fanyi 写作 翻译',
    icon: <PenLineIcon size="sm" />
  },
  {
    id: 'wrongbook',
    label: '错题本',
    shortcut: '4',
    keywords: 'wrongbook cuotiben 错题 复习',
    icon: <FileTextIcon size="sm" />
  },
  {
    id: 'vocab',
    label: '生词本',
    shortcut: '5',
    keywords: 'vocab vocabulary shengciben 生词 单词',
    icon: <BookOpenIcon size="sm" />
  },
  {
    id: 'stats',
    label: '统计',
    shortcut: '6',
    keywords: 'stats statistics tongji 统计 图表 数据',
    icon: <BarChartIcon size="sm" />
  },
  {
    id: 'resources',
    label: '学习资源',
    shortcut: '7',
    keywords: 'resources ziyuan 资源 学习',
    icon: <CompassIcon size="sm" />
  }
]

const TAB_WIDTH: Record<Tab, ContentWidth> = {
  library: 'default',
  topic: 'default',
  'writing-translation': 'narrow',
  wrongbook: 'default',
  vocab: 'narrow',
  stats: 'default',
  resources: 'default'
}

const THEME_CYCLE: readonly ThemePreference[] = ['light', 'dark', 'system']
const THEME_LABEL: Record<ThemePreference, string> = {
  light: '浅色 Paper',
  dark: '深色 Ink',
  system: '跟随系统'
}

function isTabId(value: string): value is Tab {
  return TABS.some((t) => t.id === value)
}

const vtNodeTokens = new WeakMap<HTMLElement, string>()

function nextVtSeq(): string {
  const next = Number(document.documentElement.dataset.vtSeq || '0') + 1
  const token = String(next)
  document.documentElement.dataset.vtSeq = token
  return token
}

function bindVtNode(el: HTMLElement, vtName: string, token: string, list: HTMLElement[]): void {
  el.style.viewTransitionName = vtName
  vtNodeTokens.set(el, token)
  list.push(el)
}

function releaseVtNodes(list: HTMLElement[], token: string): void {
  for (const el of list) {
    if (vtNodeTokens.get(el) === token) {
      el.style.viewTransitionName = ''
      vtNodeTokens.delete(el)
    }
  }
}

export default function App(): React.JSX.Element {
  const [papers, setPapers] = useState<PaperSummary[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [activeSession, setActiveSession] = useState<ActivePaperSession | null>(null)
  const [sessionSubmitted, setSessionSubmitted] = useState(false)
  const [tab, setTab] = useState<Tab>('library')
  const [levelFilter, setLevelFilter] = useState<LevelFilter>('all')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [yearFilter, setYearFilter] = useState<'all' | number>('all')
  const [statsOverview, setStatsOverview] = useState<StatsOverview | null>(null)
  const [wtWorkspaceActive, setWtWorkspaceActive] = useState(false)
  const [isSettingsOpen, setIsSettingsOpen] = useState(false)
  const [isCommandOpen, setIsCommandOpen] = useState(false)
  const [isShortcutsOpen, setIsShortcutsOpen] = useState(false)
  const [devGalleryOpen, setDevGalleryOpen] = useState(
    () =>
      import.meta.env.DEV &&
      new URLSearchParams(window.location.search).get('dev') === 'gallery'
  )

  const theme = useSettingsStore((s) => s.theme)
  const setTheme = useSettingsStore((s) => s.setTheme)
  const sidebarCollapsed = useSettingsStore((s) => s.sidebarCollapsed)
  const toggleSidebar = useSettingsStore((s) => s.toggleSidebar)
  const lastPractice = useSettingsStore((s) => s.lastPractice)
  const setLastPractice = useSettingsStore((s) => s.setLastPractice)

  const commandDialogRef = useRef<HTMLDialogElement | null>(null)
  const loadSeqRef = useRef(0)
  const statsSeqRef = useRef(0)

  const loadPapers = useCallback(() => {
    const seq = ++loadSeqRef.current
    setError(null)
    call(() => window.api.paper.list())
      .then((list) => {
        if (seq === loadSeqRef.current) setPapers(list)
      })
      .catch((e: unknown) => {
        if (seq === loadSeqRef.current) {
          setError(e instanceof Error ? e.message : String(e))
        }
      })
  }, [])

  const loadStatsOverview = useCallback(() => {
    const seq = ++statsSeqRef.current
    call(() => window.api.stats.overview('7d'))
      .then((overview) => {
        if (seq === statsSeqRef.current) setStatsOverview(overview)
      })
      .catch(() => {
        // 统计卡片仅增强刊头信息，失败时静默降级不阻塞真题库主流程
      })
  }, [])

  const reloadLibrary = useCallback(() => {
    loadPapers()
    loadStatsOverview()
  }, [loadPapers, loadStatsOverview])

  useEffect(() => {
    loadPapers()
    loadStatsOverview()
  }, [loadPapers, loadStatsOverview])

  const cycleTheme = useCallback(
    (event?: MouseEvent<HTMLElement>) => {
      const current = useSettingsStore.getState().theme
      const idx = THEME_CYCLE.indexOf(current)
      const next = THEME_CYCLE[(idx + 1) % THEME_CYCLE.length]
      const resolvedCurrent = resolveTheme(current)
      const resolvedNext = resolveTheme(next)

      const reduceMotion =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

      if (
        resolvedCurrent === resolvedNext ||
        reduceMotion ||
        hasOpenModal() ||
        typeof document.startViewTransition !== 'function'
      ) {
        setTheme(next)
        return
      }

      let x = window.innerWidth - 160
      let y = 24
      if (event) {
        if (event.clientX > 0 || event.clientY > 0) {
          x = event.clientX
          y = event.clientY
        } else if (event.currentTarget) {
          const rect = event.currentTarget.getBoundingClientRect()
          x = rect.left + rect.width / 2
          y = rect.top + rect.height / 2
        }
      }

      const maxRadius = Math.hypot(
        Math.max(x, window.innerWidth - x),
        Math.max(y, window.innerHeight - y)
      )

      const token = nextVtSeq()
      document.documentElement.dataset.vtKind = 'theme'

      const clearKind = (): void => {
        if (
          document.documentElement.dataset.vtSeq === token &&
          document.documentElement.dataset.vtKind === 'theme'
        ) {
          delete document.documentElement.dataset.vtKind
        }
      }

      try {
        const transition = document.startViewTransition(() => {
          flushSync(() => {
            setTheme(next)
            applyThemeToDocument(next)
          })
        })
        transition.ready
          .then(() => {
            if (document.documentElement.dataset.vtSeq !== token) return
            document.documentElement.animate(
              {
                clipPath: [
                  `circle(0px at ${x}px ${y}px)`,
                  `circle(${maxRadius}px at ${x}px ${y}px)`
                ]
              },
              {
                duration: 380,
                easing: 'cubic-bezier(0.16, 1, 0.3, 1)',
                pseudoElement: '::view-transition-new(root)'
              }
            )
          })
          .catch(() => {})
        void transition.finished.then(clearKind, clearKind)
      } catch {
        clearKind()
        setTheme(next)
      }
    },
    [setTheme]
  )

  /** 基于 View Transitions API 的平滑页签切换（自动处理 reduced-motion 降级与 wtWorkspaceActive 复位） */
  const navigateTab = useCallback(
    (next: Tab) => {
      const leavingPlayer = activeSession !== null
      if (!leavingPlayer && next === tab) return

      const apply = (): void => {
        if (leavingPlayer) {
          setActiveSession(null)
          setSessionSubmitted(false)
        }
        setTab(next)
        if (next !== 'writing-translation') {
          setWtWorkspaceActive(false)
        }
      }

      const reduceMotion =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

      const focusHeading = (): void => {
        if (document.activeElement === document.body) {
          document.querySelector<HTMLElement>('main h1, h1[tabindex="-1"]')?.focus({ preventScroll: true })
        }
      }

      const token = nextVtSeq()
      delete document.documentElement.dataset.vtKind

      if (!reduceMotion && typeof document.startViewTransition === 'function') {
        const cleanup = (): void => {
          if (document.documentElement.dataset.vtSeq === token) {
            focusHeading()
          }
        }
        try {
          const transition = document.startViewTransition(() => {
            flushSync(apply)
          })
          void transition.ready.catch(() => {})
          void transition.updateCallbackDone.catch(() => {})
          void transition.finished.then(cleanup, cleanup)
        } catch {
          apply()
          queueMicrotask(cleanup)
        }
      } else {
        apply()
        queueMicrotask(() => {
          if (document.documentElement.dataset.vtSeq === token) {
            focusHeading()
          }
        })
      }

      if (leavingPlayer) {
        loadPapers()
        loadStatsOverview()
      }
    },
    [activeSession, tab, loadPapers, loadStatsOverview]
  )

  /** 招牌时刻 #1「进卷关灯」：持久化最近练习，并在条件满足时执行套卷标题 morph + Studio 暗场转场 */
  const startPaperSession = useCallback(
    (paperId: number, mode: AttemptMode, options?: StartSessionOptions) => {
      setLastPractice({
        paperId,
        mode,
        practicedAt: new Date().toISOString()
      })

      const reduceMotion =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

      const modalBlockingVt =
        hasOpenModal() ||
        Boolean(commandDialogRef.current?.getAnimations({ subtree: true }).length)

      const focusHeading = (): void => {
        if (document.activeElement === document.body) {
          document
            .querySelector<HTMLElement>('h1[tabindex="-1"], main h1')
            ?.focus({ preventScroll: true })
        }
      }

      const token = nextVtSeq()

      if (
        reduceMotion ||
        modalBlockingVt ||
        typeof document.startViewTransition !== 'function'
      ) {
        delete document.documentElement.dataset.vtKind
        setSessionSubmitted(false)
        setActiveSession({ paperId, mode })
        queueMicrotask(() => {
          if (document.documentElement.dataset.vtSeq === token) {
            focusHeading()
          }
        })
        return
      }

      const vtNodes: HTMLElement[] = []
      if (options?.vtTitleEl && options.vtTitleEl.isConnected) {
        bindVtNode(options.vtTitleEl, 'vt-paper-title', token, vtNodes)
      }
      if (
        options?.vtCardEl &&
        options.vtCardEl.isConnected &&
        options.vtCardEl !== options?.vtTitleEl
      ) {
        bindVtNode(options.vtCardEl, 'vt-paper-card', token, vtNodes)
      }
      document.documentElement.dataset.vtKind = 'enter-paper'

      const cleanup = (): void => {
        releaseVtNodes(vtNodes, token)
        if (document.documentElement.dataset.vtSeq === token) {
          if (document.documentElement.dataset.vtKind === 'enter-paper') {
            delete document.documentElement.dataset.vtKind
          }
          focusHeading()
        }
      }

      try {
        const transition = document.startViewTransition(() => {
          flushSync(() => {
            setSessionSubmitted(false)
            setActiveSession({ paperId, mode })
          })
        })
        void transition.ready.catch(() => {})
        void transition.updateCallbackDone.catch(() => {})
        void transition.finished.then(cleanup, cleanup)
      } catch {
        releaseVtNodes(vtNodes, token)
        if (
          document.documentElement.dataset.vtSeq === token &&
          document.documentElement.dataset.vtKind === 'enter-paper'
        ) {
          delete document.documentElement.dataset.vtKind
        }
        setSessionSubmitted(false)
        setActiveSession({ paperId, mode })
        queueMicrotask(() => {
          if (document.documentElement.dataset.vtSeq === token) {
            focusHeading()
          }
        })
      }
    },
    [setLastPractice]
  )

  // 交卷或退出播放器会改变最近得分与 7 日统计，平滑开灯返回列表并刷新
  const backToList = useCallback(() => {
    const leavingPaperId = activeSession?.paperId ?? null
    const reduceMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

    const focusHeading = (): void => {
      if (document.activeElement === document.body) {
        document
          .querySelector<HTMLElement>('h1[tabindex="-1"], main h1')
          ?.focus({ preventScroll: true })
      }
    }

    const token = nextVtSeq()

    if (
      !reduceMotion &&
      !hasOpenModal() &&
      typeof document.startViewTransition === 'function'
    ) {
      document.documentElement.dataset.vtKind = 'leave-paper'
      const vtNodes: HTMLElement[] = []
      const cleanup = (): void => {
        releaseVtNodes(vtNodes, token)
        if (document.documentElement.dataset.vtSeq === token) {
          if (document.documentElement.dataset.vtKind === 'leave-paper') {
            delete document.documentElement.dataset.vtKind
          }
          focusHeading()
        }
      }
      try {
        const transition = document.startViewTransition(() => {
          flushSync(() => {
            setSessionSubmitted(false)
            setActiveSession(null)
          })
          if (
            leavingPaperId !== null &&
            document.documentElement.dataset.vtSeq === token
          ) {
            const targetTitle = document.querySelector<HTMLElement>(
              `[data-paper-vt-title="${leavingPaperId}"]`
            )
            if (targetTitle && targetTitle.isConnected) {
              const rect = targetTitle.getBoundingClientRect()
              if (rect.height > 0 && rect.top >= 48 && rect.bottom <= window.innerHeight) {
                bindVtNode(targetTitle, 'vt-paper-title', token, vtNodes)
              }
            }
          }
        })
        void transition.ready.catch(() => {})
        void transition.updateCallbackDone.catch(() => {})
        void transition.finished.then(cleanup, cleanup)
      } catch {
        releaseVtNodes(vtNodes, token)
        if (
          document.documentElement.dataset.vtSeq === token &&
          document.documentElement.dataset.vtKind === 'leave-paper'
        ) {
          delete document.documentElement.dataset.vtKind
        }
        setSessionSubmitted(false)
        setActiveSession(null)
        queueMicrotask(() => {
          if (document.documentElement.dataset.vtSeq === token) {
            focusHeading()
          }
        })
      }
    } else {
      delete document.documentElement.dataset.vtKind
      setSessionSubmitted(false)
      setActiveSession(null)
      queueMicrotask(() => {
        if (document.documentElement.dataset.vtSeq === token) {
          focusHeading()
        }
      })
    }

    loadPapers()
    loadStatsOverview()
  }, [activeSession?.paperId, loadPapers, loadStatsOverview])

  // 全局快捷键：Ctrl/Cmd+K 命令面板、Ctrl/Cmd+1..7 主导航、? 帮助浮层、DEV Ctrl/Cmd+Shift+G
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (isImeComposing(e)) return

      // DEV 设计画廊快捷键
      if (
        import.meta.env.DEV &&
        (e.ctrlKey || e.metaKey) &&
        e.shiftKey &&
        !e.altKey &&
        e.key.toLowerCase() === 'g'
      ) {
        if (!hasOpenModal()) {
          e.preventDefault()
          setDevGalleryOpen((v) => !v)
        }
        return
      }

      if (devGalleryOpen) return

      // Ctrl/Cmd + K：命令面板开关（允许面板已打开且焦点在内部搜索框时二次按下关闭）
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') {
        if (hasOtherOpenModal(commandDialogRef.current)) return
        if (!isCommandOpen && isTextInputTarget(e.target)) return
        e.preventDefault()
        setIsCommandOpen((prev) => !prev)
        return
      }

      // Ctrl/Cmd + 1..7：切换 7 个主导航（模考答题中禁用、输入态/弹窗打开时禁用；交卷停留 ResultPage 时放行）
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key >= '1' && e.key <= '7') {
        if (activeSession?.mode === 'mock' && !sessionSubmitted) return
        if (isTextInputTarget(e.target) || hasOpenModal()) return
        const targetTab = TABS[Number(e.key) - 1]
        if (!targetTab) return
        e.preventDefault()
        navigateTab(targetTab.id)
        return
      }

      // ?：打开/关闭快捷键帮助浮层（禁止加 !e.shiftKey，因 ? 在美式键盘即 Shift+/）
      if (!e.ctrlKey && !e.metaKey && !e.altKey && (e.key === '?' || e.key === '？')) {
        if (isTextInputTarget(e.target)) return
        if (!isShortcutsOpen && hasOpenModal()) return
        e.preventDefault()
        setIsShortcutsOpen((prev) => !prev)
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [devGalleryOpen, isCommandOpen, isShortcutsOpen, activeSession, sessionSubmitted, navigateTab])

  const renderMainContent = (): React.JSX.Element => {
    if (DesignGalleryPage && devGalleryOpen) {
      return (
        <ErrorBoundary onGoHome={() => setDevGalleryOpen(false)} homeLabel="返回应用">
          <Suspense fallback={<PageLoadingState title="正在加载设计系统画廊…" />}>
            <DesignGalleryPage onExit={() => setDevGalleryOpen(false)} />
          </Suspense>
        </ErrorBoundary>
      )
    }

    if (activeSession !== null) {
      return (
        <>
          <ErrorBoundary onGoHome={backToList} homeLabel="返回真题库">
            <PlayerPage
              key={`${activeSession.paperId}-${activeSession.mode}`}
              paperId={activeSession.paperId}
              mode={activeSession.mode}
              initialPaper={papers?.find((p) => p.id === activeSession.paperId) ?? null}
              onBack={backToList}
              onGoWrongBook={() => navigateTab('wrongbook')}
              onOpenSettings={() => setIsSettingsOpen(true)}
              onSubmitted={() => setSessionSubmitted(true)}
            />
          </ErrorBoundary>
          <SettingsModal
            isOpen={isSettingsOpen}
            onClose={() => setIsSettingsOpen(false)}
            lockPreferences={activeSession.mode === 'mock' && !sessionSubmitted}
          />
        </>
      )
    }

    return (
      <>
        <AppShell
          tabs={TABS}
          active={tab}
          onTabChange={navigateTab}
          onOpenSettings={() => setIsSettingsOpen(true)}
          onOpenCommandPalette={() => setIsCommandOpen(true)}
          onOpenShortcuts={() => setIsShortcutsOpen(true)}
          sidebarCollapsed={sidebarCollapsed}
          onToggleSidebar={toggleSidebar}
          theme={theme}
          onCycleTheme={cycleTheme}
          onGoHome={() => navigateTab('library')}
          width={tab === 'writing-translation' && wtWorkspaceActive ? 'default' : TAB_WIDTH[tab]}
          devActions={
            import.meta.env.DEV ? (
              <Button
                size="sm"
                variant="outline"
                onClick={() => setDevGalleryOpen(true)}
                title="打开 Phase 2 设计画廊 (Ctrl+Shift+G)"
                className="min-h-8"
              >
                设计画廊
              </Button>
            ) : undefined
          }
        >
          {tab === 'library' && (
            <PaperLibraryPage
              papers={papers}
              error={error}
              levelFilter={levelFilter}
              onLevelFilterChange={setLevelFilter}
              statusFilter={statusFilter}
              onStatusFilterChange={setStatusFilter}
              yearFilter={yearFilter}
              onYearFilterChange={setYearFilter}
              statsOverview={statsOverview}
              lastPractice={lastPractice}
              onReload={reloadLibrary}
              onStartSession={startPaperSession}
            />
          )}
          {tab === 'topic' && (
            <TopicDrillPage onOpenSettings={() => setIsSettingsOpen(true)} />
          )}
          {tab === 'writing-translation' && (
            <WritingTranslationPage
              onOpenSettings={() => setIsSettingsOpen(true)}
              onWorkspaceActiveChange={setWtWorkspaceActive}
            />
          )}
          {tab === 'wrongbook' && (
            <WrongBookPage
              onGoLibrary={() => navigateTab('library')}
              onOpenSettings={() => setIsSettingsOpen(true)}
            />
          )}
          {tab === 'vocab' && <VocabPage onGoLibrary={() => navigateTab('library')} />}
          {tab === 'stats' && <StatsPage onGoLibrary={() => navigateTab('library')} />}
          {tab === 'resources' && <ResourcesPage />}
        </AppShell>

        <SettingsModal
          isOpen={isSettingsOpen}
          onClose={() => setIsSettingsOpen(false)}
          lockPreferences={false}
        />
      </>
    )
  }

  return (
    <ToastProvider>
      {renderMainContent()}

      {!devGalleryOpen && (
        <>
          <CommandPalette
            open={isCommandOpen}
            onClose={() => setIsCommandOpen(false)}
            dialogRef={commandDialogRef}
            tabs={TABS}
            activeTab={tab}
            papers={papers}
            inPlayer={activeSession !== null}
            activeSessionMode={sessionSubmitted ? undefined : activeSession?.mode}
            onNavigateTab={(nextId) => {
              if (isTabId(nextId)) navigateTab(nextId)
            }}
            onStartPaper={startPaperSession}
            onCycleTheme={cycleTheme}
            themeLabel={THEME_LABEL[theme]}
            onToggleSidebar={toggleSidebar}
            sidebarCollapsed={sidebarCollapsed}
            onOpenSettings={() => setIsSettingsOpen(true)}
            onOpenShortcuts={() => setIsShortcutsOpen(true)}
            onOpenDevGallery={
              import.meta.env.DEV ? () => setDevGalleryOpen(true) : undefined
            }
          />
          <ShortcutsHelpDialog
            open={isShortcutsOpen}
            onClose={() => setIsShortcutsOpen(false)}
          />
        </>
      )}
    </ToastProvider>
  )
}
