import { cn } from '../../lib/cn'

/** 通用分段控件：浅凹容器 + 小按钮，选中态用 brand 语义色，不靠阴影拉层级。 */
export interface SegmentedOption<T extends string | number> {
  label: string
  value: T
}

export function Segmented<T extends string | number>({
  options,
  value,
  onChange
}: {
  options: readonly SegmentedOption<T>[]
  value: T
  onChange: (value: T) => void
}): React.JSX.Element {
  return (
    <div className="inline-flex items-center rounded-ctl bg-surface-sunken p-0.5">
      {options.map((option) => {
        const active = option.value === value
        return (
          <button
            key={option.value}
            type="button"
            onClick={() => onChange(option.value)}
            aria-pressed={active}
            className={cn(
              'select-none rounded-[7px] px-2.5 py-1 text-[12px] leading-5 transition-colors',
              active ? 'bg-brand-50 font-medium text-brand-600' : 'text-ink-3 hover:text-ink-2'
            )}
          >
            {option.label}
          </button>
        )
      })}
    </div>
  )
}
