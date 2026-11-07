import { useEffect, useRef } from 'react'
import * as echarts from 'echarts'
import type { EChartsOption } from 'echarts'

/**
 * 把一个 ECharts 实例挂到返回的 ref 上。
 *
 * 生命周期：挂载时 init → setOption → ResizeObserver 跟随容器尺寸；
 * option 变化时再次 setOption（notMerge）而不重建实例；
 * 卸载（切 tab / 组件销毁）时 disconnect + dispose，释放 canvas 与事件。
 *
 * 用法方只在数据非空时渲染 Chart，确保 init 时容器已存在且有尺寸。
 */
export function useEcharts(option: EChartsOption): React.RefObject<HTMLDivElement | null> {
  const containerRef = useRef<HTMLDivElement | null>(null)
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
  }, [])

  useEffect(() => {
    chartRef.current?.setOption(option, true)
  }, [option])

  return containerRef
}
