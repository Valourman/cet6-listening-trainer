import { useCallback, useEffect, useRef, useState } from 'react'
import type {
  CustomWordbookEntryItem,
  WordbookId,
  WordbookLevel,
  WordbookStatus,
  WordbookSummary
} from '@shared/types/domain'
import { call } from '../../lib/ipc'
import { cn } from '../../lib/cn'
import { isImeComposing } from '../../lib/shortcuts'
import {
  Badge,
  Button,
  Dialog,
  EditIcon,
  EmptyState,
  InlineAlert,
  Input,
  PlusIcon,
  RefreshIcon,
  SearchIcon,
  Select,
  SparklesIcon,
  Spinner,
  TrashIcon,
  toast,
  type BadgeTone,
  type SelectOption
} from '../ui'
import { USPronounceButton } from './PronounceControls'

export interface CustomWordbookManageModalProps {
  open: boolean
  book: WordbookSummary | null
  onClose: () => void
  onOpenBatchImport: (book: WordbookSummary) => void
  onBookUpdated: () => void
  onBookDeleted: (bookId: WordbookId) => void
}

const LEVEL_OPTIONS: readonly SelectOption[] = [
  { label: '自定义词库 (CUSTOM)', value: 'CUSTOM' },
  { label: 'CET-6 扩展词库', value: 'CET6' },
  { label: 'CET-4 扩展词库', value: 'CET4' },
  { label: '四六级通用', value: 'ALL' }
]

const STATUS_BADGE: Record<WordbookStatus | 'new', { label: string; tone: BadgeTone }> = {
  new: { label: '未学', tone: 'neutral' },
  learning: { label: '记忆中', tone: 'warn' },
  familiar: { label: '已标熟', tone: 'brand' },
  mastered: { label: '已掌握', tone: 'ok' }
}

const PAGE_LIMIT = 80

function extractPosFromDefinition(definition: string): string {
  const m = definition
    .trim()
    .match(/^((?:n|v|vt|vi|adj|adv|prep|conj|pron|num|art|int|phr)\.)\s+/i)
  return m ? m[1]!.toLowerCase() : ''
}

export default function CustomWordbookManageModal({
  open,
  book,
  onClose,
  onOpenBatchImport,
  onBookUpdated,
  onBookDeleted
}: CustomWordbookManageModalProps): React.JSX.Element {
  // 词库元信息表单
  const [title, setTitle] = useState('')
  const [subtitle, setSubtitle] = useState('')
  const [level, setLevel] = useState<WordbookLevel>('CUSTOM')
  const [savingMeta, setSavingMeta] = useState(false)

  // 确认状态（重置进度 / 删除词库 / 删除单条词条）
  const [confirmAction, setConfirmAction] = useState<'reset' | 'delete-book' | null>(null)
  const [actionLoading, setActionLoading] = useState(false)
  const [exportingFormat, setExportingFormat] = useState<'json' | 'csv' | null>(null)
  const [confirmDeleteWord, setConfirmDeleteWord] = useState<string | null>(null)
  const [deletingWord, setDeletingWord] = useState(false)

  // 添加/编辑单条词条表单
  const [editingWord, setEditingWord] = useState<string | null>(null)
  const [entryWord, setEntryWord] = useState('')
  const [entryPhonetic, setEntryPhonetic] = useState('')
  const [entryPos, setEntryPos] = useState('')
  const [entryDefinition, setEntryDefinition] = useState('')
  const [entryExampleEn, setEntryExampleEn] = useState('')
  const [entryExampleZh, setEntryExampleZh] = useState('')
  const [lookingUpWord, setLookingUpWord] = useState(false)
  const [savingEntry, setSavingEntry] = useState(false)

  // 搜索与列表分页
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [offset, setOffset] = useState(0)
  const [entries, setEntries] = useState<CustomWordbookEntryItem[]>([])
  const [totalEntries, setTotalEntries] = useState(0)
  const [entriesLoading, setEntriesLoading] = useState(false)

  const listSeqRef = useRef(0)
  const formTopRef = useRef<HTMLDivElement | null>(null)

  const bookId = book?.id ?? null

  const resetEntryForm = useCallback(() => {
    setEditingWord(null)
    setEntryWord('')
    setEntryPhonetic('')
    setEntryPos('')
    setEntryDefinition('')
    setEntryExampleEn('')
    setEntryExampleZh('')
  }, [])

  // 打开或切换目标词库时同步元信息与重置交互态
  useEffect(() => {
    if (!open || !book) return
    setTitle(book.title)
    setSubtitle(book.subtitle)
    setLevel(book.level)
    setConfirmAction(null)
    setConfirmDeleteWord(null)
    setSearch('')
    setDebouncedSearch('')
    setOffset(0)
    resetEntryForm()
  }, [open, book, resetEntryForm])

  // 搜索防抖 200ms
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search)
      setOffset(0)
    }, 200)
    return () => window.clearTimeout(timer)
  }, [search])

  const loadEntries = useCallback(async () => {
    if (!open || !bookId) return
    const seq = ++listSeqRef.current
    setEntriesLoading(true)
    try {
      const res = await call(() =>
        window.api.vocab.listBookEntries({
          bookId,
          search: debouncedSearch.trim() || undefined,
          limit: PAGE_LIMIT,
          offset
        })
      )
      if (seq !== listSeqRef.current) return
      setEntries(res.entries)
      setTotalEntries(res.total)
    } catch (e) {
      if (seq === listSeqRef.current) {
        toast.error(`读取词条列表失败：${e instanceof Error ? e.message : String(e)}`)
      }
    } finally {
      if (seq === listSeqRef.current) {
        setEntriesLoading(false)
      }
    }
  }, [open, bookId, debouncedSearch, offset])

  useEffect(() => {
    void loadEntries()
  }, [loadEntries])

  const handleSaveMeta = async (): Promise<void> => {
    if (!book || savingMeta) return
    const cleanTitle = title.trim()
    if (!cleanTitle) {
      toast.error('词库名称不能为空')
      return
    }
    setSavingMeta(true)
    try {
      await call(() =>
        window.api.vocab.updateBook({
          bookId: book.id,
          title: cleanTitle,
          subtitle: subtitle.trim(),
          level
        })
      )
      toast.success('词库信息已更新')
      onBookUpdated()
    } catch (e) {
      toast.error(`保存词库信息失败：${e instanceof Error ? e.message : String(e)}`)
    } finally {
      setSavingMeta(false)
    }
  }

  const handleExport = async (format: 'json' | 'csv'): Promise<void> => {
    if (!book || exportingFormat !== null) return
    setExportingFormat(format)
    try {
      const res = await call(() => window.api.vocab.exportBook(book.id, format))
      if (!res.canceled) {
        toast.success(`已导出 ${res.count ?? totalEntries} 个词条（${format.toUpperCase()}）`)
      }
    } catch (e) {
      toast.error(`导出失败：${e instanceof Error ? e.message : String(e)}`)
    } finally {
      setExportingFormat(null)
    }
  }

  const handleConfirmResetProgress = async (): Promise<void> => {
    if (!book || actionLoading) return
    setActionLoading(true)
    try {
      const res = await call(() => window.api.vocab.resetBookProgress(book.id))
      toast.success(`已重置词库学习进度（清理 ${res.cleared} 条记忆记录）`)
      setConfirmAction(null)
      onBookUpdated()
      void loadEntries()
    } catch (e) {
      toast.error(`重置进度失败：${e instanceof Error ? e.message : String(e)}`)
    } finally {
      setActionLoading(false)
    }
  }

  const handleConfirmDeleteBook = async (): Promise<void> => {
    if (!book || actionLoading) return
    setActionLoading(true)
    try {
      await call(() => window.api.vocab.deleteBook(book.id))
      toast.success(`已删除词库「${book.title}」`)
      setConfirmAction(null)
      onBookDeleted(book.id)
      onClose()
    } catch (e) {
      toast.error(`删除词库失败：${e instanceof Error ? e.message : String(e)}`)
    } finally {
      setActionLoading(false)
    }
  }

  const handleLookupFill = async (): Promise<void> => {
    const q = entryWord.trim()
    if (!q || lookingUpWord) return
    setLookingUpWord(true)
    try {
      const res = await call(() => window.api.vocab.lookup(q))
      if (res.found) {
        if (!editingWord && res.word) {
          setEntryWord(res.word)
        }
        if (res.phonetic) setEntryPhonetic(res.phonetic)
        if (res.definition) {
          setEntryDefinition(res.definition)
          const detectedPos = extractPosFromDefinition(res.definition)
          if (detectedPos && !entryPos.trim()) {
            setEntryPos(detectedPos)
          }
        }
        if (res.exampleEn) setEntryExampleEn(res.exampleEn)
        if (res.exampleZh) setEntryExampleZh(res.exampleZh)
        toast.success(`已自动填充「${res.word}」词典释义`)
      } else {
        toast.info('本地词典未收录该词，请手动填写中文释义')
      }
    } catch (e) {
      toast.error(`查词填充失败：${e instanceof Error ? e.message : String(e)}`)
    } finally {
      setLookingUpWord(false)
    }
  }

  const handleSaveEntry = async (): Promise<void> => {
    if (!book || savingEntry) return
    const word = entryWord.trim()
    const definition = entryDefinition.trim()
    if (!word) {
      toast.error('请输入英文单词或短语')
      return
    }
    if (!definition) {
      toast.error('请填写中文释义')
      return
    }
    setSavingEntry(true)
    try {
      await call(() =>
        window.api.vocab.upsertBookEntry(book.id, {
          word,
          phonetic: entryPhonetic.trim() || undefined,
          pos: entryPos.trim() || undefined,
          definition,
          exampleEn: entryExampleEn.trim() || null,
          exampleZh: entryExampleZh.trim() || null
        })
      )
      toast.success(editingWord ? `已更新词条「${word}」` : `已添加词条「${word}」`)
      resetEntryForm()
      onBookUpdated()
      void loadEntries()
    } catch (e) {
      toast.error(`保存词条失败：${e instanceof Error ? e.message : String(e)}`)
    } finally {
      setSavingEntry(false)
    }
  }

  const handleStartEditEntry = (item: CustomWordbookEntryItem): void => {
    setEditingWord(item.word)
    setEntryWord(item.word)
    setEntryPhonetic(item.phonetic)
    setEntryPos(item.pos)
    setEntryDefinition(item.definition)
    setEntryExampleEn(item.exampleEn ?? '')
    setEntryExampleZh(item.exampleZh ?? '')
    setConfirmDeleteWord(null)
    formTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }

  const handleDeleteEntry = async (word: string): Promise<void> => {
    if (!book || deletingWord) return
    setDeletingWord(true)
    try {
      await call(() => window.api.vocab.deleteBookEntry(book.id, word))
      toast.success(`已删除词条「${word}」`)
      setConfirmDeleteWord(null)
      if (editingWord === word) resetEntryForm()
      onBookUpdated()
      void loadEntries()
    } catch (e) {
      toast.error(`删除词条失败：${e instanceof Error ? e.message : String(e)}`)
    } finally {
      setDeletingWord(false)
    }
  }

  const metaDirty = Boolean(
    book &&
      (title.trim() !== book.title ||
        subtitle.trim() !== book.subtitle ||
        level !== book.level)
  )

  const currentPage = Math.floor(offset / PAGE_LIMIT) + 1
  const totalPages = Math.max(1, Math.ceil(totalEntries / PAGE_LIMIT))

  return (
    <Dialog
      open={open && book !== null}
      onClose={() => {
        if (!actionLoading && !savingMeta) onClose()
      }}
      title={book ? `管理自定义词库 · ${book.title}` : '管理自定义词库'}
      description={
        book
          ? `共 ${book.totalWords} 个词条 · 已熟 ${book.masteredCount + book.familiarCount} · 今日待复习 ${book.dueTodayCount}`
          : undefined
      }
      size="xl"
      bodyClassName="max-h-[78vh] py-5"
      footer={
        <Button variant="subtle" size="sm" onClick={onClose}>
          关闭
        </Button>
      }
    >
      {book && (
        <div className="space-y-5">
          {/* 1. 顶部词库元信息编辑 & 快捷管理操作 */}
          <div className="space-y-3 rounded-ctl border border-line bg-surface-sunken/40 p-4">
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
              <Input
                label="词库名称"
                size="sm"
                maxLength={40}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                containerClassName="lg:col-span-4"
              />
              <Input
                label="词库简介"
                size="sm"
                maxLength={120}
                value={subtitle}
                onChange={(e) => setSubtitle(e.target.value)}
                placeholder="可选：说明词库用途或来源"
                containerClassName="lg:col-span-5"
              />
              <Select
                label="级别标签"
                size="sm"
                value={level}
                onChange={(e) => setLevel(e.target.value as WordbookLevel)}
                options={LEVEL_OPTIONS}
                containerClassName="lg:col-span-3"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  variant="primary"
                  loading={savingMeta}
                  disabled={!metaDirty || !title.trim() || savingMeta}
                  onClick={() => void handleSaveMeta()}
                >
                  保存词库信息
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  leftIcon={<PlusIcon size="xs" />}
                  onClick={() => onOpenBatchImport(book)}
                >
                  批量导入
                </Button>
                <Button
                  size="sm"
                  variant="subtle"
                  loading={exportingFormat === 'json'}
                  disabled={exportingFormat !== null || book.totalWords === 0}
                  onClick={() => void handleExport('json')}
                >
                  导出 JSON
                </Button>
                <Button
                  size="sm"
                  variant="subtle"
                  loading={exportingFormat === 'csv'}
                  disabled={exportingFormat !== null || book.totalWords === 0}
                  onClick={() => void handleExport('csv')}
                >
                  导出 CSV
                </Button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  variant="ghost"
                  leftIcon={<RefreshIcon size="xs" />}
                  disabled={actionLoading}
                  onClick={() =>
                    setConfirmAction((prev) => (prev === 'reset' ? null : 'reset'))
                  }
                >
                  重置进度
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  leftIcon={<TrashIcon size="xs" />}
                  disabled={actionLoading}
                  onClick={() =>
                    setConfirmAction((prev) =>
                      prev === 'delete-book' ? null : 'delete-book'
                    )
                  }
                >
                  删除词库
                </Button>
              </div>
            </div>

            {confirmAction === 'reset' && (
              <InlineAlert
                tone="warn"
                action={
                  <div className="flex items-center gap-1.5">
                    <Button
                      size="xs"
                      variant="ghost"
                      disabled={actionLoading}
                      onClick={() => setConfirmAction(null)}
                    >
                      取消
                    </Button>
                    <Button
                      size="xs"
                      variant="primary"
                      loading={actionLoading}
                      onClick={() => void handleConfirmResetProgress()}
                    >
                      确认重置
                    </Button>
                  </div>
                }
              >
                确认清空「{book.title}」的全部 SM-2 记忆记录与已熟状态？词条本身将保留。
              </InlineAlert>
            )}

            {confirmAction === 'delete-book' && (
              <InlineAlert
                tone="bad"
                action={
                  <div className="flex items-center gap-1.5">
                    <Button
                      size="xs"
                      variant="ghost"
                      disabled={actionLoading}
                      onClick={() => setConfirmAction(null)}
                    >
                      取消
                    </Button>
                    <Button
                      size="xs"
                      variant="danger"
                      loading={actionLoading}
                      onClick={() => void handleConfirmDeleteBook()}
                    >
                      确认永久删除
                    </Button>
                  </div>
                }
              >
                危险操作：将永久删除自定义词库「{book.title}」及其全部词条与记忆进度，不可恢复。
              </InlineAlert>
            )}
          </div>

          {/* 2. 添加 / 编辑单条词条区 */}
          <div
            ref={formTopRef}
            className="space-y-3 rounded-ctl border border-line bg-surface p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h3 className="text-fine font-semibold text-ink">
                  {editingWord ? `编辑词条：${editingWord}` : '添加单条词条'}
                </h3>
                {editingWord && <Badge tone="brand">编辑模式</Badge>}
              </div>
              {editingWord && (
                <Button size="xs" variant="ghost" onClick={resetEntryForm}>
                  取消编辑
                </Button>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
              <div className="flex items-end gap-2 md:col-span-5">
                <Input
                  label="英文单词 / 短语"
                  size="sm"
                  required
                  disabled={Boolean(editingWord)}
                  value={entryWord}
                  onChange={(e) => setEntryWord(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !isImeComposing(e.nativeEvent) && !editingWord) {
                      e.preventDefault()
                      void handleLookupFill()
                    }
                  }}
                  placeholder="例如：resilient"
                  containerClassName="min-w-0 flex-1"
                />
                <Button
                  size="sm"
                  variant="outline"
                  loading={lookingUpWord}
                  disabled={!entryWord.trim() || lookingUpWord}
                  leftIcon={<SparklesIcon size="xs" />}
                  onClick={() => void handleLookupFill()}
                  className="shrink-0 whitespace-nowrap"
                >
                  查词典自动填充
                </Button>
              </div>

              <Input
                label="音标"
                size="sm"
                value={entryPhonetic}
                onChange={(e) => setEntryPhonetic(e.target.value)}
                placeholder="/rɪˈzɪliənt/"
                containerClassName="md:col-span-3"
              />
              <Input
                label="词性"
                size="sm"
                value={entryPos}
                onChange={(e) => setEntryPos(e.target.value)}
                placeholder="adj. / n. / v."
                containerClassName="md:col-span-2"
              />
              <div className="flex items-end md:col-span-2">
                <Button
                  size="sm"
                  variant="primary"
                  loading={savingEntry}
                  disabled={!entryWord.trim() || !entryDefinition.trim() || savingEntry}
                  onClick={() => void handleSaveEntry()}
                  className="w-full whitespace-nowrap"
                >
                  {editingWord ? '保存修改' : '添加词条'}
                </Button>
              </div>

              <Input
                label="中文释义"
                size="sm"
                required
                value={entryDefinition}
                onChange={(e) => setEntryDefinition(e.target.value)}
                placeholder="例如：adj. 有弹性的；能迅速恢复的"
                containerClassName="md:col-span-12"
              />

              <Input
                label="英文例句（可选，用于语境填空与复习展示）"
                size="sm"
                value={entryExampleEn}
                onChange={(e) => setEntryExampleEn(e.target.value)}
                placeholder="例：Small businesses proved remarkably resilient."
                containerClassName="md:col-span-6"
              />
              <Input
                label="例句中文翻译（可选）"
                size="sm"
                value={entryExampleZh}
                onChange={(e) => setEntryExampleZh(e.target.value)}
                placeholder="例：小型企业展现出了惊人的韧性。"
                containerClassName="md:col-span-6"
              />
            </div>
          </div>

          {/* 3. 搜索与词条列表 */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h3 className="text-fine font-semibold text-ink">词条列表</h3>
                <Badge tone="neutral" className="tnum">
                  {debouncedSearch.trim() ? `命中 ${totalEntries} 词` : `共 ${totalEntries} 词`}
                </Badge>
              </div>

              <Input
                type="search"
                size="sm"
                aria-label="搜索词库内的单词或释义"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="搜索单词、释义或例句…"
                leftIcon={<SearchIcon size="sm" />}
                containerClassName="w-64"
              />
            </div>

            {entriesLoading ? (
              <div className="flex items-center justify-center gap-2 rounded-ctl border border-line py-10 text-fine text-ink-3">
                <Spinner size="sm" />
                <span>正在加载词条…</span>
              </div>
            ) : entries.length === 0 ? (
              <EmptyState
                compact
                title={debouncedSearch.trim() ? '没有找到匹配的词条' : '词库里还没有词条'}
                hint={
                  debouncedSearch.trim()
                    ? '尝试换个关键词或清空搜索条件。'
                    : '使用上方表单添加单个词条，或点击「批量导入」一键导入整份词表。'
                }
                action={
                  !debouncedSearch.trim() ? (
                    <Button
                      size="sm"
                      variant="primary"
                      leftIcon={<PlusIcon size="xs" />}
                      onClick={() => onOpenBatchImport(book)}
                    >
                      批量导入词条
                    </Button>
                  ) : (
                    <Button size="sm" variant="subtle" onClick={() => setSearch('')}>
                      清空搜索
                    </Button>
                  )
                }
              />
            ) : (
              <div className="divide-y divide-line rounded-ctl border border-line bg-surface">
                {entries.map((entry) => {
                  const st = STATUS_BADGE[entry.status] ?? STATUS_BADGE.new
                  const isDeletingThis = confirmDeleteWord === entry.word
                  const isEditingThis = editingWord === entry.word

                  return (
                    <div
                      key={entry.id}
                      className={cn(
                        'flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-start sm:justify-between',
                        isEditingThis && 'bg-accent-soft/30'
                      )}
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            lang="en"
                            className="selectable font-serif text-body font-semibold text-ink"
                          >
                            {entry.word}
                          </span>
                          {entry.phonetic && (
                            <span className="selectable font-mono text-caption text-ink-3">
                              {entry.phonetic}
                            </span>
                          )}
                          <USPronounceButton word={entry.word} compact />
                          {entry.pos && (
                            <Badge tone="neutral" className="px-1.5 py-0 text-micro">
                              {entry.pos}
                            </Badge>
                          )}
                          <Badge tone={st.tone} className="px-1.5 py-0 text-micro">
                            {st.label}
                          </Badge>
                          {entry.srsReps > 0 && (
                            <span className="tnum font-mono text-micro text-ink-3">
                              {entry.srsReps} 轮 · {entry.srsIntervalDays} 天
                            </span>
                          )}
                        </div>

                        <p className="selectable text-fine text-ink-2">{entry.definition}</p>

                        {entry.exampleEn && (
                          <p className="selectable line-clamp-1 text-caption text-ink-3">
                            <span lang="en" className="font-serif text-ink-2">
                              {entry.exampleEn}
                            </span>
                            {entry.exampleZh ? ` · ${entry.exampleZh}` : ''}
                          </p>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5 self-end sm:self-center">
                        {isDeletingThis ? (
                          <>
                            <Button
                              size="xs"
                              variant="ghost"
                              disabled={deletingWord}
                              onClick={() => setConfirmDeleteWord(null)}
                            >
                              取消
                            </Button>
                            <Button
                              size="xs"
                              variant="danger"
                              loading={deletingWord}
                              onClick={() => void handleDeleteEntry(entry.word)}
                            >
                              确认删除
                            </Button>
                          </>
                        ) : (
                          <>
                            <Button
                              size="xs"
                              variant="ghost"
                              leftIcon={<EditIcon size="xs" />}
                              onClick={() => handleStartEditEntry(entry)}
                            >
                              编辑
                            </Button>
                            <Button
                              size="xs"
                              variant="ghost"
                              leftIcon={<TrashIcon size="xs" />}
                              onClick={() => setConfirmDeleteWord(entry.word)}
                              className="text-ink-3 hover:bg-bad-soft hover:text-bad"
                            >
                              删除
                            </Button>
                          </>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}

            {totalEntries > PAGE_LIMIT && (
              <div className="flex items-center justify-between pt-1 text-caption text-ink-3">
                <span className="tnum">
                  第 {currentPage} / {totalPages} 页（共 {totalEntries} 条）
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    size="xs"
                    variant="subtle"
                    disabled={offset === 0 || entriesLoading}
                    onClick={() => setOffset((o) => Math.max(0, o - PAGE_LIMIT))}
                  >
                    上一页
                  </Button>
                  <Button
                    size="xs"
                    variant="subtle"
                    disabled={offset + PAGE_LIMIT >= totalEntries || entriesLoading}
                    onClick={() => setOffset((o) => o + PAGE_LIMIT)}
                  >
                    下一页
                  </Button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </Dialog>
  )
}
