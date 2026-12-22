import type { BalanceMonth, HouseholdMonth, HouseholdPlan, MonthlyBalance } from '../../../contracts/household.js'
import type { Asset, Database, DataPoint } from '../models/index.js'
import { acceptsMonthlyEntry, isActiveItem } from '../shared/household.js'
import { monthPayments } from './budget.js'
import { ObservationIndex } from './observations.js'
import { adjacentMonth, monthRange } from './utils.js'

function balanceWindow(points: readonly DataPoint[], month: string, previousMonths: number) {
  const index = new ObservationIndex(points)
  const months = Array.from({ length: previousMonths }, (_, i) => adjacentMonth(month, i - previousMonths))
    .filter((key): key is string => key !== undefined)
  function read(asset: Asset): MonthlyBalance {
    let previous: DataPoint | undefined
    const recent = new Map<string, number>()
    for (const point of index.history(asset.id)) {
      if (point.year_month > month) break
      if (point.year_month < month) previous = point
      if (point.year_month >= (months[0] ?? month)) recent.set(point.year_month, point.value)
    }
    return {
      asset_id: asset.id,
      active: acceptsMonthlyEntry(asset, month),
      value: recent.get(month) ?? null,
      previous: previous ? { year_month: previous.year_month, value: previous.value } : null,
      history: months.map(key => recent.get(key) ?? null),
    }
  }
  function span(asset: Asset): MonthlyBalance['span'] {
    const recorded = new Map(index.history(asset.id).filter(point => point.year_month <= month).map(point => [point.year_month, point.value]))
    const keys = [...recorded.keys()]
    if (!keys.length) return
    const range = monthRange(keys[0], keys[keys.length - 1])
    return { months: range, values: range.map(key => recorded.get(key) ?? null) }
  }
  return { months, read, span }
}

function householdPlans(db: Database, month: string, payments: ReturnType<typeof monthPayments>) {
  const plans = new Map<string, HouseholdPlan>()
  if (!db.budget?.rules.some(rule => rule.asset_id)) return plans
  const rows = new Map(payments.filter(row => row.source !== 'one-off').map(row => [row.source_id, row]))
  for (const rule of db.budget.rules) {
    if (!rule.asset_id) continue
    const row = rows.get(rule.id)
    const start = rule.revisions[0].effective_from
    const existing = plans.get(rule.asset_id)
    if (row) {
      plans.set(rule.asset_id, { status: 'scheduled', id: row.id, amount_cents: row.amount_cents })
    } else if (!rule.end_from || (rule.end_from > month && rule.end_from > start)) {
      if (start <= month) plans.set(rule.asset_id, { status: 'skipped' })
      else if (!existing || (existing.status === 'upcoming' && existing.month > start)) plans.set(rule.asset_id, { status: 'upcoming', month: start })
    }
  }
  return plans
}

export function householdMonth(db: Database, points: readonly DataPoint[], month: string): HouseholdMonth {
  const { months, read, span } = balanceWindow(points, month, 11)
  const payments = db.budget ? monthPayments(db.budget, month) : []
  const plans = householdPlans(db, month, payments)
  const rules = new Map(db.budget?.rules.map(r => [r.id, r.expense_id]))
  const once = new Map(db.budget?.one_offs.map(o => [o.id, o.expense_id]))
  const linked = new Set([...rules.values(), ...once.values()])
  const byExpense = new Map<string, Map<string, number>>()
  for (const row of payments) {
    const id = (row.source === 'one-off' ? once : rules).get(row.source_id)
    if (!id || row.bucket === 'income') continue
    const totals = byExpense.get(id) ?? new Map<string, number>()
    const key = row.source === 'one-off' ? row.id : row.source_id
    totals.set(key, (totals.get(key) ?? 0) + row.amount_cents)
    byExpense.set(id, totals)
  }
  const expenses = payments.flatMap(({ id, property_id, label, amount_cents }) =>
    property_id ? [{ id, property_id, label, amount_cents }] : [])
  return {
    month,
    history_months: months,
    ...(db.expenses?.length && { expenses: db.expenses.map(item => ({
      ...item, linked: linked.has(item.id),
      payments: [...byExpense.get(item.id) ?? []].map(([key, amount_cents]) => ({
        id: payments.find(row => row.source !== 'one-off' && row.source_id === key)?.id ?? key, amount_cents,
      })),
    })) }),
    ...(expenses.length && { property_expenses: expenses }),
    persons: db.persons.map(({ id, name }) => ({ id, name })),
    categories: db.categories,
    assets: db.assets,
    balances: db.assets.map(asset => ({
      ...read(asset),
      plan: plans.get(asset.id),
      span: isActiveItem(asset, month) ? undefined : span(asset),
    })),
  }
}

export function balanceMonth(db: Database, points: readonly DataPoint[], month: string): BalanceMonth {
  const { months, read } = balanceWindow(points, month, 6)
  return {
    month,
    history_months: months,
    persons: db.persons.map(({ id, name }) => ({ id, name })),
    categories: db.categories.flatMap(({ id, name, color, type, icon }) => type === 'expense' ? [] : [{ id, name, color, type, ...(icon && { icon }) }]),
    entries: db.assets.filter(asset => !asset.archived).map(asset => ({
      ...read(asset),
      name: asset.name,
      ...(asset.icon && { icon: asset.icon }),
      ...(asset.icon_color && { icon_color: asset.icon_color }),
      category_id: asset.category_id,
      person_id: asset.person_id,
    })),
  }
}
