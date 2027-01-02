import type { CostLine, Pocket } from '../../../contracts/budget.js'
import type { Database, DataPoint } from '../models/index.js'
import { daysInMonth, type Budget, type MonthEntries, type Movement } from '../models/budget.js'
import { sharesName } from '../shared/household.js'
import { budgetState, filledMonths } from './budgetState.js'
import { ObservationIndex } from './observations.js'
import { currentMonth } from './utils.js'

export const emptyMonth: MonthEntries = { costs: [], pockets: [], wealth: [] }

export function dated(month: string, day?: number) {
  if (!day) return { date: null }
  return { day, date: month + '-' + String(Math.min(day, daysInMonth(month))).padStart(2, '0') }
}

export function budgetData(db: Database, budget: Budget, points: readonly DataPoint[], current: string) {
  const categories = new Map(db.categories.map(c => [c.id, c]))
  const people = new Map(db.persons.map(p => [p.id, p.name]))
  const items = new Map(db.assets.map(asset => {
    const category = categories.get(asset.category_id)!
    const icon = asset.icon ?? category.icon
    return [asset.id, {
      asset, category, owner: people.get(asset.person_id) ?? asset.person_id,
      style: { color: category.color, ...(icon && { icon }), ...(asset.icon_color && { icon_color: asset.icon_color }) },
    }]
  }))
  const observations = new ObservationIndex(points)
  const income = new Map<string, Map<string, number>>()
  for (const { asset, category } of items.values()) {
    if (category.type !== 'cash-inflow') continue
    for (const point of observations.history(asset.id)) {
      const amounts = income.get(point.year_month) ?? new Map<string, number>()
      income.set(point.year_month, amounts.set(asset.id, Math.round(point.value * 100)))
    }
  }
  const moves = new Map<string, Movement[]>()
  for (const move of budget.movements) {
    const rows = moves.get(move.date.slice(0, 7))
    if (rows) rows.push(move)
    else moves.set(move.date.slice(0, 7), [move])
  }
  return { budget, categories, people, items, observations, income, moves, current, filled: filledMonths(budget.months) }
}

export function readBudget(db: Database, points: readonly DataPoint[], current = currentMonth()) {
  const { revision, budget } = budgetState(db, points)
  return { revision, ...budgetData(db, budget, points, current) }
}

export type BudgetData = ReturnType<typeof budgetData>
export type SavedBudget = ReturnType<typeof readBudget>
export interface MonthContent {
  entries: MonthEntries
  income: ReadonlyMap<string, number>
}

export function entriesOf({ budget }: BudgetData, month: string) {
  return budget.months[month] ?? emptyMonth
}

export function contentOf(data: BudgetData, month: string): MonthContent {
  return { entries: entriesOf(data, month), income: data.income.get(month) ?? new Map<string, number>() }
}

export function lastFilled({ filled }: BudgetData, before: string) {
  return filled.filter(month => month < before).at(-1)
}

export function itemOwner({ items }: BudgetData, id: string) {
  const { asset, owner } = items.get(id)!
  return sharesName([...items.values()].map(item => item.asset), asset) ? { owner } : undefined
}

export function ownerOf({ people }: BudgetData, { person_id }: Pick<CostLine | Pocket, 'person_id'>) {
  return person_id ? { owner: people.get(person_id) } : undefined
}

export function pocketName({ budget }: BudgetData, id?: string) {
  const pocket = budget.pockets.find(p => p.id === id)
  return pocket && { pocket: pocket.name }
}
