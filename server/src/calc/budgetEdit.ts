import { randomUUID } from 'node:crypto'
import type { CostEdit, CostLine, IncomeEdit, MonthEdit, MonthEntries, MovementInput, PocketEdit, WealthEdit, WealthLine } from '../../../contracts/budget.js'
import type { Asset, Database, DataPoint } from '../models/index.js'
import { emptyBudget, type Budget } from '../models/budget.js'
import { acceptsMonthlyEntry } from '../shared/household.js'
import { finalBalances } from './budget.js'
import { findOrAddCategory } from './categories.js'

export interface Household {
  db: Database
  points: DataPoint[]
}

export function withBudget(db: Database, change: (budget: Budget) => Partial<Budget>): Database {
  const budget = db.budget ?? emptyBudget()
  const next = { ...budget, ...change(budget) }
  const months = Object.entries(next.months).filter(([, { costs, pockets, wealth, income_days }]) =>
    costs.length || pockets.length || wealth.length || Object.keys(income_days ?? {}).length)
  next.months = Object.fromEntries(months.sort(([a], [b]) => a.localeCompare(b)))
  const balances = finalBalances(next)
  const locked = next.pockets.find(pocket => pocket.archived && balances.get(pocket.id))
  if (locked) throw new RangeError(`Restore the pocket "${locked.name}" before changing its money.`)
  return { ...db, budget: next }
}

function kindOf(db: Database, asset?: Asset) {
  return db.categories.find(c => c.id === asset?.category_id)?.type
}

function checkWealth(db: Database, id: string, month: string) {
  const asset = db.assets.find(a => a.id === id)
  const kind = kindOf(db, asset)
  if (!asset || (kind !== 'asset' && kind !== 'liability')) throw new RangeError('Choose an asset or a debt.')
  checkOpen(asset, month)
}

function checkOpen(asset: Asset, month: string) {
  if (asset.closed_at && month > asset.closed_at) {
    throw new RangeError(`"${asset.name}" was closed in ${asset.closed_at}. Reopen it before adding later amounts.`)
  }
}

function optional<T extends object, K extends keyof T>(line: T, key: K, value: T[K] | null | undefined) {
  if (value === null) delete line[key]
  else if (value !== undefined) line[key] = value
}

function editIncome({ db, points }: Household, month: string, edits: IncomeEdit[], days: Record<string, number>) {
  const now = new Date().toISOString()
  let next = points
  for (const { asset_id, amount_cents, day } of edits) {
    const source = db.assets.find(a => a.id === asset_id)
    if (!source || kindOf(db, source) !== 'cash-inflow') throw new RangeError('Choose an income source.')
    const recorded = next.filter(p => p.asset_id === asset_id && p.year_month === month)
    if (amount_cents === null) {
      next = next.filter(p => !recorded.includes(p))
      delete days[asset_id]
      continue
    }
    checkOpen(source, month)
    if (source.archived && !recorded.length) throw new RangeError('Restore this archived income source before adding entries.')
    if (recorded.length > 1) throw new RangeError('Two amounts exist for this income source and month. Delete one of them first.')
    const value = amount_cents / 100
    next = recorded.length ? next.map(p => p === recorded[0] ? { ...p, value, updated_at: now } : p)
      : [...next, { id: randomUUID(), asset_id, year_month: month, value, created_at: now, updated_at: now }]
    optional(days, asset_id, day)
  }
  return next
}

function editCosts(db: Database, lines: CostLine[], edits: CostEdit[]) {
  for (const { id, name, amount_cents, category, category_id, day, icon, property_id } of edits) {
    const current = lines.find(line => line.id === id)
    if (amount_cents === null) {
      if (!id) throw new RangeError('Choose the cost to remove.')
      if (current) lines.splice(lines.indexOf(current), 1)
      continue
    }
    if (!current && (!name || amount_cents === undefined || !(category_id ?? category))) {
      throw new RangeError('Enter a name, a category and an amount for a new cost.')
    }
    const group = category_id ?? (category && findOrAddCategory(db.categories, 'expense', category).id)
    const line = current ?? { id: id ?? randomUUID(), name: name!, category_id: group!, amount_cents: amount_cents! }
    if (!current) lines.push(line)
    optional(line, 'name', name)
    optional(line, 'category_id', group)
    optional(line, 'amount_cents', amount_cents)
    optional(line, 'day', day)
    optional(line, 'icon', icon)
    optional(line, 'property_id', property_id)
  }
}

function editPockets(budget: Budget, lines: MonthEntries['pockets'], edits: PocketEdit[]) {
  for (const { pocket_id, amount_cents } of edits) {
    if (!budget.pockets.some(p => p.id === pocket_id)) throw new RangeError('Choose a pocket.')
    const current = lines.find(line => line.pocket_id === pocket_id)
    if (amount_cents === null) {
      if (current) lines.splice(lines.indexOf(current), 1)
    } else if (current) current.amount_cents = amount_cents
    else lines.push({ pocket_id, amount_cents })
  }
}

function editWealth(db: Database, month: string, lines: WealthLine[], edits: WealthEdit[]) {
  for (const { asset_id, amount_cents, day } of edits) {
    const current = lines.find(line => line.asset_id === asset_id)
    if (amount_cents === null) {
      if (current) lines.splice(lines.indexOf(current), 1)
      continue
    }
    if (!current || amount_cents !== undefined) checkWealth(db, asset_id, month)
    if (!current && amount_cents === undefined) throw new RangeError('Enter an amount for this asset or debt.')
    const line = current ?? { asset_id, amount_cents: amount_cents! }
    if (!current) lines.push(line)
    optional(line, 'amount_cents', amount_cents)
    optional(line, 'day', day)
  }
}

export function patchMonth(household: Household, month: string, { income = [], costs = [], pockets = [], wealth = [] }: MonthEdit): Household {
  const db = { ...household.db, categories: [...household.db.categories] }
  const budget = db.budget ?? emptyBudget()
  const entries: MonthEntries = structuredClone(budget.months[month] ?? { costs: [], pockets: [], wealth: [] })
  const days = { ...entries.income_days }
  const points = editIncome(household, month, income, days)
  editCosts(db, entries.costs, costs)
  editPockets(budget, entries.pockets, pockets)
  editWealth(db, month, entries.wealth, wealth)
  if (Object.keys(days).length) entries.income_days = days
  else delete entries.income_days
  return { db: withBudget(db, ({ months }) => ({ months: { ...months, [month]: entries } })), points }
}

export function copyMonth({ db, points }: Household, month: string, from: string): Household {
  if (from === month) throw new RangeError('Choose another month to copy.')
  const budget = db.budget ?? emptyBudget()
  const source = budget.months[from]
  if (!source) throw new RangeError('This month has no entries to copy. Choose another month.')
  const open = new Map(db.assets.filter(asset => acceptsMonthlyEntry(asset, month)).map(asset => [asset.id, asset]))
  const archived = new Set(budget.pockets.filter(pocket => pocket.archived).map(pocket => pocket.id))
  const recorded = new Set(points.filter(p => p.year_month === month).map(p => p.asset_id))
  const now = new Date().toISOString()
  const received = points.filter(p => p.year_month === from && !recorded.has(p.asset_id) && kindOf(db, open.get(p.asset_id)) === 'cash-inflow')
  const days = Object.entries(source.income_days ?? {}).filter(([id]) => open.has(id))
  const entries: MonthEntries = {
    copied_from: from, costs: structuredClone(source.costs),
    pockets: structuredClone(source.pockets.filter(line => !archived.has(line.pocket_id))),
    wealth: structuredClone(source.wealth.filter(line => open.has(line.asset_id))),
    ...(days.length && { income_days: Object.fromEntries(days) }),
  }
  const copied = new Map(received.map(({ asset_id, value }) => [asset_id, value]))
  return {
    db: withBudget(db, ({ months }) => ({ months: { ...months, [month]: entries } })),
    points: [...points, ...[...copied].map(([asset_id, value]) =>
      ({ id: randomUUID(), asset_id, year_month: month, value, created_at: now, updated_at: now }))],
  }
}

export function clearMonth(db: Database, month: string): Database {
  return withBudget(db, ({ months: { [month]: _cleared, ...months } }) => ({ months }))
}

export function checkMove(db: Database, { date, from, to }: MovementInput) {
  for (const end of [from, to]) if (end.kind === 'wealth') checkWealth(db, end.id, date.slice(0, 7))
}
