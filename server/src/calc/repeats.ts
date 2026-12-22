import type { BudgetMonth, RepeatRow } from '../../../contracts/budget.js'
import { acceptsMonthlyEntry } from '../shared/household.js'
import { contentOf, entriesOf, lastFilled, pocketName, type BudgetData, type MonthContent } from './budgetData.js'
import { adjacentMonth, monthIndex } from './utils.js'

type Schedule = { every: number; first?: string }

export function isDue({ every, first }: Schedule, month: string) {
  const distance = first ? monthIndex(month) - monthIndex(first) : -1
  return distance >= 0 && distance % every === 0
}

export function isAwaited({ filled, current }: Pick<BudgetData, 'filled' | 'current'>, month: string) {
  return month >= current && !filled.includes(month)
}

export function carriedMonth(data: BudgetData, month: string, from = lastFilled(data, month) ?? ''): MonthContent {
  const { entries, income } = contentOf(data, from)
  const repeats = data.budget.repeats ?? { costs: [], income: [] }
  const open = (id: string) => acceptsMonthlyEntry(data.items.get(id)!.asset, month)
  const archived = new Set(data.budget.pockets.filter(pocket => pocket.archived).map(pocket => pocket.id))
  const repeated = new Set(repeats.costs.map(repeat => repeat.id))
  const planned = new Set(repeats.income.map(repeat => repeat.asset_id))
  const costs = [
    ...entries.costs.filter(line => line.every === undefined && !repeated.has(line.id)),
    ...repeats.costs.filter(repeat => isDue(repeat, month)).map(({ first: _first, ...line }) => line),
  ].map(({ pocket_id, ...line }) => ({ ...line, ...(pocket_id && !archived.has(pocket_id) && { pocket_id }) }))
  const due = repeats.income.filter(repeat => isDue(repeat, month) && open(repeat.asset_id))
  const monthly = (id: string) => open(id) && !planned.has(id)
  return {
    entries: {
      costs, pockets: entries.pockets.filter(line => !archived.has(line.pocket_id)), wealth: entries.wealth.filter(line => open(line.asset_id)),
      income_days: Object.fromEntries([
        ...Object.entries(entries.income_days ?? {}).filter(([id]) => monthly(id)), ...due.flatMap(({ asset_id, day }) => day ? [[asset_id, day] as const] : []),
      ]),
    },
    income: new Map([...[...income].filter(([id]) => monthly(id)), ...due.map(({ asset_id, amount_cents = 0 }) => [asset_id, amount_cents] as const)]),
  }
}

export function plannedMonth(data: BudgetData, month: string) {
  return data.filled.includes(month) ? contentOf(data, month) : carriedMonth(data, month)
}

function nextMonth(data: BudgetData, repeat: Schedule, month: string, present: string[]) {
  const listed = present.filter(key => key >= month).sort()[0]
  let due = repeat.first
  if (due && due < month) due = adjacentMonth(due, Math.ceil((monthIndex(month) - monthIndex(due)) / repeat.every) * repeat.every)
  while (due && data.filled.includes(due)) due = adjacentMonth(due, repeat.every)
  return listed && (!due || listed < due) ? listed : due
}

export function laterRows(data: BudgetData, month: string): BudgetMonth['later'] {
  const { costs = [], income = [] } = data.budget.repeats ?? {}
  const sorted = (rows: RepeatRow[]) => rows.sort((a, b) => a.next.localeCompare(b.next) || (a.day ?? 0) - (b.day ?? 0))
  return {
    costs: sorted(costs.flatMap(({ first, ...line }): RepeatRow[] => {
      const next = nextMonth(data, { first, every: line.every }, month, data.filled.filter(key => entriesOf(data, key).costs.some(cost => cost.id === line.id)))
      if (!next || entriesOf(data, month).costs.some(cost => cost.id === line.id)) return []
      const planned = entriesOf(data, next).costs.find(cost => cost.id === line.id) ?? line
      const { name, color, icon } = data.categories.get(planned.category_id)!
      return [{ ...planned, every: line.every, next, category: name, color, ...(icon && { category_icon: icon }), ...pocketName(data, planned.pocket_id) }]
    })),
    income: sorted(income.flatMap(({ asset_id, every, first, amount_cents = 0, day }): RepeatRow[] => {
      if (!every || data.income.get(month)?.has(asset_id)) return []
      const { asset, category, style } = data.items.get(asset_id)!
      const next = nextMonth(data, { first, every }, month, [...data.income.keys()].filter(key => data.income.get(key)!.has(asset_id)))
      if (!next || !acceptsMonthlyEntry(asset, next)) return []
      const planned = data.income.get(next)?.get(asset_id) ?? amount_cents
      return [{ id: asset_id, name: asset.name, every, next, ...(day && { day }), amount_cents: planned, category_id: category.id, category: category.name, ...style }]
    })),
  }
}
