import type { PocketBill, PocketRow, RepeatRow } from '../../../contracts/budget.js'
import type { Budget, MonthEntries, Movement } from '../models/budget.js'
import { dated, emptyMonth, entriesOf, lastFilled, ownerOf, type BudgetData } from './budgetData.js'
import { carriedMonth, isAwaited, plannedMonth } from './repeats.js'
import { adjacentMonth } from './utils.js'

const MONTHS_AHEAD = 24

export function changePockets({ costs, pockets }: MonthEntries, moves: Movement[], add: (id: string, amount: number) => void) {
  for (const { pocket_id, amount_cents } of pockets) add(pocket_id, amount_cents)
  for (const { pocket_id, amount_cents } of costs) if (pocket_id) add(pocket_id, -amount_cents)
  for (const { from, to, amount_cents } of moves) {
    if (from.kind === 'pocket') add(from.id, -amount_cents)
    if (to.kind === 'pocket') add(to.id, amount_cents)
  }
}

function pocketFlows(budget: Budget, month: string) {
  const flows = new Map(budget.pockets.map(p => [p.id, { opening_cents: 0, in_cents: 0, out_cents: 0, used: false }]))
  const addTo = (when: string) => (id: string, amount: number) => {
    const flow = flows.get(id)
    if (!flow || when > month) return
    if (when < month) flow.opening_cents += amount
    else {
      flow.used = true
      if (amount < 0) flow.out_cents -= amount
      else flow.in_cents += amount
    }
  }
  for (const [when, entries] of Object.entries(budget.months)) changePockets(entries, [], addTo(when))
  for (const move of budget.movements) changePockets(emptyMonth, [move], addTo(move.date.slice(0, 7)))
  return flows
}

export function pocketBalances(budget: Budget, before = '9999-99') {
  return new Map([...pocketFlows(budget, before)].map(([id, flow]) => [id, flow.opening_cents]))
}

function pocketBills(data: BudgetData, month: string, later: RepeatRow[]) {
  const { entries } = plannedMonth(data, month)
  const repeats = data.budget.repeats?.costs ?? []
  const monthly = entries.costs.filter(line => line.every === undefined && !repeats.some(repeat => repeat.id === line.id))
  const planned = new Map([...entries.costs.map(line => ({ ...line, next: month })), ...later].map(row => [row.id, row]))
  const bills = new Map<string, PocketBill[]>()
  for (const { id, name, person_id, amount_cents, day, pocket_id, every } of [...monthly.map(line => ({ ...line, every: 1 as const })), ...repeats]) {
    if (!pocket_id) continue
    const { next, amount_cents: due } = planned.get(id) ?? { next: month, amount_cents }
    const bill = { id, name, ...ownerOf(data, { person_id }), amount_cents: due, every, next, ...(day && { day }), share_cents: Math.ceil(amount_cents / every) }
    bills.set(pocket_id, [...bills.get(pocket_id) ?? [], bill].sort((a, b) => a.next.localeCompare(b.next)))
  }
  return bills
}

function withShares(entries: MonthEntries, needed: ReadonlyMap<string, number>): MonthEntries {
  const carried = new Map(entries.pockets.map(line => [line.pocket_id, line.amount_cents]))
  for (const [id, amount] of needed) carried.set(id, Math.max(amount, carried.get(id) ?? 0))
  return { ...entries, pockets: [...carried].map(([pocket_id, amount_cents]) => ({ pocket_id, amount_cents })) }
}

function shortages(data: BudgetData, month: string, needed: ReadonlyMap<string, number>) {
  const start = data.filled.includes(month) ? month : lastFilled(data, month) ?? adjacentMonth(month, -1) ?? month
  const balances = pocketBalances(data.budget, adjacentMonth(start, 1))
  const short = new Map<string, { month: string; amount_cents: number }>()
  const check = (key: string) => {
    for (const [id, balance] of balances) {
      const { month: first, amount_cents } = short.get(id) ?? { month: key, amount_cents: 0 }
      if (balance < 0) short.set(id, { month: first, amount_cents: Math.max(amount_cents, -balance) })
    }
  }
  if (start === month) check(month)
  for (let i = 1; i <= MONTHS_AHEAD; i++) {
    const key = adjacentMonth(start, i)
    if (!key) break
    const entries = isAwaited(data, key) ? withShares(carriedMonth(data, key).entries, needed) : entriesOf(data, key)
    changePockets(entries, data.moves.get(key) ?? [], (id, amount) => balances.set(id, balances.get(id)! + amount))
    check(key)
  }
  return short
}

export function pocketRows(data: BudgetData, month: string, later: RepeatRow[]): PocketRow[] {
  const lines = new Map(entriesOf(data, month).pockets.map(line => [line.pocket_id, line]))
  const previous = new Map(entriesOf(data, lastFilled(data, month) ?? '').pockets.map(line => [line.pocket_id, line.amount_cents]))
  const flows = pocketFlows(data.budget, month)
  const bills = pocketBills(data, month, later)
  const needed = new Map([...bills].map(([id, rows]) => [id, rows.reduce((sum, bill) => sum + bill.share_cents, 0)]))
  const shortage = bills.size ? shortages(data, month, needed) : undefined
  return data.budget.pockets.flatMap(pocket => {
    const { used, ...flow } = flows.get(pocket.id)!
    const balance_cents = flow.opening_cents + flow.in_cents - flow.out_cents
    if (pocket.archived && !used && !balance_cents) return []
    const { amount_cents = 0, day, note } = lines.get(pocket.id) ?? {}
    const paid = bills.get(pocket.id)
    const short = shortage?.get(pocket.id)
    return [{
      ...pocket, ...ownerOf(data, pocket), amount_cents, ...dated(month, day), ...(note && { note }), previous_cents: previous.get(pocket.id) ?? null, ...flow, balance_cents,
      ...(paid && { bills: paid, needed_cents: needed.get(pocket.id), ...(short && { short }) }),
    }]
  })
}
