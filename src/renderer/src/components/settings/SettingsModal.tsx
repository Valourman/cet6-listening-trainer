import { useEffect, useMemo, useRef, useState } from 'react'
import type { AiPublicConfig } from '@shared/types/domain'
import { call } from '../../lib/ipc'
import { cn } from '../../lib/cn'
import { resolveActiveTheme } from '../../lib/theme'
import { useSettingsStore } from '../../stores/settings.store'
import {
  Badge,
  Button,
  CheckIcon,
  Dialog,
  Divider,
  EyeIcon,
  EyeOffIcon,
  IconButton,
  InlineAlert,
  Input,
  LockIcon,
  SectionLabel,
  Slider,
  Switch
} from '../ui'
import { cleanApiKey, inspectApiKey } from '../../../../shared/key-sanitizer'
import { FontSettingsSection } from './FontSettingsSection'
import { ThemeSettingsSection } from './ThemeSettingsSection'

export type SettingsGroup = 'preferences' | 'appearance' | 'ai'

export interface SettingsModalProps {
  isOpen: boolean
  onClose: () => void
  /** 是否锁定训练偏好（如在全真模考进行期间，强制开启且不可修改） */
  lockPreferences?: boolean
  /** 打开弹窗时默认定位的分组 */
  initialGroup?: SettingsGroup
}

const PRESET_MODELS = [
  {
    label: 'DeepSeek 官方',
    model: 'deepseek-chat',
    url: 'https://api.deepseek.com/v1',
    hint: '需填 DeepSeek 官方控制台申请的 sk- 密钥'
  },
  {
    label: '硅基流动 (SiliconFlow)',
    model: 'deepseek-ai/DeepSeek-V3',
    url: 'https://api.siliconflow.cn/v1',
    hint: '国内赠送额度的主流平台，支持 DeepSeek-V3'
  },
  {
    label: '通义千问 (Qwen)',
    model: 'qwen-plus',
    url: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    hint: '阿里云百炼 DashScope 兼容接口'
  },
  {
    label: '智谱 GLM-4',
    model: 'glm-4-flash',
    url: 'https://open.bigmodel.cn/api/paas/v4',
    hint: '智谱开放平台，密钥格式形如 id.secret'
  },
  {
    label: '月之暗面 (Kimi)',
    model: 'moonshot-v1-8k',
    url: 'https://api.moonshot.cn/v1',
    hint: 'Moonshot 开放平台兼容接口'
  },
  {
    label: 'OpenAI (GPT-4o)',
    model: 'gpt-4o-mini',
    url: 'https://api.openai.com/v1',
    hint: 'OpenAI 官方接口（需海外网络或代理）'
  }
] as const

const VISION_PRESET_MODELS = [
  {
    label: '硅基流动 Qwen2.5-VL-72B',
    model: 'Qwen/Qwen2.5-VL-72B-Instruct',
    url: 'https://api.siliconflow.cn/v1',
    hint: '支持高精度英文手写识图（硅基流动免费/低价）'
  },
  {
    label: '智谱 GLM-4V-Flash (免费)',
    model: 'glm-4v-flash',
    url: 'https://open.bigmodel.cn/api/paas/v4',
    hint: '智谱开放平台免费多模态视觉模型'
  },
  {
    label: '通义 Qwen-VL-Plus',
    model: 'qwen-vl-plus',
    url: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    hint: '阿里云百炼视觉模型'
  },
  {
    label: 'OpenAI GPT-4o-mini',
    model: 'gpt-4o-mini',
    url: 'https://api.openai.com/v1',
    hint: '原生支持文本与图像输入'
  }
] as const

export default function SettingsModal({
  isOpen,
  onClose,
  lockPreferences = false,
  initialGroup = 'preferences'
}: SettingsModalProps): React.JSX.Element {
  const [config, setConfig] = useState<AiPublicConfig | null>(null)
  const {
    hideTranscript,
    setHideTranscript,
    hideStem,
    setHideStem,
    highlightOptionFocus,
    setHighlightOptionFocus,
    clickWordLookup,
    setClickWordLookup,
    themeMode,
    preferredLightThemeId,
    preferredDarkThemeId,
    customThemes
  } = useSettingsStore()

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
  const [testResult, setTestResult] = useState<{
    ok: boolean
    message: string
  } | null>(null)
  const [testingVision, setTestingVision] = useState(false)
  const [visionTestResult, setVisionTestResult] = useState<{
    ok: boolean
    message: string
  } | null>(null)
  const [saving, setSaving] = useState(false)
  const [saveSuccess, setSaveSuccess] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [activeGroup, setActiveGroup] = useState<SettingsGroup>(initialGroup)

  const cleanTipTimerRef = useRef<number | null>(null)
  const saveSuccessTimerRef = useRef<number | null>(null)
  const prefsSectionRef = useRef<HTMLElement | null>(null)
  const appearanceSectionRef = useRef<HTMLElement | null>(null)
  const aiSectionRef = useRef<HTMLElement | null>(null)

  const getSectionRef = (group: SettingsGroup): HTMLElement | null => {
    if (group === 'preferences') return prefsSectionRef.current
    if (group === 'appearance') return appearanceSectionRef.current
    return aiSectionRef.current
  }

  const jumpToGroup = (group: SettingsGroup): void => {
    setActiveGroup(group)
    const target = getSectionRef(group)
    if (!target) return
    const reduceMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    target.scrollIntoView({
      behavior: reduceMotion ? 'auto' : 'smooth',
      block: 'start'
    })
  }

  useEffect(() => {
    if (!isOpen) return
    const targetGroup = initialGroup ?? 'preferences'
    setActiveGroup(targetGroup)
    const raf = requestAnimationFrame(() => {
      getSectionRef(targetGroup)?.scrollIntoView({
        behavior: 'auto',
        block: 'start'
      })
    })
    return () => cancelAnimationFrame(raf)
  }, [isOpen, initialGroup])

  useEffect(() => {
    return () => {
      if (cleanTipTimerRef.current !== null) window.clearTimeout(cleanTipTimerRef.current)
      if (saveSuccessTimerRef.current !== null) window.clearTimeout(saveSuccessTimerRef.current)
    }
  }, [])

  useEffect(() => {
    if (!isOpen) return
    let cancelled = false
    setApiKey('')
    setTestResult(null)
    setVisionTestResult(null)
    setSaveSuccess(false)
    setSaveError(null)
    setCleanTip(null)
    setShowKey(false)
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
    return () => {
      cancelled = true
    }
  }, [isOpen])

  // 格式与服务商启发式检测
  const isZhipuKey = apiKey.includes('.') && !apiKey.startsWith('sk-')
  const isDeepSeekUrl = baseUrl.includes('deepseek.com')
  const isMismatchModel =
    isDeepSeekUrl && model.trim().length > 0 && !model.toLowerCase().includes('deepseek')
  const showProviderMismatchWarning =
    isChangingKey && apiKey.length > 5 && isZhipuKey && isDeepSeekUrl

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
      setTestResult({
        ok: false,
        message: e instanceof Error ? e.message : String(e)
      })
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
      setVisionTestResult({
        ok: false,
        message: e instanceof Error ? e.message : String(e)
      })
    } finally {
      setTestingVision(false)
    }
  }

  const handleSave = async (): Promise<void> => {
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
      setApiKey('')
      setVisionApiKey('')
      setIsChangingKey(!next.hasKey)
      setIsChangingVisionKey(!next.hasVisionKey)
      setSaveSuccess(true)
      if (saveSuccessTimerRef.current !== null) window.clearTimeout(saveSuccessTimerRef.current)
      saveSuccessTimerRef.current = window.setTimeout(() => {
        setSaveSuccess(false)
        saveSuccessTimerRef.current = null
      }, 2000)
    } catch (e) {
      setSaveError(`保存失败：${e instanceof Error ? e.message : String(e)}`)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog
      open={isOpen}
      onClose={onClose}
      title="模型与设置"
      description="配置训练偏好、外观主题与 OpenAI 兼容协议大模型（支持 DeepSeek / 硅基流动 / 阿里通义 / 智谱等）"
      size="lg"
      bodyClassName="max-h-128 py-0"
      footer={
        <div className="flex w-full items-center justify-between gap-3">
          <Button variant="ghost" size="sm" onClick={() => void handleTest()} loading={testing}>
            {testing ? '测试中…' : '测试连通性'}
          </Button>
          <div className="flex items-center gap-2">
            <Button variant="subtle" size="sm" onClick={onClose}>
              取消
            </Button>
            <Button variant="primary" size="sm" onClick={() => void handleSave()} loading={saving}>
              {saving ? '保存中…' : '保存设置'}
            </Button>
          </div>
        </div>
      }
    >
      <div className="flex flex-col items-start sm:flex-row">
        {/* 左侧分组导航栏（桌面宽屏吸顶固定） */}
        <nav
          aria-label="设置分组导航"
          className="hidden shrink-0 flex-col gap-4 border-r border-line py-5 pr-4 sm:sticky sm:top-0 sm:flex sm:w-44"
        >
          <div className="space-y-1">
            {[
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
                meta: config?.hasKey && !isChangingKey ? 'safeStorage 加密' : '待填密钥'
              }
            ].map((group) => {
              const selected = activeGroup === group.id
              return (
                <button
                  key={group.id}
                  type="button"
                  aria-current={selected ? 'location' : undefined}
                  onClick={() => jumpToGroup(group.id)}
                  className={cn(
                    'flex w-full flex-col items-start gap-0.5 rounded-ctl border px-3 py-2 text-left transition-colors',
                    selected
                      ? 'border-accent/35 bg-accent-soft text-accent'
                      : 'border-transparent text-ink-2 hover:bg-surface-sunken hover:text-ink'
                  )}
                >
                  <span className="font-mono text-micro tracking-wider text-ink-3">
                    {group.index}
                  </span>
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
            <p className="mt-1">密钥仅存主进程 safeStorage，渲染层不可读明文。</p>
          </div>
        </nav>

        {/* 窄屏顶部快速分组跳转 */}
        <div
          className="flex flex-wrap items-center gap-1.5 border-b border-line py-3 sm:hidden"
          role="navigation"
          aria-label="设置分组快速跳转"
        >
          <button
            type="button"
            onClick={() => jumpToGroup('preferences')}
            className={cn(
              'min-h-7 rounded-ctl border px-2.5 py-1 text-caption font-medium transition-colors',
              activeGroup === 'preferences'
                ? 'border-accent bg-accent-soft text-accent'
                : 'border-line bg-surface-sunken text-ink-2'
            )}
          >
            01 训练偏好
          </button>
          <button
            type="button"
            onClick={() => jumpToGroup('appearance')}
            className={cn(
              'min-h-7 rounded-ctl border px-2.5 py-1 text-caption font-medium transition-colors',
              activeGroup === 'appearance'
                ? 'border-accent bg-accent-soft text-accent'
                : 'border-line bg-surface-sunken text-ink-2'
            )}
          >
            02 外观与主题
          </button>
          <button
            type="button"
            onClick={() => jumpToGroup('ai')}
            className={cn(
              'min-h-7 rounded-ctl border px-2.5 py-1 text-caption font-medium transition-colors',
              activeGroup === 'ai'
                ? 'border-accent bg-accent-soft text-accent'
                : 'border-line bg-surface-sunken text-ink-2'
            )}
          >
            03 AI 模型与密钥
          </button>
        </div>

        {/* 右侧表单内容区 */}
        <div className="min-w-0 flex-1 space-y-5 py-5 sm:pl-5">
        {/* 01 · 训练偏好 */}
        <section ref={prefsSectionRef} id="settings-group-preferences" className="scroll-mt-4 space-y-3.5">
          <SectionLabel
            index="01"
            ruled
            aside={
              lockPreferences ? (
                <Badge tone="brand" className="gap-1">
                  <LockIcon size="xs" />
                  模考期间锁定
                </Badge>
              ) : undefined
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
        </section>

        <Divider />

        {/* 02 · 外观、主题与字体（不受模考锁控制） */}
        <section
          ref={appearanceSectionRef}
          id="settings-group-appearance"
          className="scroll-mt-4 space-y-4"
        >
          <ThemeSettingsSection isModalOpen={isOpen} />
          <FontSettingsSection />
        </section>

        <Divider />

        {/* 03 · 大模型与密钥配置 */}
        <section ref={aiSectionRef} id="settings-group-ai" className="scroll-mt-4 space-y-4">
          <SectionLabel index="03" ruled>
            AI 模型与安全密钥
          </SectionLabel>

          <Input
            label="API 接口地址 (Base URL)"
            type="url"
            value={baseUrl}
            onChange={(e) => setBaseUrl(e.target.value)}
            placeholder="https://api.deepseek.com/v1"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
          />

          {/* API Key */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-fine font-medium text-ink">API 密钥 (API Key)</span>
              {config?.hasKey && !isChangingKey && (
                <Button size="xs" variant="ghost" onClick={() => setIsChangingKey(true)}>
                  更换密钥
                </Button>
              )}
            </div>

            {config?.hasKey && !isChangingKey ? (
              <div className="flex items-center justify-between gap-2 rounded-ctl border border-line bg-surface-sunken px-3 py-2">
                <span className="selectable font-mono text-fine text-ink-2">
                  {config.maskedKey}
                </span>
                <Badge tone="ok" className="gap-1">
                  <LockIcon size="xs" />
                  已通过 safeStorage 加密
                </Badge>
              </div>
            ) : (
              <div className="space-y-2">
                <Input
                  aria-label="API 密钥输入框"
                  type={showKey ? 'text' : 'password'}
                  value={apiKey}
                  onChange={(e) => handleKeyChange(e.target.value)}
                  placeholder="sk-... 或 粘贴密钥"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  className="font-mono text-fine"
                  rightElement={
                    <IconButton
                      label={showKey ? '隐藏密钥' : '显示完整密钥以供核对'}
                      size="sm"
                      onClick={() => setShowKey((v) => !v)}
                    >
                      {showKey ? <EyeOffIcon size="sm" /> : <EyeIcon size="sm" />}
                    </IconButton>
                  }
                />

                {cleanTip && (
                  <p className="rise flex items-center gap-1.5 text-caption text-ok">
                    <CheckIcon size="xs" />
                    <span>{cleanTip}</span>
                  </p>
                )}

                {showProviderMismatchWarning && (
                  <InlineAlert tone="warn">
                    当前填入的密钥格式疑似为智谱 GLM（含点号），但上方地址为 DeepSeek，请确认服务商是否匹配。
                  </InlineAlert>
                )}

                <p className="text-caption leading-relaxed text-ink-3">
                  支持直接粘贴；将自动过滤多余的 Bearer、引号、换行与空白字符。密钥在系统本地加密存储。
                </p>
              </div>
            )}
          </div>

          {/* Model */}
          <div className="space-y-2">
            <Input
              label="模型名称 (Model)"
              type="text"
              value={model}
              onChange={(e) => setModel(e.target.value)}
              placeholder="deepseek-chat"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
            />

            {isMismatchModel && (
              <InlineAlert tone="warn">
                当前填写的模型为 <strong className="font-mono">{model}</strong>，但上方 API
                接口地址仍为 DeepSeek 官方（api.deepseek.com）。DeepSeek
                官方不支持该模型，请将接口地址修改为对应中转服务商地址（例如{' '}
                <code className="font-mono">https://您的中转域名/v1</code>）。
              </InlineAlert>
            )}

            <div>
              <span className="mb-1.5 block text-caption text-ink-3">常见服务商快捷填入：</span>
              <div className="flex flex-wrap items-center gap-1.5">
                {PRESET_MODELS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    title={p.hint}
                    onClick={() => {
                      setModel(p.model)
                      setBaseUrl(p.url)
                      setTestResult(null)
                    }}
                    className="min-h-7 rounded-pill border border-line bg-surface-sunken px-2.5 py-1 text-caption text-ink-2 transition-colors hover:border-accent/45 hover:bg-accent-soft hover:text-accent"
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Temperature */}
          <div className="space-y-1">
            <Slider
              label="生成温度 (Temperature)"
              min={0}
              max={1}
              step={0.05}
              value={temperature}
              onValueChange={setTemperature}
              valueText={temperature.toFixed(2)}
            />
            <div className="flex justify-between text-caption text-ink-3">
              <span>0.0 (严谨专注)</span>
              <span>1.0 (多样发散)</span>
            </div>
          </div>

          <Divider />

          {/* 手写识图视觉模型（可选） */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-fine font-semibold text-ink">手写识图视觉模型（可选）</p>
                <p className="text-caption text-ink-3">
                  如 <code className="font-mono">deepseek-chat</code> 不支持识图，可在此单独指定免费/低价多模态模型；留空默认复用主模型。
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  size="xs"
                  variant="outline"
                  loading={testingVision}
                  onClick={() => void handleTestVision()}
                >
                  {testingVision ? '视觉测试中…' : '测试视觉模型连通性'}
                </Button>
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() => setShowVisionAdvanced((v) => !v)}
                >
                  {showVisionAdvanced ? '收起独立接口/密钥' : '配置独立视觉接口/密钥'}
                </Button>
              </div>
            </div>

            <Input
              label="视觉模型名称 (Vision Model)"
              type="text"
              value={visionModel}
              onChange={(e) => setVisionModel(e.target.value)}
              placeholder="留空复用主模型（如 Qwen/Qwen2.5-VL-72B-Instruct 或 glm-4v-flash）"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
            />

            <div>
              <span className="mb-1.5 block text-caption text-ink-3">常用免费/高性价比识图模型：</span>
              <div className="flex flex-wrap items-center gap-1.5">
                {VISION_PRESET_MODELS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    title={p.hint}
                    onClick={() => {
                      setVisionModel(p.model)
                      setVisionTestResult(null)
                      if (p.url !== baseUrl.trim()) {
                        setVisionBaseUrl(p.url)
                        setShowVisionAdvanced(true)
                      }
                    }}
                    className="min-h-7 rounded-pill border border-line bg-surface-sunken px-2.5 py-1 text-caption text-ink-2 transition-colors hover:border-accent/45 hover:bg-accent-soft hover:text-accent"
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            {showVisionAdvanced && (
              <div className="space-y-3 rounded-ctl border border-line bg-surface-sunken/50 p-3">
                <Input
                  label="视觉模型接口地址（可选，留空复用主 Base URL）"
                  type="url"
                  value={visionBaseUrl}
                  onChange={(e) => setVisionBaseUrl(e.target.value)}
                  placeholder="https://api.siliconflow.cn/v1"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                />

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-fine font-medium text-ink">
                      视觉模型 API 密钥（可选，留空复用主密钥）
                    </span>
                    {config?.hasVisionKey && !isChangingVisionKey && (
                      <Button size="xs" variant="ghost" onClick={() => setIsChangingVisionKey(true)}>
                        更换视觉密钥
                      </Button>
                    )}
                  </div>
                  {config?.hasVisionKey && !isChangingVisionKey ? (
                    <div className="flex items-center justify-between gap-2 rounded-ctl border border-line bg-surface px-3 py-2">
                      <span className="selectable font-mono text-fine text-ink-2">
                        {config.maskedVisionKey}
                      </span>
                      <Badge tone="ok" className="gap-1">
                        <LockIcon size="xs" />
                        独立密钥已加密
                      </Badge>
                    </div>
                  ) : (
                    <Input
                      aria-label="视觉模型 API 密钥"
                      type="password"
                      value={visionApiKey}
                      onChange={(e) => setVisionApiKey(cleanApiKey(e.target.value))}
                      placeholder="留空则复用主 API Key"
                      autoCorrect="off"
                      autoCapitalize="none"
                      spellCheck={false}
                      className="font-mono text-fine"
                    />
                  )}
                </div>
              </div>
            )}

            {visionTestResult && (
              <InlineAlert tone={visionTestResult.ok ? 'ok' : 'bad'}>
                <span className="whitespace-pre-line">{visionTestResult.message}</span>
              </InlineAlert>
            )}
          </div>
        </section>

        {/* Test / Save Feedback Banners（InlineAlert 替代卡中卡与 alert()） */}
        {testResult && (
          <InlineAlert tone={testResult.ok ? 'ok' : 'bad'}>
            <span className="whitespace-pre-line">{testResult.message}</span>
          </InlineAlert>
        )}

        {saveSuccess && <InlineAlert tone="ok">配置已成功保存！</InlineAlert>}

        {saveError && <InlineAlert tone="bad">{saveError}</InlineAlert>}
        </div>
      </div>
    </Dialog>
  )
}
