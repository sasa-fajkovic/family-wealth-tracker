import type { BudgetMonth, BudgetTotals, CostRow, MonthEdit, PocketRow } from '../types/budget'
import { tr } from '../i18n.ts'
import { budgetMoney, monthName } from './budget.ts'

export type LineKind = 'income' | 'cost' | 'pocket' | 'wealth'
export type LineKey = `${LineKind}:${string}`
type Amounts = (key: LineKey) => number | undefined

export function inputCents(amount: string) {
  const text = amount.trim()
  const plain = /^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(text) ? text.replace(/\./g, '') : text
  const match = /^(\d+)(?:[.,](\d{1,2})?)?$/.exec(plain)
  if (!match) throw new Error(tr('enterANonnegativeAmountWithUpToTwo'))
  const cents = Number(match[1] + (match[2] ?? '').padEnd(2, '0'))
  if (!Number.isSafeInteger(cents)) throw new Error(tr('amountExceedsTheSupportedRange'))
  return cents
}

export function typedCents(amount: string) {
  try {
    return amount.trim() ? inputCents(amount) : 0
  } catch {
    return undefined
  }
}

export function lineKey(kind: LineKind, id: string): LineKey {
  return `${kind}:${id}`
}

export function lineEdit(key: LineKey, amount_cents: number | null, scope: { later?: true } = {}): MonthEdit {
  const [kind, id] = key.split(':')
  if (kind === 'income') return { income: [{ asset_id: id, amount_cents, ...scope }] }
  if (kind === 'cost') return { costs: [{ id, amount_cents, ...scope }] }
  if (kind === 'pocket') return { pockets: [{ pocket_id: id, amount_cents }] }
  return { wealth: [{ asset_id: id, amount_cents }] }
}

export function lineAmount({ income, costs, pockets, wealth }: BudgetMonth, key: LineKey) {
  return income.find(row => lineKey('income', row.asset_id) === key)?.amount_cents
    ?? costs.find(row => lineKey('cost', row.id) === key)?.amount_cents
    ?? pockets.find(row => lineKey('pocket', row.id) === key)?.amount_cents
    ?? wealth.find(row => lineKey('wealth', row.asset_id) === key)?.amount_cents
}

export function sumCents(rows: { amount_cents: number }[]) {
  return rows.reduce((sum, row) => sum + row.amount_cents, 0)
}

export function leftState({ income_cents, moved_in_cents, left_cents }: BudgetTotals) {
  if (left_cents < 0) return 'over'
  if (left_cents > 0) return 'rest'
  return income_cents + moved_in_cents ? 'done' : 'none'
}

export function withAmounts(month: BudgetMonth, amounts: Amounts): BudgetMonth {
  const income = month.income.map(row => ({ ...row, amount_cents: amounts(lineKey('income', row.asset_id)) ?? row.amount_cents }))
  const costs = month.costs.map(row => ({ ...row, amount_cents: amounts(lineKey('cost', row.id)) ?? row.amount_cents }))
  const wealth = month.wealth.map(row => ({ ...row, amount_cents: amounts(lineKey('wealth', row.asset_id)) ?? row.amount_cents }))
  const paid = (rows: CostRow[], pocket?: string) => sumCents(rows.filter(row => row.pocket_id === pocket))
  const pockets = month.pockets.map(row => {
    const amount_cents = amounts(lineKey('pocket', row.id)) ?? row.amount_cents
    const change = amount_cents - row.amount_cents
    const bills = paid(costs, row.id) - paid(month.costs, row.id)
    return { ...row, amount_cents, in_cents: row.in_cents + change, out_cents: row.out_cents + bills, balance_cents: row.balance_cents + change - bills }
  })
  const { moved_in_cents, moved_out_cents, spent_cents } = month.totals
  const income_cents = sumCents(income)
  const costs_cents = paid(costs)
  const pockets_cents = sumCents(pockets)
  const wealth_cents = sumCents(wealth)
  const spent = spent_cents - sumCents(month.costs) + sumCents(costs)
  return {
    ...month, income, costs, pockets, wealth,
    totals: {
      income_cents, costs_cents, from_pockets_cents: sumCents(costs) - costs_cents, pockets_cents, wealth_cents, moved_in_cents, moved_out_cents,
      left_cents: income_cents - costs_cents - pockets_cents - wealth_cents + moved_in_cents - moved_out_cents,
      spent_cents: spent, kept_cents: income_cents - spent,
    },
  }
}

export function pocketWarning({ short }: Pick<PocketRow, 'short'>, month: string) {
  if (!short) return
  const amount = budgetMoney(short.amount_cents)
  return short.month === month ? tr('addNow', { amount }) : tr('addByMonth', { amount, month: monthName(short.month) })
}

export function costGroups<T extends { category_id: string; category: string; color: string; amount_cents: number }>(costs: T[]) {
  const groups = new Map<string, { id: string; name: string; color: string; rows: T[] }>()
  for (const row of costs) {
    const group = groups.get(row.category_id)
    if (group) group.rows.push(row)
    else groups.set(row.category_id, { id: row.category_id, name: row.category, color: row.color, rows: [row] })
  }
  return [...groups.values()].map(group => ({ ...group, total: sumCents(group.rows) }))
}

export function pocketPlaces<T extends { kept_in?: string; balance_cents: number }>(pockets: T[]) {
  const places = new Map<string, T[]>()
  for (const row of pockets) places.set(row.kept_in ?? '', [...places.get(row.kept_in ?? '') ?? [], row])
  return [...places]
    .sort(([a], [b]) => Number(!a) - Number(!b) || a.localeCompare(b))
    .map(([name, rows]) => ({ name, rows, total: rows.reduce((sum, row) => sum + row.balance_cents, 0) }))
}
