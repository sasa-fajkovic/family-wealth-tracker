import type { PocketBill, PocketLine, PocketRow, RepeatRow } from '../../../contracts/budget.js'
import type { Budget, MonthEntries, Movement, Pocket } from '../models/budget.js'
import { dated, emptyMonth, entriesOf, lastFilled, ownerOf, type BudgetData } from './budgetData.js'
import { filledMonths } from './budgetState.js'
import { isPocketOpen } from '../shared/household.js'
import { carriedMonth, isAwaited, plannedMonth } from './repeats.js'
import { adjacentMonth } from './utils.js'

const MONTHS_AHEAD = 24
const EURO = 100

function roundUp(amount: number, unit: number) {
  return Math.ceil(amount / unit) * unit
}

export function changePockets({ costs, pockets }: MonthEntries, moves: Movement[], add: (id: string, amount: number) => void) {
  for (const { pocket_id, amount_cents } of pockets) add(pocket_id, amount_cents)
  for (const { pocket_id, amount_cents } of costs) if (pocket_id) add(pocket_id, -amount_cents)
  for (const { from, to, amount_cents } of moves) {
    if (from.kind === 'pocket') add(from.id, -amount_cents)
    if (to.kind === 'pocket') add(to.id, amount_cents)
  }
}

type Holdings = Pick<Budget, 'months' | 'movements'> & { pockets: Pick<Pocket, 'id'>[] }

function pocketFlows(budget: Holdings, month: string) {
  const flows = new Map(budget.pockets.map(p => [p.id, { opening_cents: 0, in_cents: 0, out_cents: 0 }]))
  const addTo = (when: string) => (id: string, amount: number) => {
    const flow = flows.get(id)
    if (!flow || when > month) return
    if (when < month) flow.opening_cents += amount
    else if (amount < 0) flow.out_cents -= amount
    else flow.in_cents += amount
  }
  for (const [when, entries] of Object.entries(budget.months)) changePockets(entries, [], addTo(when))
  for (const move of budget.movements) changePockets(emptyMonth, [move], addTo(move.date.slice(0, 7)))
  return flows
}

export function pocketBalances(budget: Holdings, before = '9999-99') {
  return new Map([...pocketFlows(budget, before)].map(([id, flow]) => [id, flow.opening_cents]))
}

type Uses = Pick<Budget, 'months' | 'movements'>

function pocketUses({ months, movements }: Uses) {
  return [
    ...Object.entries(months).flatMap(([month, { costs, pockets }]) =>
      [...pockets.filter(line => line.amount_cents), ...costs].flatMap(({ pocket_id: id }) => id ? [{ id, month }] : [])),
    ...movements.flatMap(({ date, from, to }) => [from, to].flatMap(end => end.kind === 'pocket' ? [{ id: end.id, month: date.slice(0, 7) }] : [])),
  ]
}

export function usedMonths(budget: Uses, id: string) {
  const months = pocketUses(budget).filter(use => use.id === id).map(use => use.month).sort()
  return { first: months[0] as string | undefined, last: months.at(-1) }
}

export function withoutIdleLines(months: Budget['months'], pockets: Pocket[]): Budget['months'] {
  const byId = new Map(pockets.map(pocket => [pocket.id, pocket]))
  const kept = (month: string, { pocket_id, amount_cents }: PocketLine) => amount_cents || !byId.has(pocket_id) || isPocketOpen(byId.get(pocket_id)!, month)
  return Object.fromEntries(Object.entries(months).map(([month, entries]) => [month, { ...entries, pockets: entries.pockets.filter(line => kept(month, line)) }]))
}

export function checkPocketOpen({ name, open_from, closed_at }: Pocket, month: string) {
  if (month < open_from) throw new RangeError(`The pocket "${name}" is open from ${open_from}. Set "Open from" to ${month} or earlier first.`)
  if (closed_at && month > closed_at) throw new RangeError(`The pocket "${name}" was closed in ${closed_at}. Open it again first.`)
}

export function checkPockets(budget: Budget) {
  const pockets = new Map(budget.pockets.map(pocket => [pocket.id, pocket]))
  const paying = (budget.repeats?.costs ?? []).flatMap(({ pocket_id: id }) => id && pockets.get(id)?.closed_at ? [{ id, month: '9999-12' }] : [])
  for (const { id, month } of [...pocketUses(budget), ...paying]) if (pockets.has(id)) checkPocketOpen(pockets.get(id)!, month)
  const balances = pocketBalances(budget)
  for (const { id, name, closed_at } of budget.pockets) {
    const left = balances.get(id)
    if (closed_at && left) throw new RangeError(`The pocket "${name}" has ${(left / 100).toFixed(2)} EUR at the end of ${closed_at}. It must be 0 to close. Move the money or keep the pocket open.`)
  }
}

function monthlyShares({ budget }: BudgetData, { costs }: MonthEntries) {
  const repeats = budget.repeats?.costs ?? []
  const monthly = costs.filter(line => line.every === undefined && !repeats.some(repeat => repeat.id === line.id)).map(line => ({ ...line, every: 1 as const }))
  return [...monthly, ...repeats].flatMap(({ pocket_id, ...line }) => {
    const pocket = budget.pockets.find(pocket => pocket.id === pocket_id)
    return pocket ? [{ ...line, pocket_id: pocket.id, share_cents: roundUp(line.amount_cents / line.every, pocket.pays_bills ? EURO : 1) }] : []
  })
}

function neededCents(shares: Pick<ReturnType<typeof monthlyShares>[number], 'pocket_id' | 'share_cents'>[]) {
  const needed = new Map<string, number>()
  for (const { pocket_id, share_cents } of shares) needed.set(pocket_id, (needed.get(pocket_id) ?? 0) + share_cents)
  return needed
}

function pocketBills(data: BudgetData, month: string, later: RepeatRow[]) {
  const { entries } = plannedMonth(data, month)
  const planned = new Map([...entries.costs.map(line => ({ ...line, next: month })), ...later].map(row => [row.id, row]))
  const bills = new Map<string, PocketBill[]>()
  for (const { id, name, person_id, amount_cents, day, pocket_id, every, share_cents } of monthlyShares(data, entries)) {
    const { next, amount_cents: due } = planned.get(id) ?? { next: month, amount_cents }
    const bill = { id, name, ...ownerOf(data, { person_id }), amount_cents: due, every, next, ...(day && { day }), share_cents }
    bills.set(pocket_id, [...bills.get(pocket_id) ?? [], bill].sort((a, b) => a.next.localeCompare(b.next)))
  }
  return bills
}

function withShares(data: BudgetData, entries: MonthEntries, needed: ReadonlyMap<string, number>): MonthEntries {
  const carried = new Map(entries.pockets.map(line => [line.pocket_id, line.amount_cents]))
  for (const [id, amount] of needed) carried.set(id, Math.max(amount, carried.get(id) ?? 0))
  const own = neededCents(monthlyShares(data, entries))
  for (const { id, pays_bills } of data.budget.pockets) if (pays_bills) carried.set(id, own.get(id) ?? 0)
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
    const entries = isAwaited(data, key) ? withShares(data, carriedMonth(data, key).entries, needed) : entriesOf(data, key)
    changePockets(entries, data.moves.get(key) ?? [], (id, amount) => balances.set(id, balances.get(id)! + amount))
    check(key)
  }
  return short
}

export function isAutoFilled({ pays_bills }: Pocket, month: string, current: string) {
  return !!pays_bills && month >= current
}

export function hasAutoPocket({ pockets }: Budget) {
  return pockets.some(pocket => pocket.pays_bills)
}

export function fillPockets(source: BudgetData): Budget {
  let data = source
  const fill = (month: string, amountOf: (id: string, amount: number) => number) => {
    const entries = entriesOf(data, month)
    const lines = new Map(entries.pockets.map(line => [line.pocket_id, line]))
    for (const pocket of data.budget.pockets) {
      if (!pocket.pays_bills || !isPocketOpen(pocket, month)) continue
      const line = lines.get(pocket.id)
      const amount_cents = amountOf(pocket.id, line?.amount_cents ?? 0)
      if (line || amount_cents) lines.set(pocket.id, { ...line, pocket_id: pocket.id, amount_cents })
    }
    data = withMonth(data, month, { ...entries, pockets: [...lines.values()] })
  }
  const coming = data.filled.filter(month => month >= data.current)
  for (const month of coming) {
    const needed = neededCents(monthlyShares(data, entriesOf(data, month)))
    fill(month, id => needed.get(id) ?? 0)
  }
  for (const month of coming) {
    const short = shortages(data, month, new Map())
    fill(month, (id, amount) => amount + roundUp(short.get(id)?.amount_cents ?? 0, EURO))
  }
  return data.budget
}

function withMonth(data: BudgetData, month: string, entries: MonthEntries): BudgetData {
  const months = { ...data.budget.months, [month]: entries }
  return { ...data, budget: { ...data.budget, months }, filled: filledMonths(months) }
}

function expectedPockets(data: BudgetData, month: string) {
  if (!isAwaited(data, month) || !hasAutoPocket(data.budget)) return
  const { months } = fillPockets(withMonth(data, month, carriedMonth(data, month).entries))
  return new Map(months[month].pockets.map(line => [line.pocket_id, line.amount_cents]))
}

export function pocketRows(data: BudgetData, month: string, later: RepeatRow[]): PocketRow[] {
  const lines = new Map(entriesOf(data, month).pockets.map(line => [line.pocket_id, line]))
  const previous = new Map(entriesOf(data, lastFilled(data, month) ?? '').pockets.map(line => [line.pocket_id, line.amount_cents]))
  const flows = pocketFlows(data.budget, month)
  const bills = pocketBills(data, month, later)
  const needed = neededCents([...bills].flatMap(([pocket_id, rows]) => rows.map(({ share_cents }) => ({ pocket_id, share_cents }))))
  const shortage = bills.size ? shortages(data, month, needed) : undefined
  const expected = expectedPockets(data, month)
  return data.budget.pockets.filter(pocket => isPocketOpen(pocket, month)).map(pocket => {
    const flow = flows.get(pocket.id)!
    const balance_cents = flow.opening_cents + flow.in_cents - flow.out_cents
    const { amount_cents = 0, day, note } = lines.get(pocket.id) ?? {}
    const paid = bills.get(pocket.id)
    const auto = isAutoFilled(pocket, month, data.current)
    const short = auto ? undefined : shortage?.get(pocket.id)
    return {
      ...pocket, ...ownerOf(data, pocket), amount_cents, ...dated(month, day), ...(note && { note }), previous_cents: previous.get(pocket.id) ?? null, ...flow, balance_cents,
      ...(paid && { bills: paid, needed_cents: needed.get(pocket.id), ...(short && { short }) }),
      ...(auto && { auto, ...(expected && { expected_cents: expected.get(pocket.id) ?? 0 }) }),
    }
  })
}
