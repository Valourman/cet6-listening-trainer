import { useEffect, useState } from 'react'
import type { UpdateStatus } from '@shared/types/domain'
import { call } from '../../lib/ipc'
import { Button, Divider, InlineAlert, SectionLabel } from '../ui'

export interface DataBackupNotice {
  tone: 'ok' | 'warn' | 'bad'
  message: string
  needsRelaunch?: boolean
}

interface DataBackupSectionProps {
  updateStatus: UpdateStatus | null
  setUpdateStatus: (status: UpdateStatus | null) => void
  /** 模考进行中禁用恢复数据库、应用重启及安装更新等会中断考场的操作 */
  lockDangerActions?: boolean
  dataNotice: DataBackupNotice | null
  onDataNoticeChange: (notice: DataBackupNotice | null) => void
}

export function DataBackupSection({
  updateStatus,
  setUpdateStatus,
  lockDangerActions = false,
  dataNotice,
  onDataNoticeChange
}: DataBackupSectionProps): React.JSX.Element {
  const [dataBusy, setDataBusy] = useState<'backup' | 'restore' | 'vocab' | 'wrongbook' | null>(null)
  const [updateBusy, setUpdateBusy] = useState<'check' | 'download' | null>(null)
  const [appVersion, setAppVersion] = useState<string | null>(null)

  useEffect(() => {
    if (updateStatus?.currentVersion) return
    let cancelled = false
    call(() => window.api.app.health())
      .then((health) => {
        if (!cancelled && health?.appVersion) {
          setAppVersion(health.appVersion)
        }
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [updateStatus?.currentVersion])

  const resolvedVersion = updateStatus?.currentVersion || appVersion || '—'

  return (
    <section id="settings-group-data" className="space-y-4">
      <SectionLabel index="04" ruled>
        数据与备份
      </SectionLabel>

      <p className="text-caption leading-relaxed text-ink-3">
        所有真题作答、错题笔记、生词本与词书进度均存储在本地 SQLite 数据库中。建议定期备份数据库文件，用于换机迁移或防误删。
      </p>

      {lockDangerActions && (
        <InlineAlert tone="info">
          全真模考进行中，已暂时禁用数据库恢复、应用重启与更新安装，以避免中断当前考场进度。
        </InlineAlert>
      )}

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <Button
          variant="outline"
          size="sm"
          loading={dataBusy === 'backup'}
          disabled={dataBusy !== null}
          onClick={async () => {
            setDataBusy('backup')
            onDataNoticeChange(null)
            try {
              const res = await call(() => window.api.data.exportBackup())
              if (!res.canceled && res.filePath) {
                const mb = res.sizeBytes ? `${(res.sizeBytes / (1024 * 1024)).toFixed(2)} MB` : ''
                onDataNoticeChange({
                  tone: 'ok',
                  message: `数据库备份成功：${res.filePath}${mb ? `（${mb}）` : ''}`
                })
              }
            } catch (e) {
              onDataNoticeChange({
                tone: 'bad',
                message: `备份失败：${e instanceof Error ? e.message : String(e)}`
              })
            } finally {
              setDataBusy(null)
            }
          }}
        >
          一键备份数据库 (.db)
        </Button>

        <Button
          variant="outline"
          size="sm"
          loading={dataBusy === 'restore'}
          disabled={dataBusy !== null || lockDangerActions}
          title={lockDangerActions ? '全真模考进行中，请先交卷或退出考场后再恢复数据库' : undefined}
          onClick={async () => {
            if (lockDangerActions) return
            setDataBusy('restore')
            onDataNoticeChange(null)
            try {
              const res = await call(() => window.api.data.importBackup())
              if (!res.canceled && res.restored) {
                onDataNoticeChange({
                  tone: 'warn',
                  needsRelaunch: true,
                  message:
                    '数据库已从备份恢复（恢复前已自动快照当前库）。请点击「立即重启应用」加载新库；若系跨设备迁移，重启后请重新填入 API Key。'
                })
              }
            } catch (e) {
              onDataNoticeChange({
                tone: 'bad',
                message: `恢复失败：${e instanceof Error ? e.message : String(e)}`
              })
            } finally {
              setDataBusy(null)
            }
          }}
        >
          从备份恢复数据库
        </Button>

        <Button
          variant="outline"
          size="sm"
          loading={dataBusy === 'vocab'}
          disabled={dataBusy !== null}
          onClick={async () => {
            setDataBusy('vocab')
            onDataNoticeChange(null)
            try {
              const res = await call(() => window.api.data.exportVocabCsv())
              if (!res.canceled && res.filePath) {
                onDataNoticeChange({
                  tone: 'ok',
                  message: `已导出 ${res.count ?? 0} 条生词（Anki 兼容 CSV）：${res.filePath}`
                })
              }
            } catch (e) {
              onDataNoticeChange({
                tone: 'bad',
                message: `导出失败：${e instanceof Error ? e.message : String(e)}`
              })
            } finally {
              setDataBusy(null)
            }
          }}
        >
          导出个人生词本 (Anki CSV)
        </Button>

        <Button
          variant="outline"
          size="sm"
          loading={dataBusy === 'wrongbook'}
          disabled={dataBusy !== null}
          onClick={async () => {
            setDataBusy('wrongbook')
            onDataNoticeChange(null)
            try {
              const res = await call(() => window.api.data.exportWrongBookMarkdown())
              if (!res.canceled && res.filePath) {
                onDataNoticeChange({
                  tone: 'ok',
                  message: `已导出 ${res.count ?? 0} 条全科错题复习讲义：${res.filePath}`
                })
              }
            } catch (e) {
              onDataNoticeChange({
                tone: 'bad',
                message: `导出失败：${e instanceof Error ? e.message : String(e)}`
              })
            } finally {
              setDataBusy(null)
            }
          }}
        >
          导出全科错题讲义 (Markdown)
        </Button>
      </div>

      {/* needsRelaunch 横幅已提升至设置弹窗顶部持久展示；此处仅展示普通导出/错误提示 */}
      {dataNotice && !dataNotice.needsRelaunch && (
        <InlineAlert tone={dataNotice.tone}>{dataNotice.message}</InlineAlert>
      )}

      <Divider />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-fine font-semibold text-ink">自动更新（差量下载）</p>
          <p className="text-caption text-ink-3">
            {updateStatus?.message ??
              `当前版本 v${resolvedVersion}；音频不变时代码升级只下载几 MB 差分块`}
            {updateStatus?.phase === 'downloading' && updateStatus.percent !== undefined
              ? `（${updateStatus.percent}%）`
              : ''}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="xs"
            variant="outline"
            loading={updateBusy === 'check'}
            disabled={updateBusy !== null}
            onClick={async () => {
              setUpdateBusy('check')
              try {
                const status = await call(() => window.api.updater.check())
                setUpdateStatus(status)
              } catch (e) {
                setUpdateStatus({
                  phase: 'error',
                  currentVersion: resolvedVersion,
                  message: `检查更新失败：${e instanceof Error ? e.message : String(e)}`
                })
              } finally {
                setUpdateBusy(null)
              }
            }}
          >
            检查更新
          </Button>
          {updateStatus?.phase === 'available' && (
            <Button
              size="xs"
              variant="primary"
              loading={updateBusy === 'download'}
              disabled={updateBusy !== null}
              onClick={async () => {
                setUpdateBusy('download')
                try {
                  const status = await call(() => window.api.updater.download())
                  setUpdateStatus(status)
                } catch (e) {
                  setUpdateStatus({
                    phase: 'error',
                    currentVersion: resolvedVersion,
                    message: `下载更新失败：${e instanceof Error ? e.message : String(e)}`
                  })
                } finally {
                  setUpdateBusy(null)
                }
              }}
            >
              下载差量更新
            </Button>
          )}
          {updateStatus?.phase === 'downloaded' && (
            <Button
              size="xs"
              variant="primary"
              disabled={lockDangerActions}
              title={lockDangerActions ? '全真模考进行中，请先交卷或退出考场后再安装更新' : undefined}
              onClick={() => void window.api.updater.install()}
            >
              重启并安装
            </Button>
          )}
        </div>
      </div>
    </section>
  )
}
