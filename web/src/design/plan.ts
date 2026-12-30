import type { RouteLocationRaw } from 'vue-router'
import type { BudgetMonth, CostRow, IncomeRow, LedgerLine, Payment, PocketRow, WealthRow } from '../types/budget'
import type { IconId } from '../types'
import { tr } from '../i18n.ts'
import { budgetMoney } from '../utils/budget.ts'
import { lineKey, pocketWarning, type LineKey, type LineKind } from '../utils/budgetAmounts.ts'
import { everyText, isRunning, planEnd, repeatText, type Interval } from '../utils/repeats.ts'

export const planParts = ['income', 'costs', 'pockets', 'wealth'] as const
export type PlanPart = typeof planParts[number]
export const partLabels = { income: 'income', costs: 'costs', pockets: 'pockets', wealth: 'investingAndLoans' } as const

export interface PlanLine {
  key: LineKey
  kind: LineKind
  id: string
  name: string
  owner?: string
  detail?: string
  warning?: string
  type: 'income' | 'costs' | 'pocket' | 'asset' | 'liability'
  icon?: IconId
  color: string
  itemColor?: string
  date: string | null
  cents: number
  previous: number | null
  repeats?: boolean
  every?: Interval
  running?: boolean
  continued?: boolean
  pocket?: string
  payment?: Payment
  note?: string
  earlier?: string
  last?: string
  expected?: boolean
  skipped?: boolean
  fixed?: boolean
  unplanned?: boolean
}

export type Undo = { key: LineKey; month: string }

export function joined(...parts: (string | false | undefined)[]) {
  return parts.filter(Boolean).join(' · ')
}

export function incomeLine(row: IncomeRow): PlanLine {
  const { asset_id, name, owner, icon, color, icon_color, date, note, amount_cents, previous_cents, every, earlier } = row
  return {
    key: lineKey('income', asset_id), kind: 'income', id: asset_id, name, detail: joined(owner, every !== undefined && everyText(every)), type: 'income', icon, color, itemColor: icon_color, date,
    cents: amount_cents, previous: previous_cents, repeats: !!every, every, note, earlier,
  }
}

export function costLine(row: CostRow, month: string): PlanLine {
  const { id, name, owner, icon, category_icon, color, date, payment, note, amount_cents, previous_cents, every, ended, pocket, continued, earlier } = row
  const next = ended ? 0 : every
  return {
    key: lineKey('cost', id), kind: 'cost', id, name, owner, detail: joined(owner, pocket && tr('fromPocket', { name: pocket }), repeatText(row, month)), type: 'costs', icon: icon ?? category_icon, color, date,
    cents: amount_cents, previous: previous_cents, repeats: !!next, every: next, running: isRunning(row), continued, pocket, payment, note, earlier, last: planEnd(row),
  }
}

export function pocketLine(row: PocketRow, color: string, month: string): PlanLine {
  const { id, name, owner, icon, icon_color, note, amount_cents, previous_cents, balance_cents, needed_cents = 0, archived } = row
  return {
    key: lineKey('pocket', id), kind: 'pocket', id, name, owner, type: 'pocket', icon, color, itemColor: icon_color, date: null,
    detail: joined(owner, archived && tr('archived'), tr('nowIs', { amount: budgetMoney(balance_cents) }), amount_cents < needed_cents && tr('billsNeed', { amount: budgetMoney(needed_cents) })),
    warning: pocketWarning(row, month),
    cents: amount_cents, previous: previous_cents, note, fixed: archived,
  }
}

function pocketPayments(ledger: LedgerLine[], id: string) {
  const paid = new Map<string, number>()
  for (const { from, to, amount_cents } of ledger) {
    if (from.kind === 'pocket' && from.label && to.kind === 'wealth' && to.id === id) paid.set(from.label, (paid.get(from.label) ?? 0) + amount_cents)
  }
  return [...paid].map(([name, cents]) => `${budgetMoney(cents)} ${tr('fromPocket', { name })}`)
}

export function wealthLine(row: WealthRow, ledger: LedgerLine[] = []): PlanLine {
  const { asset_id, name, owner, kind, icon, color, icon_color, date, note, amount_cents, previous_cents } = row
  return {
    key: lineKey('wealth', asset_id), kind: 'wealth', id: asset_id, name, detail: joined(owner, ...kind === 'liability' ? pocketPayments(ledger, asset_id) : []), type: kind, icon, color, itemColor: icon_color, date,
    cents: amount_cents, previous: previous_cents, note,
  }
}

export function expectedLines({ income, costs, wealth }: Pick<BudgetMonth, 'income' | 'costs' | 'wealth'>, month: string, ledger?: LedgerLine[]) {
  const expected = (line: PlanLine) => ({ ...line, expected: true })
  return { income: income.map(row => expected(incomeLine(row))), costs: costs.map(row => expected(costLine(row, month))), wealth: wealth.map(row => expected(wealthLine(row, ledger))) }
}

export function linePage({ kind, id }: Pick<PlanLine, 'kind' | 'id'>, month: string, from: 'plan' | 'calendar' | PlanPart = 'plan'): RouteLocationRaw {
  if (kind === 'pocket') return { path: '/pocket', query: { month, item: id, from } }
  if (kind === 'cost') return { path: '/costs', query: { month, item: id, ...(from !== 'plan' && { from }) } }
  return { path: '/data-points', query: { month, asset: id, from } }
}

export function lineBack(key: LineKey, month: string, from: unknown) {
  const part = planParts.find(name => name === from)
  if (part) return { to: { path: '/budget', query: { month, card: part, focus: key } }, label: tr(partLabels[part]) }
  const calendar = from === 'calendar'
  return { to: { path: calendar ? '/calendar' : '/budget', query: { month, focus: key } }, label: tr(calendar ? 'calendar' : 'budget') }
}
