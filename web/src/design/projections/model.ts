import { locale, tr } from '../../i18n.ts'
import type { Category, ProjectionComparison, ProjectionScenario, ProjectionsResponse } from '../../types'
import { visibleProjectionSeries } from '../../utils/projectionSeries.ts'
import { formatEur as amount, formatMonth } from '../../utils/format.ts'
import { rateFmt } from '../../utils/formatters.ts'

const factor = new Intl.NumberFormat(locale)
export const scenarios = ([
  { id: 'conservative', multiplier: 0.5, color: 'var(--chart-gold)' },
  { id: 'base', multiplier: 1, color: 'var(--chart-main)' },
  { id: 'aggressive', multiplier: 1.5, color: 'var(--chart-in)' },
] as const).map(scenario => ({ ...scenario, name: tr('timesRates', { factor: factor.format(scenario.multiplier) }) }))
export type Forecasts = Pick<Record<ProjectionScenario, ProjectionsResponse>, 'base'> & Partial<Record<ProjectionScenario, ProjectionsResponse>>
export type Household = Pick<ProjectionComparison, 'assets' | 'categories'>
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
  return end === null || start === null ? null : Math.round((end - start) * 100) / 100 || 0
}

export { amount }

export function signed(value: Amount) {
  return (value !== null && value >= 0.005 ? '+' : '') + amount(value)
}

export { formatCompactEur as compact } from '../../utils/formatters.ts'

interface Ranked { name: string; current: Amount; debt?: boolean }

function byBalanceToday(a: Ranked, b: Ranked) {
  return Number(a.current === null) - Number(b.current === null)
    || Number(!!a.debt) - Number(!!b.debt)
    || Math.abs(b.current ?? 0) - Math.abs(a.current ?? 0)
    || a.name.localeCompare(b.name)
}

export function growthNote({ expected_end }: Pick<Household['assets'][number], 'expected_end'>, rate: number, asOf: string) {
  return expected_end && expected_end > asOf ? tr('until', { month: formatMonth(expected_end, 'short') }) : rateFmt.format(rate) + ' ' + tr('perYear')
}

function projectedItems({ historical, projection }: ProjectionsResponse, assets: Household['assets']) {
  const recorded = new Map(historical.asset_breakdown.filter(a => a.observation_status !== 'missing').map(a => [a.asset_id, a.value]))
  const values = new Map(projection.asset_series.map(a => [a.asset_id, a.values]))
  const rates = new Map(projection.asset_metadata.map(a => [a.asset_id, a.annual_growth]))
  return assets.map(a => ({
    id: a.id, name: a.name, category: a.category_id,
    current: recorded.get(a.id) ?? null,
    projected: values.get(a.id) ?? projection.months.map(() => null),
    growth: growthNote(a, rates.get(a.id) ?? 0, projection.asOf),
  })).filter(item => item.current || item.projected.some(value => value !== null)).sort(byBalanceToday)
}

export function snapshot(data: ProjectionsResponse, { categories, assets }: Household, hidden: Set<string>) {
  const { projection } = data
  const byId = new Map(categories.map(c => [c.id, c]))
  const items = projectedItems(data, assets)
  const series = visibleProjectionSeries(data, hidden)
    .map(s => ({
      ...s,
      debt: byId.get(s.id)?.type === 'liability',
      items: items.filter(item => item.category === s.id),
      current: s.historical[s.historical.length - 1] ?? null,
    }))
    .filter(s => s.current || s.projected.some(value => value !== null))
    .sort(byBalanceToday)
  return {
    series, months: projection.months, asOf: projection.asOf,
    current: total(series.map(s => s.current)),
    values: projection.months.map((_, i) => total(series.map(s => s.projected[i]))),
    bridge: series.every(s => s.canBridge),
  }
}

export type Snapshot = ReturnType<typeof snapshot>

export function milestones(plan: Snapshot) {
  return plan.months.flatMap((month, i) => {
    if ((i + 1) % 12) return []
    const value = plan.values[i]
    const before = i < 12 ? plan.bridge ? plan.current : null : plan.values[i - 12]
    return [{ month, i, value, change: difference(value, before) }]
  })
}

export function yearlyChanges(plan: Snapshot, start: number) {
  return changesBetween(plan, start - 1, start + 11)
}

export function changesBetween(plan: Snapshot, from: number, to: number) {
  return plan.series.map(({ items, ...category }) => {
    const range = (row: { current: Amount; projected: Amount[] }) => ({
      before: from >= 0 ? row.projected[from] : category.canBridge ? row.current : null,
      after: row.projected[to],
      debt: category.debt,
    })
    const amounts = range(category)
    const delta = difference(amounts.after, amounts.before)
    return {
      id: category.id, label: category.name, color: category.color, ...amounts, delta,
      items: items.map(item => {
        const own = range(item)
        return { id: item.id, label: item.name, note: item.growth, ...own, delta: delta === null ? null : difference(own.after ?? 0, own.before ?? 0) }
      }).filter(item => item.before !== null || item.after !== null),
    }
  }).filter(row => row.before !== null || row.after !== null).sort((a, b) => Math.abs(b.delta ?? 0) - Math.abs(a.delta ?? 0))
}

function rateList(plan: Snapshot, categories: Category[], multiplier: number) {
  const rates = new Map(categories.map(c => [c.id, c.projected_yearly_growth * multiplier]))
  return plan.series.filter(s => rates.get(s.id) && s.projected.some(value => value !== null))
    .map(s => s.name + ' ' + rateFmt.format(rates.get(s.id)!)).join(', ')
}

export function paths(forecasts: Forecasts, household: Household, hidden: Set<string>) {
  return scenarios.flatMap(s => {
    const data = forecasts[s.id]
    if (!data) return []
    const plan = snapshot(data, household, hidden)
    return [{ ...s, plan, rates: rateList(plan, household.categories, s.multiplier) }]
  })
}

export type ForecastPath = ReturnType<typeof paths>[number]
