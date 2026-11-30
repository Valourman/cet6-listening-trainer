import { Component, type ErrorInfo, type ReactNode } from 'react'
import { AlertCircleIcon, ArrowLeftIcon, CopyIcon, RefreshIcon } from '../ui/icons'
import { Button, Surface, toast } from '../ui'

interface ErrorBoundaryProps {
  children: ReactNode
  onGoHome?: () => void
  homeLabel?: string
  isRoot?: boolean
}

interface ErrorBoundaryState {
  error: Error | null
  copied: boolean
}

/** 页面内容区错误边界：捕获渲染期异常并提供重试、复制报错与返回入口，不影响顶栏与侧栏切换 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null, copied: false }

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return { error, copied: false }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[ErrorBoundary] 页面渲染异常：', error, info.componentStack)
  }

  private handleReset = (): void => {
    this.setState({ error: null, copied: false })
  }

  private handleCopy = (): void => {
    const err = this.state.error
    if (!err) return
    const payload = [err.name, err.message, err.stack].filter(Boolean).join('\n')
    navigator.clipboard
      ?.writeText(payload)
      .then(() => {
        this.setState({ copied: true })
        toast.success('错误详情已复制到剪贴板')
      })
      .catch(() => {
        toast.error('无法访问剪贴板，请手动选中错误信息复制')
      })
  }

  render(): ReactNode {
    if (this.state.error) {
      const { onGoHome, homeLabel = '返回听力真题', isRoot = false } = this.props
      return (
        <Surface elevation="raised" padding="lg" className="mx-auto my-6 max-w-2xl border-bad/35">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-ctl border border-bad/30 bg-bad-soft text-bad">
              <AlertCircleIcon size="md" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="font-mono text-micro tracking-wider text-bad uppercase">
                {isRoot ? 'APPLICATION ERROR' : 'RENDER ERROR'}
              </p>
              <h2 className="mt-0.5 text-heading font-semibold text-ink">
                {isRoot ? '应用界面遇到意外错误' : '该视图渲染遇到意外错误'}
              </h2>
              <p className="mt-1 text-fine leading-relaxed text-ink-3">
                {isRoot
                  ? '本地学习数据已安全保存在 SQLite 数据库中，你可以尝试重置视图或重载应用恢复。'
                  : '已隔离当前页面，您的音频、作答进度与其余导航区仍可正常使用。'}
              </p>
            </div>
          </div>

          <pre className="selectable mt-4 max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-ctl border border-line bg-surface-sunken p-3.5 font-mono text-caption leading-relaxed text-bad">
            {this.state.error.message || '未知错误'}
          </pre>

          <div className="mt-5 flex flex-wrap items-center gap-2.5">
            <Button
              variant="primary"
              size="sm"
              leftIcon={<RefreshIcon size="sm" />}
              onClick={this.handleReset}
            >
              重试加载
            </Button>
            {isRoot && (
              <Button
                variant="outline"
                size="sm"
                leftIcon={<RefreshIcon size="sm" />}
                onClick={() => window.location.reload()}
              >
                重载应用
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              leftIcon={<CopyIcon size="sm" />}
              onClick={this.handleCopy}
            >
              {this.state.copied ? '已复制详情' : '复制错误详情'}
            </Button>
            {onGoHome && (
              <Button
                variant="ghost"
                size="sm"
                leftIcon={<ArrowLeftIcon size="sm" />}
                onClick={onGoHome}
              >
                {homeLabel}
              </Button>
            )}
          </div>
        </Surface>
      )
    }

    return this.props.children
  }
}
