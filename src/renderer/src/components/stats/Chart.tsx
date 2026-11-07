import type { EChartsOption } from 'echarts'
import { useEcharts } from '../../hooks/useEcharts'
import { cn } from '../../lib/cn'

/** ECharts 容器：只在数据非空时由父级渲染，保证 init 时容器有尺寸。 */
export default function Chart({
  option,
  className
}: {
  option: EChartsOption
  className?: string
}): React.JSX.Element {
  const ref = useEcharts(option)
  return <div ref={ref} className={cn('w-full', className)} />
}
