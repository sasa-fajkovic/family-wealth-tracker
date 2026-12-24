import type { Chart, ChartType, Plugin, PointStyle, ScriptableContext } from 'chart.js'

export function trendStyle(values: readonly (number | null)[], color: string) {
  return {
    cubicInterpolationMode: 'monotone',
    clip: 6,
    borderCapStyle: 'round',
    borderJoinStyle: 'round',
    pointRadius: values.map((value, i) => value != null && values[i - 1] == null && values[i + 1] == null ? 6 : 0),
    pointStyle: ({ active }: ScriptableContext<'line'>): PointStyle => active ? 'circle' : 'line',
    pointBorderColor: color,
    pointBorderWidth: 3,
    pointHitRadius: 14,
    pointHoverRadius: 4,
    pointHoverBorderColor: color,
    pointHoverBackgroundColor: '#fff',
    pointHoverBorderWidth: 3,
  } as const
}

export function areaPaint(color: string, opacity: string) {
  return ({ chart }: ScriptableContext<'line'>) => {
    const bounds = chart.chartArea
    if (!bounds) return color + opacity
    const gradient = chart.ctx.createLinearGradient(0, bounds.top, 0, bounds.bottom)
    gradient.addColorStop(0, color + '42')
    gradient.addColorStop(1, color + '02')
    return gradient
  }
}

export function chartEdge(width: number) {
  return Math.min(160, Math.max(20, Math.min(44, width * .0245), (width - 1280) / 2))
}

export interface HorizonOptions {
  field?: string
  crest?: string
  today?: number
}

declare module 'chart.js' {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  interface PluginOptionsByType<TType extends ChartType> {
    horizon?: HorizonOptions
  }
}

export function landPaint({ ctx, chartArea }: Chart, { field = '', crest = '' }: HorizonOptions) {
  if (!chartArea) return field
  const land = ctx.createLinearGradient(0, chartArea.top, 0, chartArea.bottom)
  land.addColorStop(0, crest)
  land.addColorStop(1, field)
  return land
}

function shore(chart: Chart, index: number) {
  const point = chart.getDatasetMeta(0).data[index]
  return chart.data.datasets[0].data[index] == null || !point ? null : { x: point.x, y: Math.min(chart.chartArea.bottom, point.y) }
}

function level(chart: Chart, options: HorizonOptions, from: number, to: number, y: number, planned = false) {
  if (to - from < 1) return
  const { ctx, chartArea: { bottom } } = chart
  const { borderColor, borderWidth } = chart.data.datasets[0]
  ctx.save()
  ctx.fillStyle = landPaint(chart, options)
  ctx.fillRect(from, y, to - from, bottom - y)
  ctx.beginPath()
  ctx.moveTo(from, y)
  ctx.lineTo(to, y)
  ctx.strokeStyle = borderColor as string
  ctx.lineWidth = borderWidth as number
  if (planned) ctx.setLineDash([6, 4])
  ctx.stroke()
  ctx.restore()
}

export const horizonPlugin: Plugin = {
  id: 'horizon',
  beforeDraw(chart, _args, options: HorizonOptions) {
    if (!options.field || !chart.data.datasets.length) return
    const { ctx, chartArea: { bottom }, width, height, scales: { x, y } } = chart
    ctx.save()
    ctx.fillStyle = options.field
    ctx.fillRect(0, bottom - .5, width, height - bottom + .5)
    ctx.restore()
    const first = shore(chart, x.min)
    if (!first) return
    level(chart, options, 0, first.x, first.y)
    y.ticks.forEach((tick, index) => {
      if (Math.abs(y.getPixelForTick(index) - first.y) < 11) tick.label = ''
    })
  },
  beforeDatasetsDraw(chart, _args, options: HorizonOptions) {
    if (!options.field || !chart.data.datasets.length) return
    const { width, scales: { x } } = chart
    const last = shore(chart, x.max)
    if (last) level(chart, options, last.x, width, last.y, x.max > (options.today ?? x.max))
  },
}
