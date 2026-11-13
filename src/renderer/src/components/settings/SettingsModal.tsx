import { useEffect, useState } from 'react'
import type { AiPublicConfig } from '@shared/types/domain'
import { call } from '../../lib/ipc'
import { cn } from '../../lib/cn'
import { useSettingsStore } from '../../stores/settings.store'
import { Badge, Button, Card, Spinner } from '../ui'

interface SettingsModalProps {
  isOpen: boolean
  onClose: () => void
}

function ToggleRow({
  title,
  description,
  checked,
  onChange
}: {
  title: string
  description: string
  checked: boolean
  onChange: (checked: boolean) => void
}): React.JSX.Element {
  return (
    <div className="flex items-start justify-between gap-6">
      <div className="min-w-0 flex-1">
        <p className="text-[13px] text-ink-2">{title}</p>
        <p className="mt-0.5 text-[11px] leading-relaxed text-ink-4">{description}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={cn(
          'relative mt-0.5 inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200',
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
    label: 'DeepSeek Chat',
    model: 'deepseek-chat',
    url: 'https://api.deepseek.com/v1'
  },
  {
    label: 'GPT-4o Mini',
    model: 'gpt-4o-mini',
    url: 'https://api.openai.com/v1'
  },
  {
    label: 'Qwen Plus',
    model: 'qwen-plus',
    url: 'https://dashscope.aliyuncs.com/compatible-mode/v1'
  },
  {
    label: 'GLM-4 Flash',
    model: 'glm-4-flash',
    url: 'https://open.bigmodel.cn/api/paas/v4'
  }
]

export default function SettingsModal({
  isOpen,
  onClose
}: SettingsModalProps): React.JSX.Element | null {
  const [config, setConfig] = useState<AiPublicConfig | null>(null)
  const { hideTranscript, setHideTranscript, hideStem, setHideStem } = useSettingsStore()
  const [baseUrl, setBaseUrl] = useState('')
  const [apiKey, setApiKey] = useState('')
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

  useEffect(() => {
    if (!isOpen) return
    setTestResult(null)
    setSaveSuccess(false)
    call(() => window.api.settings.getPublicAiConfig())
      .then((cfg) => {
        setConfig(cfg)
        setBaseUrl(cfg.baseUrl)
        setModel(cfg.model)
        setTemperature(cfg.temperature)
        setIsChangingKey(!cfg.hasKey)
      })
      .catch((err) => {
        console.error('获取设置失败', err)
      })
  }, [isOpen])

  if (!isOpen) return null

  const handleTest = async (): Promise<void> => {
    setTesting(true)
    setTestResult(null)
    try {
      const res = await call(() =>
        window.api.settings.testConnection({
          baseUrl,
          apiKey: isChangingKey ? apiKey : undefined,
          model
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
      const next = await call(() =>
        window.api.settings.setAiConfig({
          baseUrl,
          apiKey: isChangingKey ? apiKey : undefined,
          model,
          temperature
        })
      )
      setConfig(next)
      setApiKey('')
      setIsChangingKey(!next.hasKey)
      setSaveSuccess(true)
      setTimeout(() => setSaveSuccess(false), 2000)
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
        className="w-full max-w-lg rounded-card border border-line bg-surface p-6 shadow-float"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-line pb-4">
          <div>
            <h2 id="settings-dialog-title" className="text-[17px] font-medium text-ink">
              模型与设置
            </h2>
            <p className="mt-0.5 text-[12px] text-ink-3">
              配置 OpenAI 兼容协议的大模型（支持 DeepSeek / OpenAI / 阿里云百炼等）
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
          <p className="text-[12px] font-medium text-ink-2">训练偏好</p>
          <ToggleRow
            title="隐藏听力原文（盲听训练）"
            description="播放与做题时不默认显示逐句原文，面板中仍可随时点开对照。"
            checked={hideTranscript}
            onChange={setHideTranscript}
          />
          <ToggleRow
            title="隐藏题目题干（考场模式）"
            description="题干在音频中念出，界面只保留 A-D 选项，还原真实考场形式。"
            checked={hideStem}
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
                <input
                  type="password"
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder="sk-..."
                  className="w-full rounded-ctl border border-line bg-canvas px-3 py-2 text-ink placeholder:text-ink-4 focus:border-brand-500 focus:outline-none"
                />
                <p className="text-[11px] text-ink-4">
                  密钥在本地系统安全区加密存储，绝不泄露给渲染进程或远程服务器。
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

            {/* Quick Presets */}
            <div className="mt-2 flex flex-wrap gap-1.5 items-center">
              <span className="text-[11px] text-ink-4">快捷填入：</span>
              {PRESET_MODELS.map((p) => (
                <button
                  key={p.model}
                  type="button"
                  onClick={() => {
                    setModel(p.model)
                    setBaseUrl(p.url)
                  }}
                  className="rounded-full bg-surface-sunken px-2.5 py-0.5 text-[11px] text-ink-3 hover:bg-line hover:text-ink transition-colors"
                >
                  {p.label}
                </button>
              ))}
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
              className={
                testResult.ok ? 'border-ok/30 bg-ok-soft p-3' : 'border-bad/30 bg-bad-soft p-3'
              }
            >
              <p className={testResult.ok ? 'text-[12px] text-ok' : 'text-[12px] text-bad'}>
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
