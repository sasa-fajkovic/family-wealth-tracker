import type { BudgetState } from '../../../contracts/budget.js'
import { budgetSchema, emptyBudget, type Budget } from '../models/budget.js'
import type { Database, DataPoint } from '../models/index.js'
import { digest } from '../util/digest.js'

export function dropEmptyMonths(months: Budget['months']): Budget['months'] {
  return Object.fromEntries(Object.entries(months)
    .map(([month, { skipped = [], income_days = {}, income_notes = {}, ...entries }]) => [month, {
      ...entries, ...(skipped.length && { skipped }), ...(Object.keys(income_days).length && { income_days }), ...(Object.keys(income_notes).length && { income_notes }),
    }] as const)
    .filter(([, { costs, skipped, pockets, wealth, income_days, income_notes }]) => costs.length || skipped || pockets.length || wealth.length || income_days || income_notes)
    .sort(([a], [b]) => a.localeCompare(b)))
}

export function filledMonths(months: Budget['months']) {
  return Object.keys(months).filter(month => {
    const { costs, pockets, wealth } = months[month]
    return costs.length || pockets.length || wealth.length
  }).sort()
}

export function withRecordedDays(budget: Budget, points: readonly DataPoint[], previous: readonly DataPoint[] = []): Budget {
  const recorded = new Set(points.map(p => p.asset_id + ':' + p.year_month))
  const stale = Object.entries(budget.months).flatMap(([month, entries]) => (['income_days', 'income_notes'] as const).flatMap(field =>
    Object.entries(entries[field] ?? {}).filter(([id]) => !recorded.has(id + ':' + month)).map(([id, value]) => ({ month, field, id, value }))))
  if (!stale.length) return budget
  const months = structuredClone(budget.months)
  for (const { month, field, id, value } of stale) {
    delete months[month][field]![id]
    const old = previous.find(p => p.asset_id === id && p.year_month === month)
    const moved = points.find(p => p.id === old?.id && p.asset_id === id)?.year_month
    if (moved) months[moved] = { ...months[moved] ?? { costs: [], pockets: [], wealth: [] }, [field]: { ...months[moved]?.[field], [id]: value } }
  }
  return { ...budget, months: dropEmptyMonths(months) }
}

export function budgetState(db: Database, points: readonly DataPoint[]): BudgetState {
  const budget = withRecordedDays(budgetSchema.parse(db.budget ?? emptyBudget()), points)
  const groups = new Set(db.categories.filter(c => c.type === 'cash-inflow').map(c => c.id))
  const sources = new Set(db.assets.filter(a => groups.has(a.category_id)).map(a => a.id))
  const income = points.filter(p => sources.has(p.asset_id)).map(p => [p.id, p.asset_id, p.year_month, p.value])
  return { revision: digest([budget, income]), budget }
}
