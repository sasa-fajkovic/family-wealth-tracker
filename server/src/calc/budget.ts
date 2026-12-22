import type {
  BudgetMonth, BudgetOverview, BudgetTotals, CostRow, IncomeRow, LedgerEnd, LedgerLine, MonthSummary, PocketHistory, PocketRow, UpcomingRow, WealthRow,
} from '../../../contracts/budget.js'
import type { Database, DataPoint } from '../models/index.js'
import { daysInMonth, type Budget, type MonthEntries, type Movement } from '../models/budget.js'
import { budgetState } from './budgetState.js'
import { ObservationIndex } from './observations.js'
import { adjacentMonth } from './utils.js'

const emptyMonth: MonthEntries = { costs: [], pockets: [], wealth: [] }

export function readBudget(db: Database, points: readonly DataPoint[]) {
  const { revision, budget } = budgetState(db, points)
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
  return { revision, budget, categories, items, income, moves, filled: Object.keys(budget.months).sort() }
}

export type BudgetData = ReturnType<typeof readBudget>

export function entriesOf({ budget }: BudgetData, month: string) {
  return budget.months[month] ?? emptyMonth
}

export function lastFilled({ filled }: BudgetData, before: string) {
  return filled.filter(month => month < before).at(-1)
}

function dated(month: string, day?: number) {
  if (!day) return { date: null }
  return { day, date: month + '-' + String(Math.min(day, daysInMonth(month))).padStart(2, '0') }
}

export function incomeRows(data: BudgetData, month: string): IncomeRow[] {
  const days = new Map(Object.entries(entriesOf(data, month).income_days ?? {}))
  const previous = data.income.get(adjacentMonth(month, -1) ?? '')
  return [...data.income.get(month) ?? []].map(([asset_id, amount_cents]) => {
    const { asset, category, owner, style } = data.items.get(asset_id)!
    return {
      asset_id, name: asset.name, owner_id: asset.person_id, owner, category_id: category.id, category: category.name, ...style,
      amount_cents, previous_cents: previous?.get(asset_id) ?? null, ...dated(month, days.get(asset_id)),
    }
  })
}

export function costRows(data: BudgetData, month: string): CostRow[] {
  const previous = new Map(entriesOf(data, lastFilled(data, month) ?? '').costs.map(line => [line.id, line.amount_cents]))
  return entriesOf(data, month).costs.map(line => {
    const category = data.categories.get(line.category_id)!
    return {
      ...line, category: category.name, color: category.color, ...(category.icon && { category_icon: category.icon }),
      previous_cents: previous.get(line.id) ?? null, ...dated(month, line.day),
    }
  })
}

export function wealthRows(data: BudgetData, month: string): WealthRow[] {
  const previous = new Map(entriesOf(data, lastFilled(data, month) ?? '').wealth.map(line => [line.asset_id, line.amount_cents]))
  return entriesOf(data, month).wealth.map(line => {
    const { asset, category, owner, style } = data.items.get(line.asset_id)!
    return {
      ...line, name: asset.name, owner, kind: category.type === 'liability' ? 'liability' : 'asset', ...style,
      previous_cents: previous.get(line.asset_id) ?? null, ...dated(month, line.day),
    }
  })
}

function pocketFlows(budget: Budget, month: string) {
  const flows = new Map(budget.pockets.map(p => [p.id, { opening_cents: 0, in_cents: 0, out_cents: 0, used: false }]))
  function add(id: string, when: string, amount: number) {
    const flow = flows.get(id)
    if (!flow || when > month) return
    if (when < month) flow.opening_cents += amount
    else {
      flow.used = true
      if (amount < 0) flow.out_cents -= amount
      else flow.in_cents += amount
    }
  }
  for (const [when, { pockets }] of Object.entries(budget.months)) {
    for (const line of pockets) add(line.pocket_id, when, line.amount_cents)
  }
  for (const { date, from, to, amount_cents } of budget.movements) {
    if (from.kind === 'pocket') add(from.id, date.slice(0, 7), -amount_cents)
    if (to.kind === 'pocket') add(to.id, date.slice(0, 7), amount_cents)
  }
  return flows
}

export function finalBalances(budget: Budget) {
  return new Map([...pocketFlows(budget, '9999-99')].map(([id, flow]) => [id, flow.opening_cents]))
}

function pocketRows(data: BudgetData, month: string): PocketRow[] {
  const lines = new Map(entriesOf(data, month).pockets.map(line => [line.pocket_id, line.amount_cents]))
  const previous = new Map(entriesOf(data, lastFilled(data, month) ?? '').pockets.map(line => [line.pocket_id, line.amount_cents]))
  const flows = pocketFlows(data.budget, month)
  return data.budget.pockets.flatMap(pocket => {
    const { used, ...flow } = flows.get(pocket.id)!
    if (pocket.archived && !used) return []
    return [{
      ...pocket, amount_cents: lines.get(pocket.id) ?? 0, previous_cents: previous.get(pocket.id) ?? null, ...flow,
      balance_cents: flow.opening_cents + flow.in_cents - flow.out_cents,
    }]
  })
}

function moveEnd({ categories, items, budget }: BudgetData, end: Movement['from'] | Movement['to']): LedgerEnd {
  if (end.kind === 'pocket') return { ...end, label: budget.pockets.find(p => p.id === end.id)?.name }
  if (end.kind === 'wealth') {
    const { asset, category } = items.get(end.id)!
    return { ...end, label: asset.name, category: category.name }
  }
  if (end.kind === 'spent' && end.category_id) return { kind: 'spent', id: end.category_id, category: categories.get(end.category_id)?.name }
  return { kind: end.kind }
}

function moveLine(data: BudgetData, { id, date, from, to, amount_cents, note }: Movement): LedgerLine {
  return { id, source: 'move', date, from: moveEnd(data, from), to: moveEnd(data, to), amount_cents, note }
}

function planLine(id: string, date: string | null, amount_cents: number, end: Pick<LedgerLine, 'from'> | Pick<LedgerLine, 'to'>): LedgerLine {
  return { id, source: 'plan', date, from: { kind: 'available' }, to: { kind: 'available' }, ...end, amount_cents, note: '' }
}

function pocketLine(month: string, pocket: { id: string; name: string }, amount: number) {
  return planLine(`pocket:${pocket.id}:${month}`, null, amount, { to: { kind: 'pocket', id: pocket.id, label: pocket.name } })
}

function monthLedger(data: BudgetData, month: string, { income, costs, pockets, wealth }: Pick<BudgetMonth, 'income' | 'costs' | 'pockets' | 'wealth'>) {
  const lines = [
    ...income.map(row => planLine(`income:${row.asset_id}:${month}`, row.date, row.amount_cents,
      { from: { kind: 'income', id: row.asset_id, label: row.name, category: row.category } })),
    ...costs.map(row => planLine(`cost:${row.id}:${month}`, row.date, row.amount_cents,
      { to: { kind: 'cost', id: row.id, label: row.name, category: row.category } })),
    ...pockets.filter(row => row.amount_cents).map(row => pocketLine(month, row, row.amount_cents)),
    ...wealth.map(row => planLine(`wealth:${row.asset_id}:${month}`, row.date, row.amount_cents,
      { to: { kind: 'wealth', id: row.asset_id, label: row.name, category: data.items.get(row.asset_id)!.category.name } })),
    ...(data.moves.get(month) ?? []).map(move => moveLine(data, move)),
  ]
  return lines.sort((a, b) => (a.date ?? '').localeCompare(b.date ?? ''))
}

function sum(rows: Iterable<number>) {
  let total = 0
  for (const amount of rows) total += amount
  return total
}

export function monthTotals(data: BudgetData, month: string): BudgetTotals {
  const { costs, pockets, wealth } = entriesOf(data, month)
  const moves = data.moves.get(month) ?? []
  const moved = (rows: Movement[]) => sum(rows.map(move => move.amount_cents))
  const income_cents = sum(data.income.get(month)?.values() ?? [])
  const costs_cents = sum(costs.map(line => line.amount_cents))
  const pockets_cents = sum(pockets.map(line => line.amount_cents))
  const wealth_cents = sum(wealth.map(line => line.amount_cents))
  const moved_in_cents = moved(moves.filter(move => move.to.kind === 'available'))
  const moved_out_cents = moved(moves.filter(move => move.from.kind === 'available'))
  const spent_cents = costs_cents + moved(moves.filter(move => move.to.kind === 'spent'))
  return {
    income_cents, costs_cents, pockets_cents, wealth_cents, moved_in_cents, moved_out_cents,
    left_cents: income_cents - costs_cents - pockets_cents - wealth_cents + moved_in_cents - moved_out_cents,
    spent_cents, kept_cents: income_cents - spent_cents,
  }
}

export function budgetMonth(data: BudgetData, month: string): BudgetMonth {
  const { copied_from } = entriesOf(data, month)
  const copy_from = lastFilled(data, month) ?? data.filled.find(other => other > month)
  const rows = {
    income: incomeRows(data, month), costs: costRows(data, month), pockets: pocketRows(data, month), wealth: wealthRows(data, month),
  }
  return {
    revision: data.revision, month, filled: data.filled.includes(month), ...(copied_from && { copied_from }), ...(copy_from && { copy_from }),
    filled_months: data.filled, totals: monthTotals(data, month), ...rows, ledger: monthLedger(data, month, rows),
  }
}

function summarize(data: BudgetData, month: string): MonthSummary {
  const amounts = new Map<string, number>()
  for (const { category_id, amount_cents } of entriesOf(data, month).costs) {
    amounts.set(category_id, (amounts.get(category_id) ?? 0) + amount_cents)
  }
  return {
    month, filled: data.filled.includes(month), totals: monthTotals(data, month),
    categories: [...amounts].map(([category_id, amount_cents]) => {
      const { name, color, icon } = data.categories.get(category_id)!
      return { category_id, category: name, color, ...(icon && { icon }), amount_cents }
    }),
  }
}

export function payments(data: BudgetData, month: string) {
  const key = (kind: UpcomingRow['kind'], id: string) => ({ id: `${kind}:${id}:${month}`, kind })
  return [
    ...incomeRows(data, month).map(({ asset_id, name, category, owner, date, amount_cents, icon }) =>
      ({ ...key('income', asset_id), label: name, category, detail: owner, date, amount_cents, icon })),
    ...costRows(data, month).map(({ id, name, category, date, amount_cents, icon, category_icon }) =>
      ({ ...key('cost', id), label: name, category, detail: category, date, amount_cents, icon: icon ?? category_icon })),
    ...wealthRows(data, month).map(({ asset_id, name, owner, date, amount_cents, icon }) =>
      ({ ...key('wealth', asset_id), label: name, category: data.items.get(asset_id)!.category.name, detail: owner, date, amount_cents, icon })),
  ]
}

function upcoming(data: BudgetData, month: string): UpcomingRow[] {
  return payments(data, month).flatMap(({ category: _category, date, ...row }) => date ? [{ ...row, date }] : [])
    .sort((a, b) => a.date.localeCompare(b.date)).slice(0, 6)
}

export function budgetOverview(data: BudgetData, month: string): BudgetOverview {
  const months = Array.from({ length: 12 }, (_, i) => adjacentMonth(month, i - 11)).filter(key => key !== undefined)
  const next = adjacentMonth(month, 1)
  return { month: budgetMonth(data, month), history: months.map(key => summarize(data, key)), following: next ? upcoming(data, next) : [] }
}

export function pocketHistory(data: BudgetData, id: string): PocketHistory | undefined {
  const pocket = data.budget.pockets.find(p => p.id === id)
  if (!pocket) return
  const lines: (LedgerLine & { month: string; delta_cents: number })[] = []
  for (const month of data.filled) {
    const amount = entriesOf(data, month).pockets.find(line => line.pocket_id === id)?.amount_cents
    if (amount) lines.push({ ...pocketLine(month, pocket, amount), month, delta_cents: amount })
  }
  for (const move of data.budget.movements) {
    const out = move.from.kind === 'pocket' && move.from.id === id
    if (!out && !(move.to.kind === 'pocket' && move.to.id === id)) continue
    lines.push({ ...moveLine(data, move), month: move.date.slice(0, 7), delta_cents: out ? -move.amount_cents : move.amount_cents })
  }
  let balance = 0
  const history = lines.sort((a, b) => (a.date ?? a.month).localeCompare(b.date ?? b.month)).map(line => {
    balance += line.delta_cents
    return { ...line, balance_cents: balance }
  })
  return { pocket, lines: history.reverse() }
}
