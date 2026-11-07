import { WRONGBOOK_PRESET_TAGS } from '@shared/types/domain'
import { cn } from '../../lib/cn'
import { Segmented, type SegmentedOption } from './Segmented'

const MASTERED_OPTIONS: SegmentedOption<string>[] = [
  { label: '全部', value: 'all' },
  { label: '未掌握', value: '0' },
  { label: '模糊', value: '1' },
  { label: '已掌握', value: '2' }
]

const SECTION_OPTIONS: SegmentedOption<string>[] = [
  { label: '全部', value: 'all' },
  { label: 'A', value: 'A' },
  { label: 'B', value: 'B' },
  { label: 'C', value: 'C' }
]

export function FilterBar({
  mastered,
  section,
  tag,
  count,
  refreshing,
  onMastered,
  onSection,
  onTag
}: {
  mastered: string
  section: string
  tag: string | null
  count: number
  refreshing: boolean
  onMastered: (v: string) => void
  onSection: (v: string) => void
  onTag: (v: string | null) => void
}): React.JSX.Element {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <div className="flex items-center gap-2">
        <span className="text-[11px] text-ink-3">掌握度</span>
        <Segmented options={MASTERED_OPTIONS} value={mastered} onChange={onMastered} />
      </div>

      <div className="flex items-center gap-2">
        <span className="text-[11px] text-ink-3">Section</span>
        <Segmented options={SECTION_OPTIONS} value={section} onChange={onSection} />
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {WRONGBOOK_PRESET_TAGS.map((t) => {
          const active = tag === t
          return (
            <button
              key={t}
              type="button"
              aria-pressed={active}
              onClick={() => onTag(active ? null : t)}
              className={cn(
                'rounded-full px-2 py-0.5 text-[11px] leading-5 transition-colors',
                active
                  ? 'bg-brand-50 font-medium text-brand-600'
                  : 'bg-surface-sunken text-ink-3 hover:text-ink-2'
              )}
            >
              {t}
            </button>
          )
        })}
      </div>

      <span className="tnum ml-auto text-[11px] text-ink-3">
        {refreshing ? '筛选中…' : `命中 ${count} 条`}
      </span>
    </div>
  )
}
