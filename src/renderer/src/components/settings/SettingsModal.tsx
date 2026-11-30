import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import type { AiCacheStats, AiPublicConfig, UpdateStatus } from '@shared/types/domain'
import { call } from '../../lib/ipc'
import { cn } from '../../lib/cn'
import { resolveActiveTheme } from '../../lib/theme'
import { useSettingsStore } from '../../stores/settings.store'
import { Button, Dialog, InlineAlert, LockIcon, toast } from '../ui'
import { cleanApiKey, inspectApiKey } from '../../../../shared/key-sanitizer'
import { FontSettingsSection } from './FontSettingsSection'
import { ThemeSettingsSection } from './ThemeSettingsSection'
import { PreferencesSection } from './PreferencesSection'
import { AiSettingsSection } from './AiSettingsSection'
import { DataBackupSection, type DataBackupNotice } from './DataBackupSection'

export type SettingsGroup = 'preferences' | 'appearance' | 'ai' | 'data'

export interface SettingsModalProps {
  isOpen: boolean
  onClose: () => void
  /** 是否锁定训练偏好（如在全真模考进行期间，强制开启且不可修改） */
  lockPreferences?: boolean
  /** 打开弹窗时默认定位的分组 Tab */
  initialGroup?: SettingsGroup
}

export default function SettingsModal({
  isOpen,
  onClose,
  lockPreferences = false,
  initialGroup = 'preferences'
}: SettingsModalProps): React.JSX.Element {
  const discardDescId = useId()
  const [config, setConfig] = useState<AiPublicConfig | null>(null)
  const {
    hideTranscript,
    hideStem,
    themeMode,
    preferredLightThemeId,
    preferredDarkThemeId,
    customThemes
  } = useSettingsStore(
    useShallow((s) => ({
      hideTranscript: s.hideTranscript,
      hideStem: s.hideStem,
      themeMode: s.themeMode,
      preferredLightThemeId: s.preferredLightThemeId,
      preferredDarkThemeId: s.preferredDarkThemeId,
      customThemes: s.customThemes
    }))
  )

  const activeTheme = useMemo(
    () =>
      resolveActiveTheme({
        themeMode,
        preferredLightThemeId,
        preferredDarkThemeId,
        customThemes
      }),
    [themeMode, preferredLightThemeId, preferredDarkThemeId, customThemes]
  )

  const [baseUrl, setBaseUrl] = useState('')
  const [apiKey, setApiKey] = useState('')
  const [showKey, setShowKey] = useState(false)
  const [cleanTip, setCleanTip] = useState<string | null>(null)
  const [model, setModel] = useState('')
  const [temperature, setTemperature] = useState(0.3)
  const [isChangingKey, setIsChangingKey] = useState(false)
  const [visionModel, setVisionModel] = useState('')
  const [visionBaseUrl, setVisionBaseUrl] = useState('')
  const [visionApiKey, setVisionApiKey] = useState('')
  const [isChangingVisionKey, setIsChangingVisionKey] = useState(false)
  const [showVisionAdvanced, setShowVisionAdvanced] = useState(false)

  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null)
  const [testingVision, setTestingVision] = useState(false)
  const [visionTestResult, setVisionTestResult] = useState<{
    ok: boolean
    message: string
  } | null>(null)
  const [saving, setSaving] = useState(false)
  const [saveSuccess, setSaveSuccess] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [aiCacheStats, setAiCacheStats] = useState<AiCacheStats | null>(null)
  const [clearingCache, setClearingCache] = useState(false)
  const [updateStatus, setUpdateStatus] = useState<UpdateStatus | null>(null)
  const [dataNotice, setDataNotice] = useState<DataBackupNotice | null>(null)
  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false)
  const [activeGroup, setActiveGroup] = useState<SettingsGroup>(initialGroup)

  const cleanTipTimerRef = useRef<number | null>(null)
  const saveSuccessTimerRef = useRef<number | null>(null)
  const discardBtnRef = useRef<HTMLButtonElement | null>(null)

  const isAiDirty = useMemo(() => {
    if (!config) return false
    const hasKeyDraft = apiKey.trim().length > 0 || visionApiKey.trim().length > 0
    const baseUrlChanged = baseUrl.trim() !== (config.baseUrl ?? '').trim()
    const modelChanged = model.trim() !== (config.model ?? '').trim()
    const tempChanged = Math.abs(temperature - config.temperature) > 1e-6
    const visionModelChanged = visionModel.trim() !== (config.visionModel ?? '').trim()
    const visionBaseUrlChanged = visionBaseUrl.trim() !== (config.visionBaseUrl ?? '').trim()
    return (
      hasKeyDraft ||
      baseUrlChanged ||
      modelChanged ||
      tempChanged ||
      visionModelChanged ||
      visionBaseUrlChanged
    )
  }, [config, apiKey, visionApiKey, baseUrl, model, temperature, visionModel, visionBaseUrl])

  useEffect(() => {
    if (!isAiDirty && confirmDiscardOpen) {
      setConfirmDiscardOpen(false)
    }
  }, [isAiDirty, confirmDiscardOpen])

  useEffect(() => {
    if (isOpen) setActiveGroup(initialGroup ?? 'preferences')
  }, [isOpen, initialGroup])

  useEffect(() => {
    return () => {
      if (cleanTipTimerRef.current !== null) window.clearTimeout(cleanTipTimerRef.current)
      if (saveSuccessTimerRef.current !== null) window.clearTimeout(saveSuccessTimerRef.current)
    }
  }, [])

  useEffect(() => {
    if (!isOpen) return
    return window.api.updater.onStatus((status) => setUpdateStatus(status))
  }, [isOpen])

  useEffect(() => {
    if (!isOpen) return
    let cancelled = false
    setApiKey('')
    setVisionApiKey('')
    setTestResult(null)
    setVisionTestResult(null)
    setSaveSuccess(false)
    setSaveError(null)
    setCleanTip(null)
    setShowKey(false)
    setConfirmDiscardOpen(false)
    // 保留需要重启应用的恢复提示横幅，清理其他已读的普通导出提示
    setDataNotice((prev) => (prev?.needsRelaunch ? prev : null))
    call(() => window.api.settings.getPublicAiConfig())
      .then((cfg) => {
        if (cancelled) return
        setConfig(cfg)
        setBaseUrl(cfg.baseUrl)
        setModel(cfg.model)
        setTemperature(cfg.temperature)
        setIsChangingKey(!cfg.hasKey)
        setVisionModel(cfg.visionModel ?? '')
        setVisionBaseUrl(cfg.visionBaseUrl ?? '')
        setVisionApiKey('')
        setIsChangingVisionKey(!cfg.hasVisionKey)
        setShowVisionAdvanced(Boolean(cfg.visionBaseUrl || cfg.hasVisionKey))
      })
      .catch((err) => {
        if (!cancelled) {
          setSaveError(`获取设置失败：${err instanceof Error ? err.message : String(err)}`)
        }
      })
    call(() => window.api.ai.cacheStats())
      .then((stats) => {
        if (!cancelled) setAiCacheStats(stats)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [isOpen])

  const handleKeyChange = (val: string): void => {
    const inspected = inspectApiKey(val)
    if (inspected.hadModifications) {
      setApiKey(inspected.cleaned)
      setCleanTip(inspected.warning || '已自动帮您去除多余前缀/引号与空白字符')
      if (cleanTipTimerRef.current !== null) window.clearTimeout(cleanTipTimerRef.current)
      cleanTipTimerRef.current = window.setTimeout(() => {
        setCleanTip(null)
        cleanTipTimerRef.current = null
      }, 3500)
    } else {
      setApiKey(val)
    }
  }

  const handleTest = async (): Promise<void> => {
    setTesting(true)
    setTestResult(null)
    setSaveError(null)
    try {
      const cleanedKey = isChangingKey ? cleanApiKey(apiKey) : undefined
      const res = await call(() =>
        window.api.settings.testConnection({
          baseUrl: baseUrl.trim(),
          apiKey: cleanedKey,
          model: model.trim()
        })
      )
      setTestResult(res)
    } catch (e) {
      setTestResult({ ok: false, message: e instanceof Error ? e.message : String(e) })
    } finally {
      setTesting(false)
    }
  }

  const handleTestVision = async (): Promise<void> => {
    setTestingVision(true)
    setVisionTestResult(null)
    setSaveError(null)
    try {
      const cleanedVisionKey = isChangingVisionKey ? cleanApiKey(visionApiKey) || undefined : undefined
      const fallbackMainKey =
        isChangingKey && !config?.hasVisionKey ? cleanApiKey(apiKey) || undefined : undefined
      const res = await call(() =>
        window.api.settings.testConnection({
          mode: 'vision',
          baseUrl: visionBaseUrl.trim() || baseUrl.trim(),
          model: visionModel.trim() || model.trim(),
          apiKey: cleanedVisionKey ?? fallbackMainKey
        })
      )
      setVisionTestResult(res)
    } catch (e) {
      setVisionTestResult({ ok: false, message: e instanceof Error ? e.message : String(e) })
    } finally {
      setTestingVision(false)
    }
  }

  const handleSave = async (): Promise<boolean> => {
    setSaving(true)
    setSaveSuccess(false)
    setSaveError(null)
    try {
      const cleanedKey = isChangingKey ? cleanApiKey(apiKey) : undefined
      const cleanedVisionKey = isChangingVisionKey ? cleanApiKey(visionApiKey) : undefined
      const next = await call(() =>
        window.api.settings.setAiConfig({
          baseUrl: baseUrl.trim(),
          apiKey: cleanedKey,
          model: model.trim(),
          temperature,
          visionModel: visionModel.trim(),
          visionBaseUrl: visionBaseUrl.trim(),
          visionApiKey: cleanedVisionKey
        })
      )
      setConfig(next)
      setBaseUrl(next.baseUrl)
      setModel(next.model)
      setTemperature(next.temperature)
      setVisionModel(next.visionModel ?? '')
      setVisionBaseUrl(next.visionBaseUrl ?? '')
      setApiKey('')
      setVisionApiKey('')
      setIsChangingKey(!next.hasKey)
      setIsChangingVisionKey(!next.hasVisionKey)
      setConfirmDiscardOpen(false)
      setSaveSuccess(true)
      if (saveSuccessTimerRef.current !== null) window.clearTimeout(saveSuccessTimerRef.current)
      saveSuccessTimerRef.current = window.setTimeout(() => {
        setSaveSuccess(false)
        saveSuccessTimerRef.current = null
      }, 2000)
      return true
    } catch (e) {
      setSaveError(`保存失败：${e instanceof Error ? e.message : String(e)}`)
      return false
    } finally {
      setSaving(false)
    }
  }

  const handleRequestClose = (): void => {
    if (saving) return
    if (isAiDirty) {
      setConfirmDiscardOpen(true)
      requestAnimationFrame(() => {
        discardBtnRef.current?.focus({ preventScroll: true })
      })
      return
    }
    setConfirmDiscardOpen(false)
    onClose()
  }

  const handleDiscardAndClose = (): void => {
    setConfirmDiscardOpen(false)
    onClose()
  }

  const handleSaveAndClose = async (): Promise<void> => {
    const ok = await handleSave()
    if (ok) {
      onClose()
    } else {
      setConfirmDiscardOpen(false)
      setActiveGroup('ai')
    }
  }

  const handleClearCache = async (): Promise<void> => {
    setClearingCache(true)
    try {
      const cleared = await call(() => window.api.ai.clearCache())
      const stats = await call(() => window.api.ai.cacheStats())
      setAiCacheStats(stats)
      toast.success(`已清空 ${cleared} 条 AI 解析缓存`)
    } catch (e) {
      toast.error(`清空缓存失败：${e instanceof Error ? e.message : String(e)}`)
    } finally {
      setClearingCache(false)
    }
  }

  const groups = [
    {
      id: 'preferences' as const,
      index: '01',
      label: '训练偏好',
      meta: lockPreferences
        ? '模考锁定中'
        : hideTranscript || hideStem
          ? '已开启盲听项'
          : '标准显示'
    },
    {
      id: 'appearance' as const,
      index: '02',
      label: '外观与主题',
      meta:
        themeMode === 'system'
          ? `跟随系统 · ${activeTheme.shortName}`
          : activeTheme.shortName
    },
    {
      id: 'ai' as const,
      index: '03',
      label: 'AI 模型与密钥',
      meta:
        config?.hasKey && !isChangingKey
          ? config.keyStorageMode === 'fallback_base64'
            ? 'Base64 编码'
            : 'safeStorage 加密'
          : '待填密钥'
    },
    {
      id: 'data' as const,
      index: '04',
      label: '数据与备份',
      meta: dataNotice?.needsRelaunch ? '待重启生效' : '备份 · 恢复 · 导出'
    }
  ]

  return (
    <Dialog
      open={isOpen}
      onClose={handleRequestClose}
      size="lg"
      title="偏好与模型设置"
      description="训练偏好、备考计划、界面主题、大模型凭证及本地数据管理。"
      bodyClassName="max-h-[72vh] overflow-y-auto py-0"
      footer={
        activeGroup === 'ai' ? (
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            <Button variant="outline" size="sm" onClick={() => void handleTest()} loading={testing}>
              {testing ? '测试连通中…' : '测试连通性'}
            </Button>
            <div className="flex items-center gap-2">
              <Button variant="subtle" size="sm" onClick={handleRequestClose}>
                关闭
              </Button>
              <Button variant="primary" size="sm" onClick={() => void handleSave()} loading={saving}>
                {saving ? '保存中…' : '保存 AI 配置'}
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex w-full items-center justify-between gap-2">
            <span className="text-caption text-ink-3">
              {isAiDirty
                ? '「AI 模型与密钥」尚有未保存更改，关闭前将提示确认'
                : '本页更改已实时自动保存生效'}
            </span>
            <Button variant="primary" size="sm" onClick={handleRequestClose}>
              完成
            </Button>
          </div>
        )
      }
    >
      {/* 跨 Tab 持久保留的数据库恢复重启提示横幅 */}
      {dataNotice?.needsRelaunch && (
        <div className="-mx-6 border-b border-warn/35 bg-warn-soft/25 px-6 py-3">
          <InlineAlert
            tone={dataNotice.tone}
            action={
              <Button
                size="xs"
                variant="primary"
                disabled={lockPreferences}
                title={
                  lockPreferences
                    ? '全真模考进行中，请先交卷或退出考场后再重启应用'
                    : undefined
                }
                onClick={() => void window.api.data.relaunch()}
              >
                立即重启应用
              </Button>
            }
          >
            {dataNotice.message}
          </InlineAlert>
        </div>
      )}

      {/* AI 配置未保存关闭拦截确认条 */}
      {confirmDiscardOpen && isAiDirty && (
        <div className="-mx-6 border-b border-warn/35 bg-warn-soft/20 px-6 py-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p id={discardDescId} className="text-fine font-medium text-ink">
              「AI 模型与密钥」中有未保存的更改，是否先保存再关闭？
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                ref={discardBtnRef}
                size="xs"
                variant="outline"
                aria-describedby={discardDescId}
                onClick={handleDiscardAndClose}
              >
                放弃更改并关闭
              </Button>
              <Button
                size="xs"
                variant="ghost"
                onClick={() => {
                  setConfirmDiscardOpen(false)
                  setActiveGroup('ai')
                }}
              >
                返回编辑
              </Button>
              <Button
                size="xs"
                variant="primary"
                loading={saving}
                onClick={() => void handleSaveAndClose()}
              >
                保存并关闭
              </Button>
            </div>
          </div>
        </div>
      )}

      <div className="flex flex-col items-start sm:flex-row">
        {/* 左侧真 Tab 导航栏（桌面宽屏吸顶固定） */}
        <div
          role="tablist"
          aria-label="设置分组切换"
          aria-orientation="vertical"
          className="hidden shrink-0 flex-col gap-4 border-r border-line py-5 pr-4 sm:sticky sm:top-0 sm:flex sm:w-44"
        >
          <div className="space-y-1">
            {groups.map((group) => {
              const selected = activeGroup === group.id
              const showAiDirtyBadge = group.id === 'ai' && isAiDirty
              return (
                <button
                  key={group.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setActiveGroup(group.id)}
                  className={cn(
                    'flex w-full flex-col items-start gap-0.5 rounded-ctl border px-3 py-2 text-left transition-colors',
                    selected
                      ? 'border-accent/35 bg-accent-soft text-accent'
                      : 'border-transparent text-ink-2 hover:bg-surface-sunken hover:text-ink'
                  )}
                >
                  <div className="flex w-full items-center justify-between gap-1">
                    <span className="font-mono text-micro tracking-wider text-ink-3">
                      {group.index}
                    </span>
                    {showAiDirtyBadge && (
                      <span
                        className="inline-flex items-center gap-1 text-micro font-medium text-warn"
                        title="AI 配置有未保存修改"
                      >
                        <span aria-hidden="true" className="h-1.5 w-1.5 rounded-pill bg-warn" />
                        未保存
                      </span>
                    )}
                  </div>
                  <span className="text-fine font-semibold">{group.label}</span>
                  <span className="text-micro text-ink-3">{group.meta}</span>
                </button>
              )
            })}
          </div>

          <div className="rounded-ctl border border-line bg-surface-sunken px-3 py-2.5 text-micro leading-relaxed text-ink-3">
            <div className="flex items-center gap-1.5 font-medium text-ink-2">
              <LockIcon size="xs" className="text-ok" />
              <span>本地安全存储</span>
            </div>
            <p className="mt-1">
              {config?.keyStorageMode === 'fallback_base64'
                ? '当前环境不支持系统密钥链，密钥仅以 Base64 编码存于本地库。'
                : '密钥仅存主进程 safeStorage，渲染层不可读明文。'}
            </p>
            <p className="mt-1">
              {aiCacheStats
                ? `AI 解析缓存 ${aiCacheStats.count} 条 / ${(aiCacheStats.byteSize / 1024).toFixed(0)} KB`
                : 'AI 解析缓存统计加载中…'}
            </p>
          </div>
        </div>

        {/* 窄屏顶部真 Tab 切换条 */}
        <div
          className="flex flex-wrap items-center gap-1.5 border-b border-line py-3 sm:hidden"
          role="tablist"
          aria-label="设置分组切换"
        >
          {groups.map((group) => (
            <button
              key={group.id}
              type="button"
              role="tab"
              aria-selected={activeGroup === group.id}
              onClick={() => setActiveGroup(group.id)}
              className={cn(
                'inline-flex min-h-7 items-center gap-1.5 rounded-ctl border px-2.5 py-1 text-caption font-medium transition-colors',
                activeGroup === group.id
                  ? 'border-accent bg-accent-soft text-accent'
                  : 'border-line bg-surface-sunken text-ink-2'
              )}
            >
              <span>
                {group.index} {group.label}
              </span>
              {group.id === 'ai' && isAiDirty && (
                <span
                  aria-label="未保存"
                  className="h-1.5 w-1.5 rounded-pill bg-warn"
                />
              )}
            </button>
          ))}
        </div>

        {/* 右侧表单内容区（仅渲染当前激活 Tab） */}
        <div role="tabpanel" className="min-w-0 flex-1 space-y-5 py-5 sm:pl-5">
          {activeGroup === 'preferences' && (
            <PreferencesSection lockPreferences={lockPreferences} />
          )}

          {activeGroup === 'appearance' && (
            <section id="settings-group-appearance" className="space-y-4">
              <ThemeSettingsSection isModalOpen={isOpen} />
              <FontSettingsSection />
            </section>
          )}

          {activeGroup === 'ai' && (
            <AiSettingsSection
              config={config}
              baseUrl={baseUrl}
              setBaseUrl={setBaseUrl}
              apiKey={apiKey}
              handleKeyChange={handleKeyChange}
              showKey={showKey}
              setShowKey={setShowKey}
              isChangingKey={isChangingKey}
              setIsChangingKey={setIsChangingKey}
              cleanTip={cleanTip}
              model={model}
              setModel={setModel}
              temperature={temperature}
              setTemperature={setTemperature}
              visionModel={visionModel}
              setVisionModel={setVisionModel}
              visionBaseUrl={visionBaseUrl}
              setVisionBaseUrl={setVisionBaseUrl}
              visionApiKey={visionApiKey}
              setVisionApiKey={setVisionApiKey}
              isChangingVisionKey={isChangingVisionKey}
              setIsChangingVisionKey={setIsChangingVisionKey}
              showVisionAdvanced={showVisionAdvanced}
              setShowVisionAdvanced={setShowVisionAdvanced}
              testingVision={testingVision}
              handleTestVision={handleTestVision}
              visionTestResult={visionTestResult}
              setVisionTestResult={setVisionTestResult}
              aiCacheStats={aiCacheStats}
              clearingCache={clearingCache}
              handleClearCache={handleClearCache}
              testResult={testResult}
              saveSuccess={saveSuccess}
              saveError={saveError}
            />
          )}

          {activeGroup === 'data' && (
            <DataBackupSection
              updateStatus={updateStatus}
              setUpdateStatus={setUpdateStatus}
              lockDangerActions={lockPreferences}
              dataNotice={dataNotice}
              onDataNoticeChange={setDataNotice}
            />
          )}
        </div>
      </div>
    </Dialog>
  )
}
