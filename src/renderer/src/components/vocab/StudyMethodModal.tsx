import { useEffect, useMemo, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import type {
  SrsCurvePreset,
  VocabOrderPolicy,
  VocabQueuePolicy,
  VocabRequeuePolicy,
  VocabStudyMethod,
  WordbookCardMode,
  WordbookStudyMode
} from '@shared/types/domain'
import { cn } from '../../lib/cn'
import {
  MAX_CUSTOM_STUDY_METHODS,
  MAX_STUDY_METHOD_NAME_LENGTH,
  ORDER_POLICY_OPTIONS,
  PRESET_STUDY_METHODS,
  QUEUE_POLICY_OPTIONS,
  REQUEUE_POLICY_OPTIONS,
  SRS_PRESET_OPTIONS,
  STUDY_MODES,
  STUDY_MODE_META,
  WORD_CARD_MODES,
  resolveActiveStudyMethod
} from '../../lib/study-methods'
import { useSettingsStore } from '../../stores/settings.store'
import {
  Badge,
  Button,
  CheckIcon,
  CopyIcon,
  Dialog,
  Divider,
  InlineAlert,
  Input,
  PlusIcon,
  Segmented,
  Select,
  Slider,
  SlidersIcon,
  Switch,
  TrashIcon,
  toast,
  type SegmentedOption,
  type SelectOption
} from '../ui'

const MAX_MODAL_DESC_LENGTH = 80
const MIN_MODAL_SESSION_SIZE = 10
const MAX_MODAL_SESSION_SIZE = 80
const MODAL_SESSION_STEP = 5

export interface StudyMethodModalProps {
  open: boolean
  onClose: () => void
}

interface MethodFormState {
  name: string
  description: string
  mode: WordbookStudyMode
  mixedModes: WordbookCardMode[]
  orderPolicy: VocabOrderPolicy
  queuePolicy: VocabQueuePolicy
  sessionSize: number
  srsPreset: SrsCurvePreset
  requeuePolicy: VocabRequeuePolicy
  autoAddWrongToPersonal: boolean
  autoAdvanceOnCorrect: boolean
  showPhoneticOnFront: boolean
  showExampleOnFront: boolean
}

const MODE_SELECT_OPTIONS: readonly SelectOption[] = STUDY_MODES.map((m) => ({
  value: m,
  label: `${STUDY_MODE_META[m].label}（${STUDY_MODE_META[m].shortLabel}）`
}))

const ORDER_SELECT_OPTIONS: readonly SelectOption[] = ORDER_POLICY_OPTIONS.map((o) => ({
  value: o.value,
  label: o.label
}))

const QUEUE_SELECT_OPTIONS: readonly SelectOption[] = QUEUE_POLICY_OPTIONS.map((o) => ({
  value: o.value,
  label: o.label
}))

const SRS_SEGMENTED_OPTIONS: readonly SegmentedOption<SrsCurvePreset>[] = SRS_PRESET_OPTIONS.map(
  (o) => ({
    value: o.value,
    label: o.label
  })
)

const REQUEUE_SEGMENTED_OPTIONS: readonly SegmentedOption<VocabRequeuePolicy>[] =
  REQUEUE_POLICY_OPTIONS.map((o) => ({
    value: o.value,
    label: o.label
  }))

function clampModalSessionSize(size: number): number {
  if (!Number.isFinite(size)) return 25
  const stepped = Math.round(size / MODAL_SESSION_STEP) * MODAL_SESSION_STEP
  return Math.min(MAX_MODAL_SESSION_SIZE, Math.max(MIN_MODAL_SESSION_SIZE, stepped))
}

function toFormState(method: VocabStudyMethod, overrideName?: string): MethodFormState {
  const mixed =
    method.mixedModes.length >= 2
      ? [...method.mixedModes]
      : (['flashcard', 'choice'] as WordbookCardMode[])
  return {
    name: (overrideName ?? method.name).slice(0, MAX_STUDY_METHOD_NAME_LENGTH),
    description: method.description.slice(0, MAX_MODAL_DESC_LENGTH),
    mode: method.mode,
    mixedModes: mixed,
    orderPolicy: method.orderPolicy,
    queuePolicy: method.queuePolicy,
    sessionSize: clampModalSessionSize(method.sessionSize),
    srsPreset: method.srsPreset,
    requeuePolicy: method.requeuePolicy,
    autoAddWrongToPersonal: method.autoAddWrongToPersonal,
    autoAdvanceOnCorrect: method.autoAdvanceOnCorrect,
    showPhoneticOnFront: method.showPhoneticOnFront,
    showExampleOnFront: method.showExampleOnFront
  }
}

function getOptionLabel<T extends string>(
  list: readonly { value: T; label: string; description: string }[],
  value: T
): { label: string; description: string } {
  return list.find((item) => item.value === value) ?? list[0]
}

export function StudyMethodModal({ open, onClose }: StudyMethodModalProps): React.JSX.Element {
  const {
    activeStudyMethodId,
    customStudyMethods,
    selectStudyMethod,
    createCustomStudyMethod,
    updateCustomStudyMethod,
    deleteCustomStudyMethod
  } = useSettingsStore(
    useShallow((s) => ({
      activeStudyMethodId: s.activeStudyMethodId,
      customStudyMethods: s.customStudyMethods,
      selectStudyMethod: s.selectStudyMethod,
      createCustomStudyMethod: s.createCustomStudyMethod,
      updateCustomStudyMethod: s.updateCustomStudyMethod,
      deleteCustomStudyMethod: s.deleteCustomStudyMethod
    }))
  )

  const [selectedId, setSelectedId] = useState<string>(() =>
    resolveActiveStudyMethod(activeStudyMethodId, customStudyMethods).id
  )
  const [isCreating, setIsCreating] = useState(false)
  const [form, setForm] = useState<MethodFormState>(() =>
    toFormState(PRESET_STUDY_METHODS[0])
  )
  const [formError, setFormError] = useState<string | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)

  const allMethods = useMemo(
    () => [...PRESET_STUDY_METHODS, ...customStudyMethods],
    [customStudyMethods]
  )

  // 打开弹窗时定位到当前启用方案并清空临时校验状态
  useEffect(() => {
    if (!open) return
    const current = resolveActiveStudyMethod(activeStudyMethodId, customStudyMethods)
    setSelectedId(current.id)
    setIsCreating(false)
    setForm(toFormState(current))
    setFormError(null)
    setConfirmDeleteId(null)
  }, [open, activeStudyMethodId, customStudyMethods])

  const selectedMethod = useMemo(() => {
    if (isCreating) return null
    return allMethods.find((m) => m.id === selectedId) ?? PRESET_STUDY_METHODS[0]
  }, [allMethods, isCreating, selectedId])

  const isEditingCustom = !isCreating && Boolean(selectedMethod && !selectedMethod.isPreset)
  const reachedCustomLimit = customStudyMethods.length >= MAX_CUSTOM_STUDY_METHODS

  const handleSelectMethodItem = (method: VocabStudyMethod): void => {
    setIsCreating(false)
    setSelectedId(method.id)
    setForm(toFormState(method))
    setFormError(null)
    setConfirmDeleteId(null)
  }

  const handleStartCreate = (baseMethod?: VocabStudyMethod): void => {
    if (reachedCustomLimit) {
      toast.warn(`最多保存 ${MAX_CUSTOM_STUDY_METHODS} 套自定义学习方法`)
      return
    }
    const base = baseMethod ?? PRESET_STUDY_METHODS[0]
    const suggestedName = baseMethod
      ? `${base.name.slice(0, MAX_STUDY_METHOD_NAME_LENGTH - 4)}·自定义`
      : '我的专研方案'
    setIsCreating(true)
    setForm(toFormState(base, suggestedName))
    setFormError(null)
    setConfirmDeleteId(null)
  }

  const handleToggleMixedMode = (cardMode: WordbookCardMode): void => {
    setForm((prev) => {
      const exists = prev.mixedModes.includes(cardMode)
      if (exists) {
        if (prev.mixedModes.length <= 2) {
          setFormError('多维混合模式至少需要保留 2 种题型')
          return prev
        }
        setFormError(null)
        return {
          ...prev,
          mixedModes: prev.mixedModes.filter((m) => m !== cardMode)
        }
      }
      setFormError(null)
      return {
        ...prev,
        mixedModes: [...prev.mixedModes, cardMode]
      }
    })
  }

  const handleActivatePreset = (preset: VocabStudyMethod): void => {
    selectStudyMethod(preset.id)
    toast.success(`已启用学习方法「${preset.name}」`)
    onClose()
  }

  const handleSaveAndActivate = (): void => {
    const cleanName = form.name.trim().slice(0, MAX_STUDY_METHOD_NAME_LENGTH)
    if (!cleanName) {
      setFormError('请填写学习方法名称（不超过 24 字）')
      return
    }
    if (form.mode === 'mixed' && form.mixedModes.length < 2) {
      setFormError('选择「多维混合」模式时，请至少勾选 2 种训练题型')
      return
    }

    const payload = {
      name: cleanName,
      description: form.description.trim().slice(0, MAX_MODAL_DESC_LENGTH),
      mode: form.mode,
      mixedModes: form.mixedModes,
      orderPolicy: form.orderPolicy,
      queuePolicy: form.queuePolicy,
      sessionSize: clampModalSessionSize(form.sessionSize),
      srsPreset: form.srsPreset,
      requeuePolicy: form.requeuePolicy,
      autoAddWrongToPersonal: form.autoAddWrongToPersonal,
      autoAdvanceOnCorrect: form.autoAdvanceOnCorrect,
      showPhoneticOnFront: form.showPhoneticOnFront,
      showExampleOnFront: form.showExampleOnFront
    }

    if (isCreating) {
      const created = createCustomStudyMethod({ ...payload, activate: true })
      if (!created) {
        setFormError(`保存失败：最多支持 ${MAX_CUSTOM_STUDY_METHODS} 套自定义学习方法`)
        return
      }
      toast.success(`已创建并启用「${created.name}」`)
      onClose()
      return
    }

    if (selectedMethod && !selectedMethod.isPreset) {
      const updated = updateCustomStudyMethod(selectedMethod.id, payload)
      if (!updated) {
        setFormError('未找到该自定义方案，请刷新重试')
        return
      }
      selectStudyMethod(updated.id)
      toast.success(`已更新并启用「${updated.name}」`)
      onClose()
    }
  }

  const handleConfirmDelete = (): void => {
    if (!selectedMethod || selectedMethod.isPreset) return
    const targetId = selectedMethod.id
    const targetName = selectedMethod.name
    deleteCustomStudyMethod(targetId)
    setConfirmDeleteId(null)
    toast.info(`已删除自定义方案「${targetName}」`)
    const nextFallback = resolveActiveStudyMethod(
      useSettingsStore.getState().activeStudyMethodId,
      useSettingsStore.getState().customStudyMethods
    )
    setSelectedId(nextFallback.id)
    setForm(toFormState(nextFallback))
  }

  const currentSrsMeta = getOptionLabel(SRS_PRESET_OPTIONS, form.srsPreset)
  const currentRequeueMeta = getOptionLabel(REQUEUE_POLICY_OPTIONS, form.requeuePolicy)
  const currentOrderMeta = getOptionLabel(ORDER_POLICY_OPTIONS, form.orderPolicy)
  const currentQueueMeta = getOptionLabel(QUEUE_POLICY_OPTIONS, form.queuePolicy)

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      title="背词学习方法与策略编排"
      description="组合训练题型、取词顺序、新旧穿插、遗忘曲线节奏与错词回炉规则，打造专属刷词流。"
      bodyClassName="max-h-[74vh] overflow-y-auto p-0"
    >
      <div className="flex min-h-[28rem] flex-col md:flex-row">
        {/* 左侧方案列表 */}
        <aside className="flex w-full shrink-0 flex-col justify-between border-b border-line bg-surface-sunken/50 p-4 md:w-64 md:border-b-0 md:border-r">
          <div className="space-y-4">
            <div>
              <div className="mb-2 flex items-center justify-between px-1">
                <span className="font-mono text-micro font-semibold uppercase tracking-wider text-ink-3">
                  预置方案
                </span>
                <span className="text-micro text-ink-3">{PRESET_STUDY_METHODS.length} 套</span>
              </div>
              <div className="space-y-1">
                {PRESET_STUDY_METHODS.map((preset) => {
                  const selected = !isCreating && selectedMethod?.id === preset.id
                  const active = activeStudyMethodId === preset.id
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => handleSelectMethodItem(preset)}
                      className={cn(
                        'flex w-full items-center justify-between gap-2 rounded-ctl border px-3 py-2 text-left transition-colors',
                        selected
                          ? 'border-accent/50 bg-accent-soft/80 text-accent'
                          : 'border-transparent text-ink-2 hover:bg-surface hover:text-ink'
                      )}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-fine font-medium">{preset.name}</span>
                          {active && (
                            <Badge tone="brand" className="px-1.5 py-0 text-micro leading-4">
                              启用中
                            </Badge>
                          )}
                        </div>
                        <p className="mt-0.5 truncate text-micro text-ink-3">
                          {STUDY_MODE_META[preset.mode].shortLabel} · {preset.sessionSize} 词/轮
                        </p>
                      </div>
                    </button>
                  )
                })}
              </div>
            </div>

            <Divider />

            <div>
              <div className="mb-2 flex items-center justify-between px-1">
                <span className="font-mono text-micro font-semibold uppercase tracking-wider text-ink-3">
                  我的自定义
                </span>
                <span className="tnum text-micro text-ink-3">
                  {customStudyMethods.length}/{MAX_CUSTOM_STUDY_METHODS}
                </span>
              </div>
              {customStudyMethods.length === 0 ? (
                <p className="rounded-ctl border border-dashed border-line px-3 py-3 text-center text-caption text-ink-3">
                  暂无自定义方案，可点击下方按钮新建或基于预置复制。
                </p>
              ) : (
                <div className="space-y-1">
                  {customStudyMethods.map((method) => {
                    const selected = !isCreating && selectedMethod?.id === method.id
                    const active = activeStudyMethodId === method.id
                    return (
                      <button
                        key={method.id}
                        type="button"
                        onClick={() => handleSelectMethodItem(method)}
                        className={cn(
                          'flex w-full items-center justify-between gap-2 rounded-ctl border px-3 py-2 text-left transition-colors',
                          selected
                            ? 'border-accent/50 bg-accent-soft/80 text-accent'
                            : 'border-transparent text-ink-2 hover:bg-surface hover:text-ink'
                        )}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-fine font-medium">{method.name}</span>
                            {active && (
                              <Badge tone="brand" className="px-1.5 py-0 text-micro leading-4">
                                启用中
                              </Badge>
                            )}
                          </div>
                          <p className="mt-0.5 truncate text-micro text-ink-3">
                            {STUDY_MODE_META[method.mode].shortLabel} · {method.sessionSize} 词/轮
                          </p>
                        </div>
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
          </div>

          <div className="mt-4 border-t border-line pt-3">
            <Button
              variant={isCreating ? 'primary' : 'outline'}
              size="sm"
              className="w-full"
              disabled={reachedCustomLimit}
              leftIcon={<PlusIcon size="xs" />}
              onClick={() => handleStartCreate()}
            >
              新建学习方法
            </Button>
            {reachedCustomLimit && (
              <p className="mt-1.5 text-center text-micro text-ink-3">
                已达 {MAX_CUSTOM_STUDY_METHODS} 套上限，可删除旧方案后新建
              </p>
            )}
          </div>
        </aside>

        {/* 右侧详情与配置面板 */}
        <div className="flex flex-1 flex-col justify-between p-5">
          {selectedMethod && selectedMethod.isPreset && !isCreating ? (
            /* 预置方案只读摘要视图 */
            <div className="flex flex-1 flex-col justify-between space-y-5">
              <div className="space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-title font-semibold text-ink">{selectedMethod.name}</h3>
                      <Badge tone="neutral">系统预置</Badge>
                      {activeStudyMethodId === selectedMethod.id && (
                        <Badge tone="ok">当前使用中</Badge>
                      )}
                    </div>
                    <p className="mt-1.5 text-fine leading-relaxed text-ink-2">
                      {selectedMethod.description}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="rounded-ctl border border-line bg-surface-sunken/60 p-3">
                    <p className="text-micro text-ink-3">主训练模式</p>
                    <p className="mt-1 text-fine font-semibold text-ink">
                      {STUDY_MODE_META[selectedMethod.mode].label}
                    </p>
                    <p className="mt-0.5 text-caption text-ink-3">
                      {STUDY_MODE_META[selectedMethod.mode].description}
                    </p>
                    {selectedMethod.mode === 'mixed' && (
                      <div className="mt-2 flex flex-wrap gap-1">
                        {selectedMethod.mixedModes.map((m) => (
                          <Badge key={m} tone="brand">
                            {STUDY_MODE_META[m].shortLabel}
                          </Badge>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="rounded-ctl border border-line bg-surface-sunken/60 p-3">
                    <p className="text-micro text-ink-3">记忆曲线节奏</p>
                    <p className="mt-1 text-fine font-semibold text-ink">
                      {getOptionLabel(SRS_PRESET_OPTIONS, selectedMethod.srsPreset).label}
                    </p>
                    <p className="mt-0.5 text-caption text-ink-3">
                      {getOptionLabel(SRS_PRESET_OPTIONS, selectedMethod.srsPreset).description}
                    </p>
                  </div>

                  <div className="rounded-ctl border border-line bg-surface-sunken/60 p-3">
                    <p className="text-micro text-ink-3">取词顺序与新旧队列</p>
                    <p className="mt-1 text-fine font-semibold text-ink">
                      {getOptionLabel(ORDER_POLICY_OPTIONS, selectedMethod.orderPolicy).label} ·{' '}
                      {getOptionLabel(QUEUE_POLICY_OPTIONS, selectedMethod.queuePolicy).label}
                    </p>
                    <p className="mt-0.5 text-caption text-ink-3">
                      单轮上限 {selectedMethod.sessionSize} 词
                    </p>
                  </div>

                  <div className="rounded-ctl border border-line bg-surface-sunken/60 p-3">
                    <p className="text-micro text-ink-3">错词回炉策略</p>
                    <p className="mt-1 text-fine font-semibold text-ink">
                      {getOptionLabel(REQUEUE_POLICY_OPTIONS, selectedMethod.requeuePolicy).label}
                    </p>
                    <p className="mt-0.5 text-caption text-ink-3">
                      {
                        getOptionLabel(REQUEUE_POLICY_OPTIONS, selectedMethod.requeuePolicy)
                          .description
                      }
                    </p>
                  </div>
                </div>

                <div className="rounded-ctl border border-line bg-surface-sunken/40 p-3.5">
                  <p className="mb-2 text-micro font-semibold uppercase tracking-wider text-ink-3">
                    交互与辅助开关
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Badge tone={selectedMethod.autoAddWrongToPersonal ? 'ok' : 'neutral'}>
                      答错自动入生词本：{selectedMethod.autoAddWrongToPersonal ? '开启' : '关闭'}
                    </Badge>
                    <Badge tone={selectedMethod.autoAdvanceOnCorrect ? 'ok' : 'neutral'}>
                      答对自动下一题：{selectedMethod.autoAdvanceOnCorrect ? '开启' : '关闭'}
                    </Badge>
                    <Badge tone={selectedMethod.showPhoneticOnFront ? 'ok' : 'neutral'}>
                      正面显音标：{selectedMethod.showPhoneticOnFront ? '开启' : '关闭'}
                    </Badge>
                    <Badge tone={selectedMethod.showExampleOnFront ? 'ok' : 'neutral'}>
                      正面显例句：{selectedMethod.showExampleOnFront ? '开启' : '关闭'}
                    </Badge>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4">
                <Button
                  variant="outline"
                  size="sm"
                  leftIcon={<CopyIcon size="xs" />}
                  disabled={reachedCustomLimit}
                  onClick={() => handleStartCreate(selectedMethod)}
                >
                  基于此方案复制并自定义
                </Button>

                <Button
                  variant="primary"
                  size="sm"
                  leftIcon={<CheckIcon size="xs" />}
                  disabled={activeStudyMethodId === selectedMethod.id}
                  onClick={() => handleActivatePreset(selectedMethod)}
                >
                  {activeStudyMethodId === selectedMethod.id ? '当前已启用' : '启用此方案'}
                </Button>
              </div>
            </div>
          ) : (
            /* 新建或编辑自定义方案表单 */
            <div className="flex flex-1 flex-col justify-between space-y-5">
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <SlidersIcon size="sm" className="text-accent" />
                    <h3 className="text-title font-semibold text-ink">
                      {isCreating ? '新建学习方法' : '编辑自定义学习方法'}
                    </h3>
                  </div>
                  <Badge tone="brand">{isCreating ? '新建草稿' : '自定义'}</Badge>
                </div>

                {formError && (
                  <InlineAlert tone="bad" onDismiss={() => setFormError(null)}>
                    {formError}
                  </InlineAlert>
                )}

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Input
                    label="方法名称"
                    value={form.name}
                    maxLength={MAX_STUDY_METHOD_NAME_LENGTH}
                    placeholder="如：考前听写冲刺"
                    hint={`${form.name.trim().length}/${MAX_STUDY_METHOD_NAME_LENGTH} 字`}
                    onChange={(e) => {
                      setFormError(null)
                      setForm((prev) => ({ ...prev, name: e.target.value }))
                    }}
                  />
                  <Input
                    label="方案简介"
                    value={form.description}
                    maxLength={MAX_MODAL_DESC_LENGTH}
                    placeholder="简述适合的备考阶段与训练重点"
                    hint={`${form.description.trim().length}/${MAX_MODAL_DESC_LENGTH} 字`}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, description: e.target.value }))
                    }
                  />
                </div>

                <div className="space-y-2">
                  <Select
                    label="主训练模式"
                    options={MODE_SELECT_OPTIONS}
                    value={form.mode}
                    hint={STUDY_MODE_META[form.mode].description}
                    onChange={(e) => {
                      const nextMode = e.target.value as WordbookStudyMode
                      setFormError(null)
                      setForm((prev) => ({ ...prev, mode: nextMode }))
                    }}
                  />

                  {form.mode === 'mixed' && (
                    <div className="rounded-ctl border border-line bg-surface-sunken/60 p-3">
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <span className="text-caption font-medium text-ink">
                          混合题型池（至少选择 2 项）
                        </span>
                        <span className="tnum text-micro text-ink-3">
                          已选 {form.mixedModes.length} 项
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {WORD_CARD_MODES.map((m) => {
                          const checked = form.mixedModes.includes(m)
                          return (
                            <button
                              key={m}
                              type="button"
                              aria-pressed={checked}
                              onClick={() => handleToggleMixedMode(m)}
                              className={cn(
                                'inline-flex items-center gap-1.5 rounded-pill border px-3 py-1 text-caption font-medium transition-colors',
                                checked
                                  ? 'border-accent bg-accent-soft text-accent'
                                  : 'border-line bg-surface text-ink-3 hover:border-line-strong hover:text-ink'
                              )}
                            >
                              {checked && <CheckIcon size="xs" />}
                              <span>{STUDY_MODE_META[m].label}</span>
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Select
                    label="取词顺序"
                    options={ORDER_SELECT_OPTIONS}
                    value={form.orderPolicy}
                    hint={currentOrderMeta.description}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        orderPolicy: e.target.value as VocabOrderPolicy
                      }))
                    }
                  />
                  <Select
                    label="新旧队列策略"
                    options={QUEUE_SELECT_OPTIONS}
                    value={form.queuePolicy}
                    hint={currentQueueMeta.description}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        queuePolicy: e.target.value as VocabQueuePolicy
                      }))
                    }
                  />
                </div>

                <Slider
                  label="单轮词数"
                  min={MIN_MODAL_SESSION_SIZE}
                  max={MAX_MODAL_SESSION_SIZE}
                  step={MODAL_SESSION_STEP}
                  value={form.sessionSize}
                  valueText={`${form.sessionSize} 词/轮`}
                  onValueChange={(val) =>
                    setForm((prev) => ({
                      ...prev,
                      sessionSize: clampModalSessionSize(val)
                    }))
                  }
                />

                <div className="space-y-1.5">
                  <span className="block text-fine font-medium text-ink">记忆曲线节奏</span>
                  <Segmented
                    fullWidth
                    size="sm"
                    aria-label="记忆曲线节奏"
                    options={SRS_SEGMENTED_OPTIONS}
                    value={form.srsPreset}
                    onChange={(val) => setForm((prev) => ({ ...prev, srsPreset: val }))}
                  />
                  <p className="text-caption text-ink-3">{currentSrsMeta.description}</p>
                </div>

                <div className="space-y-1.5">
                  <span className="block text-fine font-medium text-ink">错词回炉策略</span>
                  <Segmented
                    fullWidth
                    size="sm"
                    aria-label="错词回炉策略"
                    options={REQUEUE_SEGMENTED_OPTIONS}
                    value={form.requeuePolicy}
                    onChange={(val) => setForm((prev) => ({ ...prev, requeuePolicy: val }))}
                  />
                  <p className="text-caption text-ink-3">{currentRequeueMeta.description}</p>
                </div>

                <Divider />

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Switch
                    label="答错自动入生词本"
                    description="答错或忘光时自动收入个人生词本"
                    checked={form.autoAddWrongToPersonal}
                    onCheckedChange={(checked) =>
                      setForm((prev) => ({ ...prev, autoAddWrongToPersonal: checked }))
                    }
                  />
                  <Switch
                    label="答对自动切下一题"
                    description="选择题答对约 0.75 秒后自动进入下一词"
                    checked={form.autoAdvanceOnCorrect}
                    onCheckedChange={(checked) =>
                      setForm((prev) => ({ ...prev, autoAdvanceOnCorrect: checked }))
                    }
                  />
                  <Switch
                    label="卡片正面显示音标"
                    description="关闭后词卡正面先隐藏音标以自测读音"
                    checked={form.showPhoneticOnFront}
                    onCheckedChange={(checked) =>
                      setForm((prev) => ({ ...prev, showPhoneticOnFront: checked }))
                    }
                  />
                  <Switch
                    label="卡片正面显示例句"
                    description="翻卡正面同步展示英文原句辅助语境回忆"
                    checked={form.showExampleOnFront}
                    onCheckedChange={(checked) =>
                      setForm((prev) => ({ ...prev, showExampleOnFront: checked }))
                    }
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4">
                <div>
                  {isEditingCustom && selectedMethod && (
                    confirmDeleteId === selectedMethod.id ? (
                      <div className="flex items-center gap-2">
                        <Button
                          variant="danger"
                          size="sm"
                          onClick={handleConfirmDelete}
                        >
                          确认删除
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setConfirmDeleteId(null)}
                        >
                          取消
                        </Button>
                      </div>
                    ) : (
                      <Button
                        variant="ghost"
                        size="sm"
                        leftIcon={<TrashIcon size="xs" />}
                        className="text-bad hover:bg-bad-soft hover:text-bad"
                        onClick={() => setConfirmDeleteId(selectedMethod.id)}
                      >
                        删除方案
                      </Button>
                    )
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <Button variant="ghost" size="sm" onClick={onClose}>
                    取消
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    leftIcon={<CheckIcon size="xs" />}
                    onClick={handleSaveAndActivate}
                  >
                    保存并启用
                  </Button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </Dialog>
  )
}

export default StudyMethodModal
