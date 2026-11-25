import { useEffect, useRef, useState } from 'react'
import type { AiPublicConfig } from '@shared/types/domain'
import { call } from '../../lib/ipc'
import { cn } from '../../lib/cn'
import { useSettingsStore } from '../../stores/settings.store'
import { Badge, Button, Card, Spinner } from '../ui'
import { cleanApiKey, inspectApiKey } from '../../../../shared/key-sanitizer'

interface SettingsModalProps {
  isOpen: boolean
  onClose: () => void
  /** 是否锁定训练偏好（如在全真模考进行期间，强制开启且不可修改） */
  lockPreferences?: boolean
}

function ToggleRow({
  title,
  description,
  checked,
  disabled = false,
  onChange
}: {
  title: string
  description: string
  checked: boolean
  disabled?: boolean
  onChange: (checked: boolean) => void
}): React.JSX.Element {
  return (
    <div className={cn('flex items-start justify-between gap-6', disabled && 'opacity-60')}>
      <div className="min-w-0 flex-1">
        <p className="text-[13px] text-ink-2">{title}</p>
        <p className="mt-0.5 text-[11px] leading-relaxed text-ink-4">{description}</p>
      </div>
      <button
        type="button"
        role="switch"
        disabled={disabled}
        aria-checked={checked}
        onClick={() => {
          if (!disabled) onChange(!checked)
        }}
        className={cn(
          'relative mt-0.5 inline-flex h-5 w-9 shrink-0 rounded-full border-2 border-transparent transition-colors duration-200',
          disabled ? 'cursor-not-allowed' : 'cursor-pointer',
          checked ? 'bg-brand-600' : 'bg-surface-sunken'
        )}
      >
        <span
          className={cn(
            'pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-sm transition duration-200',
            checked ? 'translate-x-4' : 'translate-x-0'
          )}
        />
      </button>
    </div>
  )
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
]

export default function SettingsModal({
  isOpen,
  onClose,
  lockPreferences = false
}: SettingsModalProps): React.JSX.Element | null {
  const [config, setConfig] = useState<AiPublicConfig | null>(null)
  const { hideTranscript, setHideTranscript, hideStem, setHideStem } = useSettingsStore()
  const [baseUrl, setBaseUrl] = useState('')
  const [apiKey, setApiKey] = useState('')
  const [showKey, setShowKey] = useState(false)
  const [cleanTip, setCleanTip] = useState<string | null>(null)
  const [model, setModel] = useState('')
  const [temperature, setTemperature] = useState(0.3)
  const [isChangingKey, setIsChangingKey] = useState(false)

  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<{
    ok: boolean
    message: string
  } | null>(null)
  const [saving, setSaving] = useState(false)
  const [saveSuccess, setSaveSuccess] = useState(false)

  const cleanTipTimerRef = useRef<number | null>(null)
  const saveSuccessTimerRef = useRef<number | null>(null)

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
    setSaveSuccess(false)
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
      })
      .catch((err) => {
        if (!cancelled) console.error('获取设置失败', err)
      })
    return () => {
      cancelled = true
    }
  }, [isOpen])

  if (!isOpen) return null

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

  const handleSave = async (): Promise<void> => {
    setSaving(true)
    setSaveSuccess(false)
    try {
      const cleanedKey = isChangingKey ? cleanApiKey(apiKey) : undefined
      const next = await call(() =>
        window.api.settings.setAiConfig({
          baseUrl: baseUrl.trim(),
          apiKey: cleanedKey,
          model: model.trim(),
          temperature
        })
      )
      setConfig(next)
      setApiKey('')
      setIsChangingKey(!next.hasKey)
      setSaveSuccess(true)
      if (saveSuccessTimerRef.current !== null) window.clearTimeout(saveSuccessTimerRef.current)
      saveSuccessTimerRef.current = window.setTimeout(() => {
        setSaveSuccess(false)
        saveSuccessTimerRef.current = null
      }, 2000)
    } catch (e) {
      alert(`保存失败：${e instanceof Error ? e.message : String(e)}`)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-dialog-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-xs p-4 animate-fade-in"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-card border border-line bg-surface p-6 shadow-float"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-line pb-4">
          <div>
            <h2 id="settings-dialog-title" className="text-[17px] font-medium text-ink">
              模型与设置
            </h2>
            <p className="mt-0.5 text-[12px] text-ink-3">
              配置 OpenAI 兼容协议的大模型（支持 DeepSeek / 硅基流动 / 阿里通义 / 智谱等）
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-ink-3 hover:text-ink transition-colors p-1"
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <path d="M18 6L6 18M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* 训练偏好 */}
        <div className="mt-5 space-y-3.5 border-b border-line pb-5">
          <div className="flex items-center justify-between">
            <p className="text-[12px] font-medium text-ink-2">训练偏好</p>
            {lockPreferences && (
              <Badge tone="brand" className="text-[10px]">
                模考期间锁定
              </Badge>
            )}
          </div>
          {lockPreferences && (
            <p className="text-[11px] text-brand-600 bg-brand-50 rounded-ctl px-3 py-1.5 border border-brand-200/60">
              全真模考模式进行中，已自动强制开启盲听与隐藏题干，模考结束前不可修改。
            </p>
          )}
          <ToggleRow
            title="隐藏听力原文（盲听训练）"
            description="播放与做题时不默认显示逐句原文，面板中仍可随时点开对照。"
            checked={lockPreferences ? true : hideTranscript}
            disabled={lockPreferences}
            onChange={setHideTranscript}
          />
          <ToggleRow
            title="隐藏题目题干（考场模式）"
            description="题干在音频中念出，界面只保留 A-D 选项，还原真实考场形式。"
            checked={lockPreferences ? true : hideStem}
            disabled={lockPreferences}
            onChange={setHideStem}
          />
        </div>

        <div className="mt-5 space-y-4 text-[13px]">
          {/* Base URL */}
          <div>
            <label className="block font-medium text-ink-2 mb-1.5">API 接口地址 (Base URL)</label>
            <input
              type="text"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder="https://api.deepseek.com/v1"
              className="w-full rounded-ctl border border-line bg-canvas px-3 py-2 text-ink placeholder:text-ink-4 focus:border-brand-500 focus:outline-none"
            />
          </div>

          {/* API Key */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="font-medium text-ink-2">API 密钥 (API Key)</label>
              {config?.hasKey && !isChangingKey && (
                <button
                  type="button"
                  onClick={() => setIsChangingKey(true)}
                  className="text-[12px] text-brand-600 hover:text-brand-700"
                >
                  更换密钥
                </button>
              )}
            </div>

            {config?.hasKey && !isChangingKey ? (
              <div className="flex items-center justify-between rounded-ctl border border-line bg-surface-sunken px-3 py-2">
                <span className="font-mono text-ink-3 text-[12px]">{config.maskedKey}</span>
                <Badge tone="ok">已通过 safeStorage 加密</Badge>
              </div>
            ) : (
              <div className="space-y-1.5">
                <div className="relative">
                  <input
                    type={showKey ? 'text' : 'password'}
                    value={apiKey}
                    onChange={(e) => handleKeyChange(e.target.value)}
                    placeholder="sk-... 或 粘贴密钥"
                    className="w-full rounded-ctl border border-line bg-canvas pl-3 pr-10 py-2 text-ink placeholder:text-ink-4 focus:border-brand-500 focus:outline-none font-mono text-[12px]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowKey(!showKey)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-ink-4 hover:text-ink-2 text-[11px] p-1"
                    title={showKey ? '隐藏密钥' : '显示完整密钥以供核对'}
                  >
                    {showKey ? '隐藏' : '显示'}
                  </button>
                </div>

                {cleanTip && (
                  <p className="text-[11px] text-brand-600 animate-fade-in flex items-center gap-1">
                    <span>✓</span> {cleanTip}
                  </p>
                )}

                {showProviderMismatchWarning && (
                  <div className="rounded-md border border-amber-500/30 bg-amber-500/10 p-2 text-[11px] text-amber-700">
                    提示：当前填入的密钥格式疑似为智谱 GLM（含点号），但上方地址为
                    DeepSeek，请确认服务商是否匹配。
                  </div>
                )}

                <p className="text-[11px] text-ink-4">
                  支持直接粘贴；将自动过滤多余的
                  Bearer、引号、换行与空白字符。密钥在系统本地加密存储。
                </p>
              </div>
            )}
          </div>

          {/* Model */}
          <div>
            <label className="block font-medium text-ink-2 mb-1.5">模型名称 (Model)</label>
            <input
              type="text"
              value={model}
              onChange={(e) => setModel(e.target.value)}
              placeholder="deepseek-chat"
              className="w-full rounded-ctl border border-line bg-canvas px-3 py-2 text-ink placeholder:text-ink-4 focus:border-brand-500 focus:outline-none"
            />

            {isMismatchModel && (
              <div className="mt-2 rounded-md border border-amber-500/30 bg-amber-500/10 p-2 text-[11px] text-amber-700 leading-relaxed">
                ⚠️ 注意：当前填写的模型为 <b>{model}</b>，但上方 API 接口地址仍为 DeepSeek
                官方（api.deepseek.com）。 DeepSeek 官方不支持该模型，且不会认可该模型的
                Key。请将上方接口地址修改为您所使用的中转服务商提供的地址（例如{' '}
                <code>https://您的中转域名/v1</code>）！
              </div>
            )}

            {/* Quick Presets */}
            <div className="mt-2.5">
              <span className="text-[11px] text-ink-4 block mb-1.5">常见服务商快捷填入：</span>
              <div className="flex flex-wrap gap-1.5 items-center">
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
                    className="rounded-full bg-surface-sunken px-2.5 py-1 text-[11px] text-ink-3 hover:bg-line hover:text-ink transition-colors border border-line/50"
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Temperature */}
          <div>
            <div className="flex justify-between items-center mb-1">
              <label className="font-medium text-ink-2">生成温度 (Temperature)</label>
              <span className="font-mono text-[12px] text-ink-3">{temperature.toFixed(2)}</span>
            </div>
            <input
              type="range"
              min="0"
              max="1"
              step="0.05"
              value={temperature}
              onChange={(e) => setTemperature(parseFloat(e.target.value))}
              className="w-full accent-brand-500"
            />
            <div className="flex justify-between text-[11px] text-ink-4">
              <span>0.0 (严谨专注)</span>
              <span>1.0 (多样发散)</span>
            </div>
          </div>

          {/* Test Status Banner */}
          {testResult && (
            <Card
              className={cn(
                'p-3',
                testResult.ok ? 'border-ok/30 bg-ok-soft' : 'border-bad/30 bg-bad-soft'
              )}
            >
              <p
                className={cn(
                  'text-[12px] leading-relaxed whitespace-pre-line',
                  testResult.ok ? 'text-ok' : 'text-bad'
                )}
              >
                {testResult.message}
              </p>
            </Card>
          )}

          {saveSuccess && (
            <Card className="border-ok/30 bg-ok-soft p-3">
              <p className="text-[12px] text-ok">配置已成功保存！</p>
            </Card>
          )}
        </div>

        <div className="mt-6 flex items-center justify-between border-t border-line pt-4">
          <Button variant="ghost" size="sm" onClick={handleTest} disabled={testing}>
            {testing ? (
              <span className="flex items-center gap-1.5">
                <Spinner /> 测试中…
              </span>
            ) : (
              '测试连通性'
            )}
          </Button>

          <div className="flex items-center gap-2">
            <Button variant="subtle" size="sm" onClick={onClose}>
              取消
            </Button>
            <Button variant="primary" size="sm" onClick={handleSave} disabled={saving}>
              {saving ? '保存中…' : '保存设置'}
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}
