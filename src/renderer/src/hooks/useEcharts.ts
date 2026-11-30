import { useEffect, useRef } from 'react'
import { echarts, type EChartsOption } from '../lib/echarts-setup'

/**
 * 把一个 ECharts 实例挂到返回的 ref 上。
 *
 * 生命周期：挂载或条件容器就绪时 init → setOption → ResizeObserver 跟随容器尺寸；
 * option 变化时原地 setOption（notMerge: true）而不重建实例（零闪烁）；
 * 卸载或容器替换时 disconnect + dispose，释放 canvas 与事件。
 */
export function useEcharts(
  option: EChartsOption | null,
  externalRef?: React.RefObject<HTMLDivElement | null>
): React.RefObject<HTMLDivElement | null> {
  const internalRef = useRef<HTMLDivElement | null>(null)
  const containerRef = externalRef ?? internalRef
  const chartRef = useRef<ReturnType<typeof echarts.init> | null>(null)
  const mountedElRef = useRef<HTMLDivElement | null>(null)
  const observerRef = useRef<ResizeObserver | null>(null)
  const optionRef = useRef<EChartsOption | null>(option)
  optionRef.current = option

  const disposeChart = (): void => {
    observerRef.current?.disconnect()
    observerRef.current = null
    chartRef.current?.dispose()
    chartRef.current = null
    mountedElRef.current = null
  }

  // 支持条件渲染（首渲染 el 为 null，数据就绪后 el 挂载）与外部 ref 元素替换
  useEffect(() => {
    const el = containerRef.current
    if (!el) {
      if (mountedElRef.current) disposeChart()
      return
    }
    if (mountedElRef.current !== el) {
      disposeChart()
      const chart = echarts.init(el, undefined, { renderer: 'canvas' })
      const observer = new ResizeObserver(() => chart.resize())
      observer.observe(el)
      chartRef.current = chart
      observerRef.current = observer
      mountedElRef.current = el
      if (optionRef.current) {
        chart.setOption(optionRef.current, true)
      }
      return
    }
    if (option) {
      chartRef.current?.setOption(option, true)
    }
  }, [containerRef, option])

  useEffect(() => () => disposeChart(), [])

  return containerRef
}
