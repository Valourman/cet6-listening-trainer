import { useEffect, useMemo, useRef, useState } from 'react'
import type {
  CustomWordbookEntryInput,
  CustomWordbookImportCandidate,
  CustomWordbookImportParseResult,
  WordbookId,
  WordbookLevel,
  WordbookSummary
} from '@shared/types/domain'
import { call } from '../../lib/ipc'
import { cn } from '../../lib/cn'
import {
  Badge,
  BookOpenIcon,
  Button,
  Dialog,
  FileTextIcon,
  FolderOpenIcon,
  InlineAlert,
  Input,
  Segmented,
  Select,
  SparklesIcon,
  Switch,
  Textarea,
  toast,
  type SegmentedOption,
  type SelectOption
} from '../ui'

type ImportSourceTab = 'text' | 'file' | 'personal'
type PersonalFilter = 'all' | 'due' | 'learning' | 'mastered'

interface EditableCandidate extends CustomWordbookImportCandidate {
  /** 记录初始解析时是否缺释义，保证行内输入过程中输入框不会消失 */
  initiallyMissing: boolean
}

export interface CustomWordbookModalProps {
  open: boolean
  onClose: () => void
  /** 若传入则锁定为「向已有自定义词库批量导入」模式；为 null/undefined 时默认新建词库 */
  targetBook?: WordbookSummary | null
  /** 已有自定义词库列表（当从生词本触发「导入到自定义词库」时允许选择新建或追加） */
  existingCustomBooks?: WordbookSummary[]
  /** 初始选中的导入方式 */
  initialImportSource?: ImportSourceTab
  /** 创建或导入成功后的回调 */
  onSuccess: (bookId: WordbookId) => void
}

const LEVEL_OPTIONS: readonly SelectOption[] = [
  { label: '自定义词库 (CUSTOM)', value: 'CUSTOM' },
  { label: 'CET-6 扩展词库', value: 'CET6' },
  { label: 'CET-4 扩展词库', value: 'CET4' },
  { label: '四六级通用', value: 'ALL' }
]

const IMPORT_SOURCE_OPTIONS: readonly SegmentedOption<ImportSourceTab>[] = [
  { label: '粘贴文本', value: 'text' },
  { label: '选择本地文件', value: 'file' },
  { label: '从我的生词本导入', value: 'personal' }
]

const PERSONAL_FILTER_OPTIONS: readonly SelectOption[] = [
  { label: '全部生词', value: 'all' },
  { label: '今日待复习', value: 'due' },
  { label: '记忆中（未熟练）', value: 'learning' },
  { label: '已熟练掌握', value: 'mastered' }
]

const SAMPLE_IMPORT_TEXT = `ambiguous
resilient - adj. 有弹性的；能迅速恢复的
deteriorate\tv. 恶化，变坏\tThe situation began to deteriorate rapidly.\t局势开始迅速恶化。
alleviate - v. 减轻，缓和
paradigm`

const PREVIEW_LIMIT = 100

export default function CustomWordbookModal({
  open,
  onClose,
  targetBook = null,
  existingCustomBooks = [],
  initialImportSource = 'text',
  onSuccess
}: CustomWordbookModalProps): React.JSX.Element {
  const isLockedTarget = Boolean(targetBook)

  // 若未锁定 targetBook，且传入了 initialImportSource === 'personal' 且已有自定义词库，支持切换新建或导入已有
  const [destinationMode, setDestinationMode] = useState<'create' | 'existing'>('create')
  const [selectedExistingBookId, setSelectedExistingBookId] = useState<WordbookId>('')

  const [title, setTitle] = useState('')
  const [subtitle, setSubtitle] = useState('')
  const [level, setLevel] = useState<WordbookLevel>('CUSTOM')
  const [formError, setFormError] = useState<string | null>(null)

  const [importSource, setImportSource] = useState<ImportSourceTab>('text')
  const [rawText, setRawText] = useState('')
  const [pickedFileName, setPickedFileName] = useState<string | null>(null)
  const [pickedFileFormat, setPickedFileFormat] = useState<'txt' | 'csv' | 'tsv' | 'json' | null>(
    null
  )

  const [parseMeta, setParseMeta] = useState<Omit<
    CustomWordbookImportParseResult,
    'items'
  > | null>(null)
  const [previewItems, setPreviewItems] = useState<EditableCandidate[]>([])
  const [overwriteExisting, setOverwriteExisting] = useState(false)

  const [personalFilter, setPersonalFilter] = useState<PersonalFilter>('all')
  const [personalPreviewCount, setPersonalPreviewCount] = useState<number | null>(null)
  const [personalCountLoading, setPersonalCountLoading] = useState(false)

  const [parsing, setParsing] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)

  const openSeqRef = useRef(0)

  // 每次打开弹窗时重置临时状态
  useEffect(() => {
    if (!open) return
    openSeqRef.current += 1
    setDestinationMode('create')
    setSelectedExistingBookId(existingCustomBooks[0]?.id ?? '')
    setTitle('')
    setSubtitle('')
    setLevel('CUSTOM')
    setFormError(null)
    setImportSource(initialImportSource)
    setRawText('')
    setPickedFileName(null)
    setPickedFileFormat(null)
    setParseMeta(null)
    setPreviewItems([])
    setOverwriteExisting(false)
    setPersonalFilter('all')
    setPersonalPreviewCount(null)
    setParsing(false)
    setSubmitting(false)
    setSubmitError(null)
  }, [open, initialImportSource, targetBook, existingCustomBooks])

  // 当切到「从我的生词本导入」时查询匹配词数预览
  useEffect(() => {
    if (!open || importSource !== 'personal') return
    let active = true
    setPersonalCountLoading(true)
    call(() => window.api.vocab.list({ filter: personalFilter }))
      .then((list) => {
        if (active) setPersonalPreviewCount(list.length)
      })
      .catch(() => {
        if (active) setPersonalPreviewCount(null)
      })
      .finally(() => {
        if (active) setPersonalCountLoading(false)
      })
    return () => {
      active = false
    }
  }, [open, importSource, personalFilter])

  const effectiveTargetBook = useMemo(() => {
    if (targetBook) return targetBook
    if (destinationMode === 'existing') {
      return existingCustomBooks.find((b) => b.id === selectedExistingBookId) ?? null
    }
    return null
  }, [targetBook, destinationMode, existingCustomBooks, selectedExistingBookId])

  const isCreateMode = effectiveTargetBook === null

  const dynamicMissingCount = useMemo(
    () => previewItems.filter((item) => item.definition.trim().length === 0).length,
    [previewItems]
  )

  const validImportEntries = useMemo<CustomWordbookEntryInput[]>(
    () =>
      previewItems
        .filter((item) => item.definition.trim().length > 0)
        .map((item) => ({
          word: item.word,
          phonetic: item.phonetic || undefined,
          pos: item.pos || undefined,
          definition: item.definition.trim(),
          exampleEn: item.exampleEn ?? null,
          exampleZh: item.exampleZh ?? null
        })),
    [previewItems]
  )

  const applyParseResult = (result: CustomWordbookImportParseResult): void => {
    setParseMeta({
      totalLines: result.totalLines,
      dictMatchedCount: result.dictMatchedCount,
      missingDefinitionCount: result.missingDefinitionCount,
      duplicateCount: result.duplicateCount,
      skippedCount: result.skippedCount
    })
    setPreviewItems(
      result.items.map((item) => ({
        ...item,
        initiallyMissing: item.missingDefinition || item.definition.trim().length === 0
      }))
    )
  }

  const handleParseText = async (): Promise<CustomWordbookImportParseResult | null> => {
    const trimmed = rawText.trim()
    if (!trimmed) {
      setSubmitError('请先粘贴或输入要导入的词条文本')
      return null
    }
    setParsing(true)
    setSubmitError(null)
    try {
      const result = await call(() => window.api.vocab.parseImport(trimmed, 'auto'))
      applyParseResult(result)
      if (result.items.length === 0) {
        setSubmitError('未能从输入文本中识别出有效英文词条，请检查格式后重试')
      }
      return result
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      setSubmitError(`解析文本失败：${msg}`)
      return null
    } finally {
      setParsing(false)
    }
  }

  const handlePickFile = async (): Promise<void> => {
    if (parsing || submitting) return
    setSubmitError(null)
    try {
      const picked = await call(() => window.api.vocab.pickImportFile())
      if (picked.canceled || picked.rawText === undefined) return
      setPickedFileName(picked.fileName ?? '已选择文件')
      setPickedFileFormat(picked.format ?? null)
      if (!picked.rawText.trim()) {
        setParseMeta(null)
        setPreviewItems([])
        setSubmitError('所选文件内容为空')
        return
      }
      setParsing(true)
      const parsed = await call(() =>
        window.api.vocab.parseImport(picked.rawText!, picked.format ?? 'auto')
      )
      applyParseResult(parsed)
      if (parsed.items.length === 0) {
        setSubmitError('未能从所选文件中识别出有效英文词条，请检查文件内容')
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      setSubmitError(`读取或解析文件失败：${msg}`)
    } finally {
      setParsing(false)
    }
  }

  const handleInlineDefinitionChange = (index: number, nextDef: string): void => {
    setPreviewItems((prev) =>
      prev.map((item, idx) =>
        idx === index
          ? {
              ...item,
              definition: nextDef,
              missingDefinition: nextDef.trim().length === 0
            }
          : item
      )
    )
  }

  const handleSubmit = async (): Promise<void> => {
    if (submitting || parsing) return
    setFormError(null)
    setSubmitError(null)

    if (isCreateMode && !title.trim()) {
      setFormError('请输入词库名称')
      return
    }

    if (importSource === 'text' && rawText.trim() && parseMeta === null) {
      const parsed = await handleParseText()
      if (!parsed || parsed.items.length === 0) return
      // 若有缺释义词条，先停留在弹窗内提示补填；否则用户可核对后再点确认，或直接继续？
      // 这里停在预览态让用户确认统计（或补填释义）最安全清晰
      toast.info('已完成文本解析与词典补全，请确认下方预览后再次点击提交')
      return
    }

    if (!isCreateMode && importSource !== 'personal' && validImportEntries.length === 0) {
      setSubmitError(
        previewItems.length > 0
          ? '当前预览词条均缺少释义，请至少为 1 个词条补充中文释义后再导入'
          : '请先解析文本或选择本地文件生成待导入词条'
      )
      return
    }

    if (importSource === 'personal' && personalPreviewCount === 0 && !isCreateMode) {
      setSubmitError('当前筛选范围内没有可导入的生词')
      return
    }

    setSubmitting(true)
    try {
      let destBookId: WordbookId
      if (isCreateMode) {
        const created = await call(() =>
          window.api.vocab.createBook({
            title: title.trim(),
            subtitle: subtitle.trim() || undefined,
            level
          })
        )
        destBookId = created.id
      } else {
        destBookId = effectiveTargetBook.id
      }

      if (importSource === 'personal') {
        if (personalPreviewCount === 0 && isCreateMode) {
          toast.success(`已创建空词库「${title.trim()}」`)
        } else {
          const res = await call(() =>
            window.api.vocab.importFromPersonal({
              bookId: destBookId,
              filter: personalFilter
            })
          )
          toast.success(
            `${isCreateMode ? '已创建词库并导入' : '导入完成'}：新增 ${res.added} 词，更新 ${res.updated} 词${res.skipped > 0 ? `，跳过 ${res.skipped} 词` : ''}`
          )
        }
      } else if (validImportEntries.length > 0) {
        const res = await call(() =>
          window.api.vocab.importEntries(destBookId, validImportEntries, overwriteExisting)
        )
        toast.success(
          `${isCreateMode ? '已创建词库并导入' : '导入完成'}：新增 ${res.added} 词，更新 ${res.updated} 词${res.skipped > 0 ? `，跳过 ${res.skipped} 词` : ''}`
        )
      } else if (isCreateMode) {
        toast.success(`已创建空词库「${title.trim()}」`)
      }

      onSuccess(destBookId)
      onClose()
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      setSubmitError(`提交失败：${msg}`)
    } finally {
      setSubmitting(false)
    }
  }

  const primaryButtonLabel = useMemo(() => {
    if (submitting) return isCreateMode ? '正在创建并导入…' : '正在导入…'
    if (importSource === 'text' && rawText.trim() && parseMeta === null) {
      return '先解析文本预览'
    }
    if (isCreateMode) {
      if (importSource === 'personal') {
        return personalPreviewCount && personalPreviewCount > 0
          ? `创建词库并导入 (${personalPreviewCount} 词)`
          : '创建词库'
      }
      return validImportEntries.length > 0
        ? `创建词库并导入 (${validImportEntries.length} 词)`
        : '仅创建空词库'
    }
    if (importSource === 'personal') {
      return personalPreviewCount !== null
        ? `确认导入生词 (${personalPreviewCount} 词)`
        : '确认从生词本导入'
    }
    return `确认导入 (${validImportEntries.length} 词)`
  }, [
    submitting,
    isCreateMode,
    importSource,
    rawText,
    parseMeta,
    personalPreviewCount,
    validImportEntries.length
  ])

  return (
    <Dialog
      open={open}
      onClose={() => {
        if (!submitting && !parsing) onClose()
      }}
      title={targetBook ? `批量导入词条 · ${targetBook.title}` : '新建自定义词库 / 批量导入'}
      description={
        targetBook
          ? '支持粘贴纯单词列表（自动补全释义）、CSV/TSV/JSON 文件，或直接从我的生词本筛选导入。'
          : '创建专属单词本并可同步批量导入词条，接入全模式训练与 SM-2 记忆曲线调度。'
      }
      size="lg"
      bodyClassName="max-h-[74vh] py-5"
      footer={
        <>
          <Button
            variant="ghost"
            size="sm"
            disabled={submitting || parsing}
            onClick={onClose}
          >
            取消
          </Button>
          <Button
            variant="primary"
            size="sm"
            loading={submitting}
            disabled={parsing || submitting}
            onClick={() => void handleSubmit()}
          >
            {primaryButtonLabel}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        {/* 当从生词本呼出且已有自定义词库时，允许选择目标：新建词库 or 已有自定义词库 */}
        {!isLockedTarget && existingCustomBooks.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-ctl border border-line bg-surface-sunken/50 px-3.5 py-2.5">
            <span className="text-fine font-medium text-ink">导入目标</span>
            <div className="flex flex-wrap items-center gap-2">
              <Segmented
                size="sm"
                aria-label="选择新建词库或导入已有词库"
                options={[
                  { label: '新建自定义词库', value: 'create' },
                  { label: '追加到已有词库', value: 'existing' }
                ]}
                value={destinationMode}
                onChange={(val) => {
                  setDestinationMode(val)
                  setFormError(null)
                  setSubmitError(null)
                }}
              />
              {destinationMode === 'existing' && (
                <Select
                  size="sm"
                  aria-label="选择已有自定义词库"
                  value={selectedExistingBookId}
                  onChange={(e) => setSelectedExistingBookId(e.target.value)}
                  options={existingCustomBooks.map((b) => ({
                    label: `${b.title} (${b.totalWords} 词)`,
                    value: b.id
                  }))}
                  containerClassName="min-w-48"
                />
              )}
            </div>
          </div>
        )}

        {/* 新建词库元信息区 */}
        {isCreateMode && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
            <Input
              label="词库名称"
              required
              maxLength={40}
              value={title}
              onChange={(e) => {
                setTitle(e.target.value)
                if (formError) setFormError(null)
              }}
              error={formError ?? undefined}
              placeholder="例如：2025.06 真题高频生词 / 阅读同义替换"
              containerClassName="sm:col-span-7"
            />
            <Select
              label="适用级别"
              value={level}
              onChange={(e) => setLevel(e.target.value as WordbookLevel)}
              options={LEVEL_OPTIONS}
              containerClassName="sm:col-span-5"
            />
            <Input
              label="词库简介（可选）"
              maxLength={120}
              value={subtitle}
              onChange={(e) => setSubtitle(e.target.value)}
              placeholder="简述词库来源、备考阶段或整理说明"
              containerClassName="sm:col-span-12"
            />
          </div>
        )}

        {/* 导入来源切换 */}
        <div className="space-y-3 border-t border-line pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-fine font-semibold text-ink">
              {isCreateMode ? '词条来源（可选）' : '选择导入方式'}
            </span>
            <Segmented
              size="sm"
              aria-label="选择词条导入方式"
              options={IMPORT_SOURCE_OPTIONS}
              value={importSource}
              onChange={(val) => {
                setImportSource(val)
                setSubmitError(null)
              }}
            />
          </div>

          {/* 方式 1：粘贴文本 */}
          {importSource === 'text' && (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-ctl border border-line bg-surface-sunken/50 px-3 py-2 text-caption text-ink-3">
                <span>
                  支持格式：每行纯单词（自动查内置词典补全音标释义）、
                  <code className="font-mono text-ink-2">word - 释义</code>、
                  <code className="font-mono text-ink-2">word&#92;t释义&#92;t例句&#92;t翻译</code> 或 JSON。
                </span>
                <Button
                  size="xs"
                  variant="ghost"
                  leftIcon={<SparklesIcon size="xs" />}
                  onClick={() => {
                    setRawText(SAMPLE_IMPORT_TEXT)
                    setParseMeta(null)
                    setPreviewItems([])
                    setSubmitError(null)
                  }}
                >
                  填入示例
                </Button>
              </div>

              <Textarea
                rows={6}
                aria-label="粘贴要导入的词条文本"
                value={rawText}
                onChange={(e) => {
                  setRawText(e.target.value)
                  if (parseMeta !== null) {
                    setParseMeta(null)
                    setPreviewItems([])
                  }
                }}
                placeholder={`每行一个单词或释义分隔，例如：\nambiguous\nresilient - adj. 有弹性的；能迅速恢复的\ndeteriorate\tv. 恶化\tThe situation deteriorated.\t局势恶化了。`}
                className="font-mono text-fine"
              />

              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-caption text-ink-3">
                  {rawText.trim()
                    ? `已输入 ${rawText.split(/\r?\n/).filter((l) => l.trim()).length} 行非空文本`
                    : '留空则可直接创建空白词库'}
                </span>
                <div className="flex items-center gap-2">
                  {rawText && (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={parsing || submitting}
                      onClick={() => {
                        setRawText('')
                        setParseMeta(null)
                        setPreviewItems([])
                        setSubmitError(null)
                      }}
                    >
                      清空
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="outline"
                    loading={parsing}
                    disabled={!rawText.trim() || parsing || submitting}
                    leftIcon={<FileTextIcon size="xs" />}
                    onClick={() => void handleParseText()}
                  >
                    解析并补全词典释义
                  </Button>
                </div>
              </div>
            </div>
          )}

          {/* 方式 2：选择本地文件 */}
          {importSource === 'file' && (
            <div className="space-y-3 rounded-ctl border border-dashed border-line-strong bg-surface-sunken/40 p-5 text-center">
              <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-pill border border-line bg-surface text-ink-2">
                <FolderOpenIcon size="sm" />
              </div>
              <div className="space-y-1">
                <p className="text-fine font-medium text-ink">
                  {pickedFileName ? `当前文件：${pickedFileName}` : '选择本地词表文件自动解析预览'}
                </p>
                <p className="text-caption text-ink-3">
                  支持 .txt / .csv / .tsv / .json（单文件不超过 5MB），选择后将自动查词典补全音标与释义。
                </p>
              </div>
              <div className="flex items-center justify-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  loading={parsing}
                  disabled={parsing || submitting}
                  leftIcon={<FolderOpenIcon size="xs" />}
                  onClick={() => void handlePickFile()}
                >
                  {pickedFileName ? '重新选择文件' : '选择本地文件'}
                </Button>
                {pickedFileFormat && (
                  <Badge tone="brand">{pickedFileFormat.toUpperCase()}</Badge>
                )}
              </div>
            </div>
          )}

          {/* 方式 3：从我的生词本导入 */}
          {importSource === 'personal' && (
            <div className="space-y-3 rounded-ctl border border-line bg-surface-sunken/40 p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                <Select
                  label="生词本筛选范围"
                  value={personalFilter}
                  onChange={(e) => setPersonalFilter(e.target.value as PersonalFilter)}
                  options={PERSONAL_FILTER_OPTIONS}
                  containerClassName="sm:w-64"
                />
                <div className="flex items-center gap-2 text-fine text-ink-2">
                  <BookOpenIcon size="sm" className="text-accent" />
                  <span>
                    {personalCountLoading
                      ? '正在统计命中生词…'
                      : personalPreviewCount !== null
                        ? `当前筛选共命中 ${personalPreviewCount} 个生词`
                        : '将按选定范围批量导入'}
                  </span>
                </div>
              </div>
              {personalPreviewCount === 0 && !personalCountLoading && (
                <InlineAlert tone="warn">
                  该筛选条件下暂无生词。请切换筛选范围，或先在听力/阅读/查词中添加生词。
                </InlineAlert>
              )}
              <p className="text-caption text-ink-3">
                已存在于目标词库中的同名词条将自动保留原进度；导入时会同步补全缺失的音标与词性标注。
              </p>
            </div>
          )}
        </div>

        {/* 解析预览表（粘贴文本 / 本地文件共用） */}
        {importSource !== 'personal' && parseMeta !== null && previewItems.length > 0 && (
          <div className="space-y-3 border-t border-line pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge tone="brand">识别 {previewItems.length} 词</Badge>
                <Badge tone="ok">词典补全 {parseMeta.dictMatchedCount}</Badge>
                {parseMeta.duplicateCount > 0 && (
                  <Badge tone="neutral">去重 {parseMeta.duplicateCount}</Badge>
                )}
                {dynamicMissingCount > 0 && (
                  <Badge tone="warn">缺释义 {dynamicMissingCount}</Badge>
                )}
                {parseMeta.skippedCount > 0 && (
                  <Badge tone="neutral">忽略空/无效行 {parseMeta.skippedCount}</Badge>
                )}
              </div>

              <div className="flex items-center gap-2">
                <span className="text-caption text-ink-2">覆盖已存在同名词条</span>
                <Switch
                  aria-label="覆盖已存在同名词条"
                  checked={overwriteExisting}
                  onCheckedChange={setOverwriteExisting}
                />
              </div>
            </div>

            {dynamicMissingCount > 0 && (
              <InlineAlert tone="warn">
                有 {dynamicMissingCount} 个词条未命中本地词典且未提供释义，请在下方列表中直接补填释义（仍留空的条目将在导入时跳过）。
              </InlineAlert>
            )}

            <div className="max-h-64 overflow-y-auto rounded-ctl border border-line bg-surface">
              <table className="w-full border-collapse text-left text-caption">
                <thead className="sticky top-0 z-10 border-b border-line bg-surface-sunken text-ink-3">
                  <tr>
                    <th className="w-10 px-2.5 py-2 font-medium">#</th>
                    <th className="w-36 px-2.5 py-2 font-medium">单词</th>
                    <th className="w-28 px-2.5 py-2 font-medium">音标 / 词性</th>
                    <th className="px-2.5 py-2 font-medium">释义（缺项可补填）</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {previewItems.slice(0, PREVIEW_LIMIT).map((item, idx) => {
                    const isEmptyDef = item.definition.trim().length === 0
                    return (
                      <tr
                        key={`${item.word}-${idx}`}
                        className={cn(isEmptyDef && 'bg-warn-soft/30')}
                      >
                        <td className="tnum px-2.5 py-2 font-mono text-ink-3">{idx + 1}</td>
                        <td className="px-2.5 py-2 align-top">
                          <div className="flex flex-col gap-0.5">
                            <span lang="en" className="font-serif text-fine font-semibold text-ink">
                              {item.word}
                            </span>
                            {item.dictMatched && (
                              <span className="text-micro text-ok">词典补全</span>
                            )}
                          </div>
                        </td>
                        <td className="px-2.5 py-2 align-top text-ink-3">
                          <div className="space-y-0.5">
                            {item.phonetic && (
                              <div className="font-mono text-micro">{item.phonetic}</div>
                            )}
                            {item.pos && (
                              <Badge tone="neutral" className="px-1.5 py-0 text-micro">
                                {item.pos}
                              </Badge>
                            )}
                          </div>
                        </td>
                        <td className="px-2.5 py-2 align-top">
                          {item.initiallyMissing ? (
                            <Input
                              size="sm"
                              aria-label={`为 ${item.word} 补填释义`}
                              value={item.definition}
                              onChange={(e) => handleInlineDefinitionChange(idx, e.target.value)}
                              placeholder="请输入中文释义（留空将跳过）"
                              error={isEmptyDef ? undefined : undefined}
                            />
                          ) : (
                            <div className="space-y-0.5">
                              <p className="text-fine text-ink-2">{item.definition}</p>
                              {item.exampleEn && (
                                <p lang="en" className="line-clamp-1 text-micro text-ink-3">
                                  例：{item.exampleEn}
                                </p>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            {previewItems.length > PREVIEW_LIMIT && (
              <p className="text-right text-caption text-ink-3">
                仅预览前 {PREVIEW_LIMIT} 条，确认后将全部导入（共 {validImportEntries.length} 条有效词条）。
              </p>
            )}
          </div>
        )}

        {submitError && <InlineAlert tone="bad">{submitError}</InlineAlert>}
      </div>
    </Dialog>
  )
}
