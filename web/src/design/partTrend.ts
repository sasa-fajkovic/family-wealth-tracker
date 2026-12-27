import type { SummaryResponse } from '../types'
import type { Budget } from '../types/budget'
import { currentMonth, shiftMonth } from '../utils/budget.ts'
import { pocketGroup } from '../utils/pocketWealth.ts'
import { monthsBetween } from './history/history.ts'
import type { PlanPart } from './plan'

export type Amounts = Map<string, number>

export function incomeByMonth({ asset_series, months }: Pick<SummaryResponse, 'asset_series' | 'months'>): Amounts {
  const amounts: Amounts = new Map()
  for (const { values, observation_status } of asset_series) {
    months.forEach((month, i) => {
      if (observation_status[i] === 'observed') amounts.set(month, (amounts.get(month) ?? 0) + Math.round(values[i] * 100))
    })
  }
  return amounts
}

export function plannedByMonth(months: Budget['months'], part: Exclude<PlanPart, 'income'>): Amounts {
  return new Map(Object.entries(months).map(([month, entries]) => {
    const lines = part === 'costs' ? entries.costs.filter(({ pocket_id }) => !pocket_id) : entries[part]
    return [month, lines.reduce((sum, { amount_cents }) => sum + amount_cents, 0)]
  }))
}

export function pocketsByMonth({ asset_series, months }: Pick<SummaryResponse, 'asset_series' | 'months'>): Amounts {
  const pockets = asset_series.filter(({ category_id }) => category_id === pocketGroup)
  const seen = months.map((_, i) => pockets.some(({ observation_status }) => observation_status[i] === 'observed'))
  const first = seen.indexOf(true)
  return new Map(first < 0 ? [] : months.slice(first, seen.lastIndexOf(true) + 1).map((month, i) =>
    [month, pockets.reduce((sum, { values }) => sum + Math.round(values[first + i] * 100), 0)]))
}

export function partTrend(amounts: Amounts, chosen: string, span: number, today = currentMonth()) {
  const recorded = [...amounts.keys()].sort()
  if (!recorded.length) return
  const [first, last] = [recorded[0], recorded[recorded.length - 1]]
  const now = last < today ? last : first > today ? first : today
  const start = (month: string) => {
    const from = Number.isFinite(span) ? shiftMonth(month, -span) : first
    return from > first ? from : first
  }
  const older = chosen >= first && chosen < start(now)
  const months = monthsBetween(start(older ? chosen : now), older ? chosen : last)
  const values = months.map(month => amounts.has(month) ? amounts.get(month)! / 100 : null)
  const before = Number.isFinite(span) ? shiftMonth(older ? chosen : now, -span) : ''
  const past = months.flatMap((month, i) => month > before && month <= now && values[i] !== null ? [values[i]] : [])
  const marked = months.indexOf(chosen)
  return {
    months, values,
    today: older ? months.length - 1 : months.indexOf(now),
    marked: marked < 0 ? undefined : marked,
    average: past.length ? past.reduce((sum, value) => sum + value, 0) / past.length : null,
  }
}
