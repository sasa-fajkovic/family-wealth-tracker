import type { PointStyle, ScriptableContext } from 'chart.js'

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
