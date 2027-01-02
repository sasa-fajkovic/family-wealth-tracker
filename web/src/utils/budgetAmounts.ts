import type { BudgetMonth, BudgetTotals, CostRow, MonthEdit, PocketRow } from '../types/budget'
import { tr } from '../i18n.ts'
import { budgetMoney, monthName } from './budget.ts'
import { byName } from './sorting.ts'
import { amountCents } from './typedAmount.ts'

export type LineKind = 'income' | 'cost' | 'pocket' | 'wealth'
export type LineKey = `${LineKind}:${string}`
type Amounts = (key: LineKey) => number | undefined

export function inputCents(amount: string) {
  const cents = amountCents(amount)
  if (!(cents >= 0)) throw new Error(tr(/\d{16}/.test(amount) ? 'amountExceedsTheSupportedRange' : 'enterANonnegativeAmountWithUpToTwo'))
  return cents
}

export function typedCents(amount: string) {
  try {
    return inputCents(amount)
  } catch {
    return undefined
  }
}

export function lineKey(kind: LineKind, id: string): LineKey {
  return `${kind}:${id}`
}

export interface LineScope {
  later?: true
  repeat?: { every: 0 }
  skip?: boolean
  add?: true
}

export function lineEdit(key: LineKey, amount_cents: number | null, scope: LineScope = {}): MonthEdit {
  const [kind, id] = key.split(':')
  if (kind === 'income') return { income: [{ asset_id: id, amount_cents, ...scope }] }
  if (kind === 'cost') return { costs: [scope.skip !== undefined ? { id, skip: scope.skip } : { id, amount_cents, ...scope }] }
  if (kind === 'pocket') return { pockets: [{ pocket_id: id, amount_cents }] }
  return { wealth: [{ asset_id: id, amount_cents }] }
}

export function removalEdit(key: LineKey, amount_cents: number, scope: LineScope) {
  return lineEdit(key, scope.repeat ? amount_cents : null, scope)
}

export function linesEdit(lines: { key: LineKey; cents: number; scope?: LineScope; open?: boolean }[]): MonthEdit {
  const edits = lines.map(({ key, cents, scope, open }) => scope ? removalEdit(key, cents, scope) : lineEdit(key, cents, open ? { add: true } : {}))
  return {
    income: edits.flatMap(({ income = [] }) => income),
    costs: edits.flatMap(({ costs = [] }) => costs),
    pockets: edits.flatMap(({ pockets = [] }) => pockets),
    wealth: edits.flatMap(({ wealth = [] }) => wealth),
  }
}

export function unplannedItems({ open_debts = [], paid_items = [] }: BudgetMonth) {
  return [...open_debts, ...paid_items]
}

export function isOpenCost({ open_costs = [] }: BudgetMonth, key: LineKey) {
  return open_costs.some(row => lineKey('cost', row.id) === key)
}

export function lineRow(month: BudgetMonth, key: LineKey) {
  const { income, costs, open_costs = [], pockets, wealth } = month
  return income.find(row => lineKey('income', row.asset_id) === key)
    ?? [...costs, ...open_costs].find(row => lineKey('cost', row.id) === key)
    ?? pockets.find(row => lineKey('pocket', row.id) === key)
    ?? [...wealth, ...unplannedItems(month)].find(row => lineKey('wealth', row.asset_id) === key)
}

export function lineAmount(month: BudgetMonth, key: LineKey) {
  return lineRow(month, key)?.amount_cents
}

export function noteEdit(month: BudgetMonth, key: LineKey, note: string): MonthEdit {
  const [kind, id] = key.split(':')
  if (kind === 'income') return { income: [{ asset_id: id, note }] }
  if (kind === 'cost') return { costs: [{ id, note, ...(isOpenCost(month, key) && { amount_cents: 0, add: true }) }] }
  const line = { note, ...(!lineAmount(month, key) && { amount_cents: 0 }) }
  return kind === 'pocket' ? { pockets: [{ pocket_id: id, ...line }] } : { wealth: [{ asset_id: id, ...line }] }
}

export function sumCents(rows: { amount_cents: number; skipped?: boolean }[]) {
  return rows.reduce((sum, row) => row.skipped ? sum : sum + row.amount_cents, 0)
}

export function leftState({ income_cents, moved_in_cents, left_cents }: BudgetTotals) {
  if (left_cents < 0) return 'over'
  if (left_cents > 0) return 'rest'
  return income_cents + moved_in_cents ? 'done' : 'none'
}

export function withAmounts(month: BudgetMonth, amounts: Amounts): BudgetMonth {
  const income = month.income.map(row => ({ ...row, amount_cents: amounts(lineKey('income', row.asset_id)) ?? row.amount_cents }))
  const [costs, open_costs] = [month.costs, month.open_costs ?? []].map(rows => rows.map(row => ({ ...row, amount_cents: amounts(lineKey('cost', row.id)) ?? row.amount_cents })))
  const allCosts = [...costs, ...open_costs]
  const [wealth, open_debts, paid_items] = [month.wealth, month.open_debts ?? [], month.paid_items ?? []].map(rows => rows.map(row => ({ ...row, amount_cents: amounts(lineKey('wealth', row.asset_id)) ?? row.amount_cents })))
  const paid = (rows: CostRow[], pocket?: string) => sumCents(rows.filter(row => row.pocket_id === pocket))
  const pockets = month.pockets.map(row => {
    const amount_cents = amounts(lineKey('pocket', row.id)) ?? row.amount_cents
    const change = amount_cents - row.amount_cents
    const bills = paid(allCosts, row.id) - paid(month.costs, row.id)
    const { short, ...pocket } = row
    const missing = short ? short.amount_cents - change + bills : 0
    return {
      ...pocket, amount_cents, in_cents: row.in_cents + change, out_cents: row.out_cents + bills, balance_cents: row.balance_cents + change - bills,
      ...(short && missing > 0 && { short: { ...short, amount_cents: missing } }),
    }
  })
  const { moved_in_cents, moved_out_cents, spent_cents } = month.totals
  const income_cents = sumCents(income)
  const costs_cents = paid(allCosts)
  const pockets_cents = sumCents(pockets)
  const wealth_cents = sumCents([...wealth, ...open_debts, ...paid_items])
  const spent = spent_cents - sumCents(month.costs) + sumCents(allCosts)
  return {
    ...month, income, costs, pockets, wealth, ...(open_costs.length && { open_costs }), ...(open_debts.length && { open_debts }), ...(paid_items.length && { paid_items }),
    totals: {
      income_cents, costs_cents, from_pockets_cents: sumCents(allCosts) - costs_cents, pockets_cents, wealth_cents, moved_in_cents, moved_out_cents,
      left_cents: income_cents - costs_cents - pockets_cents - wealth_cents + moved_in_cents - moved_out_cents,
      spent_cents: spent, kept_cents: income_cents - spent,
    },
  }
}

export function recurringPaid(pockets: PocketRow[], costs: (CostRow & { skipped?: boolean })[]) {
  const payers = new Set(pockets.filter(({ pays_bills }) => pays_bills).map(({ id }) => id))
  return sumCents(costs.filter(({ pocket_id }) => pocket_id && payers.has(pocket_id)))
}

export function fullTotals(month: BudgetMonth): BudgetTotals {
  const { costs_cents, from_pockets_cents, pockets_cents, wealth_cents } = month.totals
  const paid = sumCents([...month.wealth, ...unplannedItems(month)].flatMap(({ paid = [] }) => paid))
  const recurring = recurringPaid(month.pockets, [...month.costs, ...month.open_costs ?? []])
  return {
    ...month.totals, costs_cents: costs_cents + from_pockets_cents, pockets_cents: pockets_cents - recurring, wealth_cents: wealth_cents + paid,
    from_pockets_cents: from_pockets_cents + paid - recurring,
  }
}

export function pocketWarning({ short }: Pick<PocketRow, 'short'>, month: string) {
  if (!short) return
  const amount = budgetMoney(short.amount_cents)
  return short.month === month ? tr('addNow', { amount }) : tr('addByMonth', { amount, month: monthName(short.month) })
}

export function costGroups<T extends { category_id: string; category: string; color: string; amount_cents: number; skipped?: boolean }>(costs: T[]) {
  const groups = new Map<string, { id: string; name: string; color: string; rows: T[] }>()
  for (const row of costs) {
    const group = groups.get(row.category_id)
    if (group) group.rows.push(row)
    else groups.set(row.category_id, { id: row.category_id, name: row.category, color: row.color, rows: [row] })
  }
  return byName([...groups.values()]).map(group => ({ ...group, total: sumCents(group.rows) }))
}
