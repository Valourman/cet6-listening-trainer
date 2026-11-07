/**
 * ECharts 在 canvas 里需要真实色值，无法消费 Tailwind 类。
 * 这里从 styles/index.css 的 @theme 设计 token 读取（这些变量已随构建产物落到 :root），
 * 保证图表配色与全站一致，且源码里不写死任何裸色值。
 */
export interface ChartPalette {
  ink2: string
  ink3: string
  line: string
  brand500: string
  brand200: string
  brand50: string
  ok: string
  bad: string
  surface: string
}

export function chartPalette(): ChartPalette {
  const style = getComputedStyle(document.documentElement)
  const read = (name: string): string => style.getPropertyValue(name).trim()
  return {
    ink2: read('--color-ink-2'),
    ink3: read('--color-ink-3'),
    line: read('--color-line'),
    brand500: read('--color-brand-500'),
    brand200: read('--color-brand-200'),
    brand50: read('--color-brand-50'),
    ok: read('--color-ok'),
    bad: read('--color-bad'),
    surface: read('--color-surface')
  }
}

/** 各图共用的坐标轴/文字基座：不用 ECharts 默认黑，全部走语义 token。 */
export function axisBase(p: ChartPalette) {
  return {
    axisLabel: { color: p.ink3, fontSize: 11 },
    axisLine: { lineStyle: { color: p.line } },
    axisTick: { show: false },
    splitLine: { lineStyle: { color: p.line } }
  }
}
