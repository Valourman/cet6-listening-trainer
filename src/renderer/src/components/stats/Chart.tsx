import { useEffect, useMemo, useRef, useState } from 'react'
import type { EChartsOption } from '../../lib/echarts-setup'
import { useEcharts } from '../../hooks/useEcharts'
import { useThemeScopeVersion } from '../../lib/css-color'
import { cn } from '../../lib/cn'
import { chartPalette, type ChartPalette } from './chart-theme'

export interface ChartProps {
  option?: EChartsOption
  /** 按所属 DOM 作用域（Light / Dark / Studio）动态计算 option，支持局部作用域并排展示 */
  getOption?: (palette: ChartPalette) => EChartsOption
  className?: string
}

/** ECharts 容器：只在数据非空时由父级渲染，保证 init 时容器有尺寸。 */
export default function Chart({ option, getOption, className }: ChartProps): React.JSX.Element {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const [mounted, setMounted] = useState(false)
  const themeVersion = useThemeScopeVersion(containerRef)

  useEffect(() => {
    setMounted(true)
  }, [])

  const resolvedOption = useMemo(() => {
    void themeVersion
    if (getOption) {
      if (!mounted) return null
      const palette = chartPalette(containerRef.current)
      return getOption(palette)
    }
    return option ?? null
  }, [getOption, option, mounted, themeVersion])

  useEcharts(resolvedOption, containerRef)

  return <div ref={containerRef} className={cn('w-full', className)} />
}
