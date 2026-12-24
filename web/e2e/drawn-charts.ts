import { expect, type Locator, type Page } from '@playwright/test'
import type { Chart } from 'chart.js'

export function drawnCharts(page: Page) {
  return page.evaluateHandle(() => {
    const seen = new Set<object>()
    const charts = new Set<Chart>()
    function visit(node: unknown): void {
      if (!node || typeof node !== 'object' || seen.has(node)) return
      seen.add(node)
      const component = Reflect.get(node, 'component')
      if (component && typeof component === 'object') {
        const exposed = Reflect.get(component, 'exposed')
        const ref = exposed && typeof exposed === 'object' ? Reflect.get(exposed, 'chart') : null
        const chart = ref && typeof ref === 'object' ? Reflect.get(ref, 'value') : null
        if (chart && typeof chart === 'object' && Reflect.get(chart, 'canvas')?.isConnected) charts.add(chart as Chart)
        visit(Reflect.get(component, 'subTree'))
      }
      const children = Reflect.get(node, 'children')
      if (Array.isArray(children)) children.forEach(visit)
    }
    const root = document.getElementById('root')
    if (root) visit(Reflect.get(root, '_vnode'))
    return [...charts]
  })
}

export function drawnLine(card: Locator) {
  return card.locator('.house-spark path[stroke]').last().evaluate((line: SVGPathElement) => {
    const length = line.getTotalLength()
    return Array.from({ length: 101 }, (_, i) => {
      const { x, y } = line.getPointAtLength(length * i / 100)
      return { x, y: Math.round(y * 10) / 10 }
    })
  })
}

async function readSeries(page: Page, label: string) {
  const charts = await drawnCharts(page)
  return charts.evaluate((charts, label) => {
    const chart = charts.find(chart => chart.canvas.getAttribute('aria-label') === label)
    if (!chart) return null
    return {
      months: (chart.data.labels ?? []).map(month => String(month).slice(0, 7)),
      series: chart.data.datasets.map(({ label, data }) => ({ label, data: [...data] })),
    }
  }, label)
}

export async function chartSeries(page: Page, label: string) {
  let chart: Awaited<ReturnType<typeof readSeries>> = null
  await expect.poll(async () => chart = await readSeries(page, label), { message: `${label} is drawn` }).not.toBeNull()
  return chart!
}

export async function chartValue(page: Page, label: string, month: string, series = 0) {
  const chart = await chartSeries(page, label)
  return chart.series[series]?.data[chart.months.indexOf(month)]
}
