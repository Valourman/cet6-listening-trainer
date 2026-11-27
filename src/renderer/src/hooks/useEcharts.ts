import { useEffect, useRef } from 'react'
import * as echarts from 'echarts'
import type { EChartsOption } from 'echarts'

/**
 * 把一个 ECharts 实例挂到返回的 ref 上。
 *
 * 生命周期：挂载时 init → setOption → ResizeObserver 跟随容器尺寸；
 * option 变化时原地 setOption（notMerge: true）而不重建实例（零闪烁）；
 * 卸载时 disconnect + dispose，释放 canvas 与事件。
 */
export function useEcharts(
  option: EChartsOption | null,
  externalRef?: React.RefObject<HTMLDivElement | null>
): React.RefObject<HTMLDivElement | null> {
  const internalRef = useRef<HTMLDivElement | null>(null)
  const containerRef = externalRef ?? internalRef
  const chartRef = useRef<ReturnType<typeof echarts.init> | null>(null)

  useEffect(() => {
    const el = containerRef.current
    if (!el) return

    const chart = echarts.init(el, undefined, { renderer: 'canvas' })
    chartRef.current = chart

    const observer = new ResizeObserver(() => chart.resize())
    observer.observe(el)

    return () => {
      observer.disconnect()
      chart.dispose()
      chartRef.current = null
    }
  }, [containerRef])

  useEffect(() => {
    if (option) {
      chartRef.current?.setOption(option, true)
    }
  }, [option])

  return containerRef
}
