import { tr } from '../../i18n'
import type { Category, ProjectionScenario, ProjectionsResponse } from '../../types'
import { visibleProjectionSeries } from '../../utils/projectionSeries'
import { formatEur as amount } from '../../utils/format'

export const scenarios = [
  { id: 'conservative', name: tr('halfRates'), multiplier: 0.5, color: 'var(--chart-gold)' },
  { id: 'base', name: tr('usualRates'), multiplier: 1, color: 'var(--chart-main)' },
  { id: 'aggressive', name: tr('higherRates'), multiplier: 1.5, color: 'var(--chart-in)' },
] as const
export type Forecasts = Pick<Record<ProjectionScenario, ProjectionsResponse>, 'base'> & Partial<Record<ProjectionScenario, ProjectionsResponse>>
export type Amount = number | null
export type ChartStyle = 'area' | 'line' | 'bar'
export interface Line {
  name: string
  color: string
  values: Amount[]
  bridge?: boolean
}

export function total(values: Amount[]): Amount {
  return values.reduce<Amount>((sum, value) => value === null ? sum : (sum ?? 0) + value, null)
}

export function difference(end: Amount, start: Amount): Amount {
  return end === null || start === null ? null : end - start
}

export { amount }

export function signed(value: Amount) {
  return (value !== null && value >= 0.005 ? '+' : '') + amount(value)
}

export { formatCompactEur as compact } from '../../utils/formatters'

export function snapshot(data: ProjectionsResponse, categories: Category[], hidden: Set<string>) {
  const { historical, projection } = data
  const types = new Map(categories.map(c => [c.id, c.type]))
  const series = visibleProjectionSeries(data, hidden)
    .filter(s => [...s.historical, ...s.projected].some(v => v !== null))
    .map(s => ({
      ...s,
      debt: types.get(s.id) === 'liability',
      current: s.historical[s.historical.length - 1] ?? null,
      end: s.projected[s.projected.length - 1] ?? null,
    }))
  const history = historical.months.map((_, i) => total(series.map(s => s.historical[i])))
  const values = projection.months.map((_, i) => total(series.map(s => s.projected[i])))
  const current = history[history.length - 1] ?? null
  const end = values[values.length - 1] ?? null
  const bridge = series.every(s => s.canBridge)
  return {
    series, history, values, current, end, change: bridge ? difference(end, current) : null,
    months: projection.months, past: historical.months, asOf: projection.asOf,
    bridge,
  }
}

export type Snapshot = ReturnType<typeof snapshot>

export function milestones(plan: Snapshot) {
  return plan.months.flatMap((month, i) => {
    if ((i + 1) % 12) return []
    const value = plan.values[i]
    const before = i < 12 ? plan.bridge ? plan.current : null : plan.values[i - 12]
    return [{ month, i, value, change: difference(value, before), sinceStart: plan.bridge ? difference(value, plan.current) : null }]
  })
}

export function paths(forecasts: Forecasts, categories: Category[], hidden: Set<string>) {
  return scenarios.flatMap(s => {
    const data = forecasts[s.id]
    return data ? [{ ...s, plan: snapshot(data, categories, hidden) }] : []
  })
}

export type ForecastPath = ReturnType<typeof paths>[number]

export function firstMonthAt(plan: Snapshot, goal: number) {
  if (plan.bridge && plan.current !== null && plan.current >= goal) return plan.asOf
  return plan.months.find((_, i) => {
    const value = plan.values[i]
    return value !== null && value >= goal
  })
}
