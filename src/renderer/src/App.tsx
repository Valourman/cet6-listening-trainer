import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent
} from 'react'
import type {
  AttemptMode,
  MockExamPayload,
  MockScoreReportData,
  PaperSummary,
  StatsOverview
} from '@shared/types/domain'
import { call } from './lib/ipc'
import { hasOpenModal, hasOtherOpenModal, isImeComposing, isTextInputTarget } from './lib/shortcuts'
import { applyCurrentStoreTheme, getSystemDarkMode, resolveActiveTheme } from './lib/theme'
import type { ThemeMode } from './lib/theme-engine'
import { getAllThemes } from './lib/theme-presets'
import {
  bindVtNode,
  releaseVtNodes,
  resolveTabDirection,
  runCircularThemeTransition,
  runViewTransition
} from './lib/view-transition'
import { useSettingsStore } from './stores/settings.store'
import {
  AppShell,
  CommandPalette,
  ErrorBoundary,
  PageLoadingState,
  ShortcutsHelpDialog,
  ThemeQuickSwitcher,
  type CommandPaletteTabItem,
  type ContentWidth
} from './components/layout'
import {
  BarChartIcon,
  BookOpenIcon,
  BookmarkIcon,
  Button,
  ClockIcon,
  CompassIcon,
  FileTextIcon,
  HeadphonesIcon,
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
import ReadingLibraryPage from './pages/ReadingLibraryPage'
import MockExamPage from './pages/MockExamPage'
import MockExamArena from './components/mock-exam/MockExamArena'
import SettingsModal, { type SettingsGroup } from './components/settings/SettingsModal'

const DesignGalleryPage = import.meta.env.DEV
  ? lazy(() => import('./pages/DesignGalleryPage'))
  : null

type Tab =
  | 'library'
  | 'topic'
  | 'reading'
  | 'writing-translation'
  | 'mock-exam'
  | 'vocab'
  | 'wrongbook'
  | 'stats'
  | 'resources'

interface ActivePaperSession {
  paperId: number
  mode: AttemptMode
}

const TABS: (CommandPaletteTabItem & { id: Tab })[] = [
  {
    id: 'library',
    label: '听力真题',
    group: '真题备考',
    shortcut: '1',
    keywords: 'library papers zhentiku tingli 真题库 真题 试卷 听力',
    icon: <HeadphonesIcon size="sm" />
  },
  {
    id: 'topic',
    label: '听力专项',
    group: '真题备考',
    shortcut: '2',
    keywords: 'topic drill zhuanxiang tingli 专项训练 主题 专项 听力',
    icon: <TargetIcon size="sm" />
  },
  {
    id: 'reading',
    label: '阅读理解',
    group: '真题备考',
    shortcut: '3',
    keywords: 'reading yuedu 阅读 选词 长篇匹配 仔细阅读',
    icon: <FileTextIcon size="sm" />
  },
  {
    id: 'writing-translation',
    label: '写作翻译',
    group: '真题备考',
    shortcut: '4',
    keywords: 'writing translation xiezuo fanyi 写作与翻译 写作 翻译',
    icon: <PenLineIcon size="sm" />
  },
  {
    id: 'mock-exam',
    label: '全真模考',
    group: '真题备考',
    shortcut: '5',
    keywords: 'mock exam mokao 全真 模考 710 整卷',
    icon: <ClockIcon size="sm" />
  },
  {
    id: 'vocab',
    label: '词汇中心',
    group: '巩固复盘',
    shortcut: '6',
    keywords: 'vocab vocabulary shengciben 生词 单词 词书 背诵 词汇',
    icon: <BookOpenIcon size="sm" />
  },
  {
    id: 'wrongbook',
    label: '错题本',
    group: '巩固复盘',
    shortcut: '7',
    keywords: 'wrongbook cuotiben 错题 错题本 复习 复盘',
    icon: <BookmarkIcon size="sm" />
  },
  {
    id: 'stats',
    label: '学习统计',
    group: '数据与工具',
    shortcut: '8',
    keywords: 'stats statistics tongji 统计 学习统计 图表 数据',
    icon: <BarChartIcon size="sm" />
  },
  {
    id: 'resources',
    label: '学习资源',
    group: '数据与工具',
    shortcut: '9',
    keywords: 'resources ziyuan 资源 学习',
    icon: <CompassIcon size="sm" />
  }
]

const TAB_WIDTH: Record<Tab, ContentWidth> = {
  library: 'default',
  topic: 'default',
  reading: 'default',
  'writing-translation': 'narrow',
  'mock-exam': 'default',
  vocab: 'default',
  wrongbook: 'default',
  stats: 'default',
  resources: 'default'
}

const THEME_MODE_CYCLE: readonly ThemeMode[] = ['light', 'dark', 'system']
const THEME_MODE_LABEL: Record<ThemeMode, string> = {
  light: '浅色模式',
  dark: '深色模式',
  system: '跟随系统'
}

function isTabId(value: string): value is Tab {
  return TABS.some((t) => t.id === value)
}

function focusMainHeading(): void {
  if (document.activeElement === document.body) {
    document
      .querySelector<HTMLElement>('h1[tabindex="-1"], main h1')
      ?.focus({ preventScroll: true })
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
  const [readingWorkspaceActive, setReadingWorkspaceActive] = useState(false)
  const [mockArenaPayload, setMockArenaPayload] = useState<MockExamPayload | null>(null)
  const [pendingMockReport, setPendingMockReport] = useState<MockScoreReportData | null>(null)
  const [mockReviewWide, setMockReviewWide] = useState(false)
  const [incompleteMockTitle, setIncompleteMockTitle] = useState<string | null>(null)
  const mockArenaActive = mockArenaPayload !== null
  const [isSettingsOpen, setIsSettingsOpen] = useState(false)
  const [settingsInitialGroup, setSettingsInitialGroup] = useState<SettingsGroup>('preferences')
  const [isCommandOpen, setIsCommandOpen] = useState(false)
  const [isShortcutsOpen, setIsShortcutsOpen] = useState(false)
  const [systemIsDark, setSystemIsDark] = useState<boolean>(() => getSystemDarkMode())
  const [devGalleryOpen, setDevGalleryOpen] = useState(
    () =>
      import.meta.env.DEV &&
      new URLSearchParams(window.location.search).get('dev') === 'gallery'
  )

  const themeMode = useSettingsStore((s) => s.themeMode)
  const preferredLightThemeId = useSettingsStore((s) => s.preferredLightThemeId)
  const preferredDarkThemeId = useSettingsStore((s) => s.preferredDarkThemeId)
  const customThemes = useSettingsStore((s) => s.customThemes)
  const setThemeMode = useSettingsStore((s) => s.setThemeMode)
  const selectTheme = useSettingsStore((s) => s.selectTheme)
  const sidebarCollapsed = useSettingsStore((s) => s.sidebarCollapsed)
  const toggleSidebar = useSettingsStore((s) => s.toggleSidebar)
  const readingFontScale = useSettingsStore((s) => s.readingFontScale)
  const setReadingFontScale = useSettingsStore((s) => s.setReadingFontScale)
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

  const refreshIncompleteMock = useCallback(() => {
    call(() => window.api.mock.listPapers())
      .then((res) => {
        setIncompleteMockTitle(res.incompleteSession?.title ?? null)
      })
      .catch(() => {})
  }, [])

  const reloadLibrary = useCallback(() => {
    loadPapers()
    loadStatsOverview()
    refreshIncompleteMock()
  }, [loadPapers, loadStatsOverview, refreshIncompleteMock])

  useEffect(() => {
    loadPapers()
    loadStatsOverview()
    refreshIncompleteMock()
  }, [loadPapers, loadStatsOverview, refreshIncompleteMock])

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const mql = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = (e: MediaQueryListEvent): void => {
      setSystemIsDark(e.matches)
    }
    setSystemIsDark(mql.matches)
    mql.addEventListener('change', onChange)
    return () => mql.removeEventListener('change', onChange)
  }, [])

  const allThemes = useMemo(() => getAllThemes(customThemes), [customThemes])

  const activeTheme = useMemo(
    () =>
      resolveActiveTheme(
        { themeMode, preferredLightThemeId, preferredDarkThemeId, customThemes },
        systemIsDark
      ),
    [themeMode, preferredLightThemeId, preferredDarkThemeId, customThemes, systemIsDark]
  )

  const themeModeLabel = `${THEME_MODE_LABEL[themeMode]} · ${activeTheme.shortName}`

  const openSettings = useCallback((group: SettingsGroup = 'preferences') => {
    setSettingsInitialGroup(group)
    setIsSettingsOpen(true)
  }, [])

  const handleSelectThemeMode = useCallback(
    (nextMode: ThemeMode, event?: MouseEvent<HTMLElement>) => {
      const state = useSettingsStore.getState()
      const dark = getSystemDarkMode()
      const currentEntry = resolveActiveTheme(state, dark)
      const nextEntry = resolveActiveTheme({ ...state, themeMode: nextMode }, dark)

      if (currentEntry.id === nextEntry.id) {
        setThemeMode(nextMode)
        return
      }

      runCircularThemeTransition({
        event,
        update: () => {
          setThemeMode(nextMode)
          applyCurrentStoreTheme()
        }
      })
    },
    [setThemeMode]
  )

  const handleSelectTheme = useCallback(
    (themeId: string, event?: MouseEvent<HTMLElement>) => {
      const state = useSettingsStore.getState()
      const currentEntry = resolveActiveTheme(state, getSystemDarkMode())
      if (currentEntry.id === themeId) {
        selectTheme(themeId)
        return
      }

      runCircularThemeTransition({
        event,
        update: () => {
          selectTheme(themeId)
          applyCurrentStoreTheme()
        }
      })
    },
    [selectTheme]
  )

  const cycleThemeMode = useCallback(() => {
    const current = useSettingsStore.getState().themeMode
    const idx = THEME_MODE_CYCLE.indexOf(current)
    const next = THEME_MODE_CYCLE[(idx + 1) % THEME_MODE_CYCLE.length]
    handleSelectThemeMode(next)
  }, [handleSelectThemeMode])

  /** 基于 View Transitions API 的方向性平滑页签切换（自动处理 reduced-motion 降级与 wtWorkspaceActive 复位） */
  const navigateTab = useCallback(
    (next: Tab) => {
      const leavingPlayer = activeSession !== null
      if (!leavingPlayer && next === tab) return

      const fromIdx = TABS.findIndex((t) => t.id === tab)
      const toIdx = TABS.findIndex((t) => t.id === next)
      const direction = leavingPlayer ? undefined : resolveTabDirection(fromIdx, toIdx)

      runViewTransition({
        kind: leavingPlayer ? 'leave-paper' : 'tab',
        direction,
        update: () => {
          if (leavingPlayer) {
            setActiveSession(null)
            setSessionSubmitted(false)
          }
          setTab(next)
          if (next !== 'writing-translation') {
            setWtWorkspaceActive(false)
          }
          if (next !== 'reading') {
            setReadingWorkspaceActive(false)
          }
          if (next !== 'mock-exam') {
            setMockReviewWide(false)
          }
        },
        onFinish: focusMainHeading
      })

      if (leavingPlayer) {
        loadPapers()
        loadStatsOverview()
      }
      if (next === 'library') {
        refreshIncompleteMock()
      }
    },
    [activeSession, tab, loadPapers, loadStatsOverview, refreshIncompleteMock]
  )

  /** 招牌时刻 #1「进卷关灯」：持久化最近练习，并在条件满足时执行套卷标题 morph + Studio 暗场转场 */
  const startPaperSession = useCallback(
    (paperId: number, mode: AttemptMode, options?: StartSessionOptions) => {
      setLastPractice({
        paperId,
        mode,
        practicedAt: new Date().toISOString()
      })

      const modalBlockingVt =
        hasOpenModal() ||
        Boolean(commandDialogRef.current?.getAnimations({ subtree: true }).length)

      if (modalBlockingVt) {
        setSessionSubmitted(false)
        setActiveSession({ paperId, mode })
        queueMicrotask(focusMainHeading)
        return
      }

      const vtNodes: HTMLElement[] = []
      const preToken = String(Number(document.documentElement.dataset.vtSeq || '0') + 1)
      if (options?.vtTitleEl && options.vtTitleEl.isConnected) {
        bindVtNode(options.vtTitleEl, 'vt-paper-title', preToken, vtNodes)
      }
      if (
        options?.vtCardEl &&
        options.vtCardEl.isConnected &&
        options.vtCardEl !== options?.vtTitleEl
      ) {
        bindVtNode(options.vtCardEl, 'vt-paper-card', preToken, vtNodes)
      }

      runViewTransition({
        kind: 'enter-paper',
        update: () => {
          setSessionSubmitted(false)
          setActiveSession({ paperId, mode })
        },
        onFinish: () => {
          releaseVtNodes(vtNodes, preToken)
          focusMainHeading()
        }
      })
    },
    [setLastPractice]
  )

  // 交卷或退出播放器会改变最近得分与 7 日统计，平滑开灯返回列表并刷新
  const backToList = useCallback(() => {
    const leavingPaperId = activeSession?.paperId ?? null
    const vtNodes: HTMLElement[] = []
    let boundToken = ''

    runViewTransition({
      kind: 'leave-paper',
      update: () => {
        setSessionSubmitted(false)
        setActiveSession(null)
      },
      afterUpdate: (token) => {
        boundToken = token
        if (leavingPaperId === null) return
        const targetTitle = document.querySelector<HTMLElement>(
          `[data-paper-vt-title="${leavingPaperId}"]`
        )
        if (targetTitle && targetTitle.isConnected) {
          const rect = targetTitle.getBoundingClientRect()
          if (rect.height > 0 && rect.top >= 48 && rect.bottom <= window.innerHeight) {
            bindVtNode(targetTitle, 'vt-paper-title', token, vtNodes)
          }
        }
      },
      onFinish: () => {
        if (boundToken) releaseVtNodes(vtNodes, boundToken)
        focusMainHeading()
      }
    })

    loadPapers()
    loadStatsOverview()
  }, [activeSession?.paperId, loadPapers, loadStatsOverview])

  // 全局快捷键：Ctrl/Cmd+K 命令面板、Ctrl/Cmd+1..9 主导航、? 帮助浮层、DEV Ctrl/Cmd+Shift+G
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

      // Ctrl/Cmd + 1..9：切换主导航（模考答题中禁用、输入态/弹窗打开时禁用；交卷停留 ResultPage 时放行）
      if (
        (e.ctrlKey || e.metaKey) &&
        !e.shiftKey &&
        !e.altKey &&
        e.key.length === 1 &&
        e.key >= '1' &&
        e.key <= String(TABS.length)
      ) {
        if ((activeSession?.mode === 'mock' && !sessionSubmitted) || mockArenaActive) return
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
  }, [
    devGalleryOpen,
    isCommandOpen,
    isShortcutsOpen,
    activeSession,
    sessionSubmitted,
    mockArenaActive,
    navigateTab
  ])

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
          <ErrorBoundary onGoHome={backToList} homeLabel="返回听力真题">
            <PlayerPage
              key={`${activeSession.paperId}-${activeSession.mode}`}
              paperId={activeSession.paperId}
              mode={activeSession.mode}
              initialPaper={papers?.find((p) => p.id === activeSession.paperId) ?? null}
              onBack={backToList}
              onGoWrongBook={() => navigateTab('wrongbook')}
              onOpenSettings={() => openSettings('preferences')}
              onSubmitted={() => setSessionSubmitted(true)}
            />
          </ErrorBoundary>
          <SettingsModal
            isOpen={isSettingsOpen}
            onClose={() => setIsSettingsOpen(false)}
            lockPreferences={activeSession.mode === 'mock' && !sessionSubmitted}
            initialGroup={settingsInitialGroup}
          />
        </>
      )
    }

    if (mockArenaPayload !== null) {
      return (
        <>
          <ErrorBoundary
            onGoHome={() => {
              setMockArenaPayload(null)
              setTab('library')
              refreshIncompleteMock()
            }}
            homeLabel="返回听力真题"
          >
            <MockExamArena
              key={mockArenaPayload.sessionId}
              payload={mockArenaPayload}
              onOpenSettings={() => openSettings('ai')}
              onExitArena={() => {
                setMockArenaPayload(null)
                setTab('mock-exam')
                refreshIncompleteMock()
              }}
              onSubmitted={(report) => {
                setMockArenaPayload(null)
                setPendingMockReport(report)
                setTab('mock-exam')
                setIncompleteMockTitle(null)
              }}
            />
          </ErrorBoundary>
          <SettingsModal
            isOpen={isSettingsOpen}
            onClose={() => setIsSettingsOpen(false)}
            lockPreferences={true}
            initialGroup={settingsInitialGroup}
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
          onOpenSettings={() => openSettings('preferences')}
          onOpenCommandPalette={() => setIsCommandOpen(true)}
          onOpenShortcuts={() => setIsShortcutsOpen(true)}
          commandOpen={isCommandOpen}
          shortcutsOpen={isShortcutsOpen}
          settingsOpen={isSettingsOpen}
          sidebarCollapsed={sidebarCollapsed}
          onToggleSidebar={toggleSidebar}
          themeSwitcher={
            <ThemeQuickSwitcher
              themeMode={themeMode}
              activeTheme={activeTheme}
              preferredLightThemeId={preferredLightThemeId}
              preferredDarkThemeId={preferredDarkThemeId}
              customThemes={customThemes}
              readingFontScale={readingFontScale}
              onChangeReadingFontScale={setReadingFontScale}
              onSelectMode={handleSelectThemeMode}
              onSelectTheme={handleSelectTheme}
              onOpenAppearanceSettings={() => openSettings('appearance')}
            />
          }
          onGoHome={() => navigateTab('library')}
          width={
            (tab === 'reading' && readingWorkspaceActive) ||
            (tab === 'mock-exam' && mockReviewWide)
              ? 'wide'
              : tab === 'writing-translation' && wtWorkspaceActive
                ? 'default'
                : TAB_WIDTH[tab]
          }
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
            <div className="space-y-4">
              {incompleteMockTitle && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-warn/45 bg-warn-soft/25 px-4 py-3">
                  <span className="text-fine text-ink">
                    检测到未完成的全真整卷模考：<strong>{incompleteMockTitle}</strong>
                  </span>
                  <div className="flex items-center gap-2">
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={() => setIncompleteMockTitle(null)}
                    >
                      稍后
                    </Button>
                    <Button
                      size="xs"
                      variant="primary"
                      onClick={() => {
                        setIncompleteMockTitle(null)
                        navigateTab('mock-exam')
                      }}
                    >
                      继续考场
                    </Button>
                  </div>
                </div>
              )}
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
            </div>
          )}
          {tab === 'mock-exam' && (
            <MockExamPage
              initialReport={pendingMockReport}
              onConsumeInitialReport={() => setPendingMockReport(null)}
              onEnterArena={(payload) => {
                setPendingMockReport(null)
                setMockArenaPayload(payload)
              }}
              onIncompleteStatusChange={setIncompleteMockTitle}
              onOpenSettings={() => openSettings('ai')}
              onWorkspaceActiveChange={setMockReviewWide}
            />
          )}
          {tab === 'reading' && (
            <ReadingLibraryPage
              onOpenSettings={() => openSettings('ai')}
              onWorkspaceActiveChange={setReadingWorkspaceActive}
            />
          )}
          {tab === 'topic' && (
            <TopicDrillPage onOpenSettings={() => openSettings('preferences')} />
          )}
          {tab === 'writing-translation' && (
            <WritingTranslationPage
              onOpenSettings={() => openSettings('preferences')}
              onWorkspaceActiveChange={setWtWorkspaceActive}
            />
          )}
          {tab === 'wrongbook' && (
            <WrongBookPage
              onGoLibrary={() => navigateTab('library')}
              onNavigateTab={(target) => navigateTab(target)}
              onOpenSettings={() => openSettings('preferences')}
            />
          )}
          {tab === 'vocab' && <VocabPage onGoLibrary={() => navigateTab('library')} />}
          {tab === 'stats' && (
            <StatsPage
              onGoLibrary={() => navigateTab('library')}
              onNavigateTab={(target) => navigateTab(target)}
            />
          )}
          {tab === 'resources' && <ResourcesPage />}
        </AppShell>

        <SettingsModal
          isOpen={isSettingsOpen}
          onClose={() => setIsSettingsOpen(false)}
          lockPreferences={false}
          initialGroup={settingsInitialGroup}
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
            mockLocked={(activeSession?.mode === 'mock' && !sessionSubmitted) || mockArenaActive}
            onNavigateTab={(nextId) => {
              if (isTabId(nextId)) navigateTab(nextId)
            }}
            onStartPaper={startPaperSession}
            onCycleThemeMode={cycleThemeMode}
            themeModeLabel={themeModeLabel}
            themes={allThemes}
            activeThemeId={activeTheme.id}
            onSelectTheme={(id) => handleSelectTheme(id)}
            onOpenAppearanceSettings={() => openSettings('appearance')}
            onToggleSidebar={toggleSidebar}
            sidebarCollapsed={sidebarCollapsed}
            onOpenSettings={() => openSettings('preferences')}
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
