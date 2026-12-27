import type { RouteLocationRaw } from 'vue-router'
import type { BudgetMonth, CostRow, IncomeRow, MonthEdit, Payment, PocketRow, WealthRow } from '../types/budget'
import type { IconId } from '../types'
import { tr } from '../i18n.ts'
import { budgetMoney } from '../utils/budget.ts'
import { lineKey, pocketWarning, type LineKey, type LineKind, type LineScope } from '../utils/budgetAmounts.ts'
import { everyText, isRunning, planEnd, repeatText, type Interval } from '../utils/repeats.ts'

export const planParts = ['income', 'costs', 'pockets', 'wealth'] as const
export type PlanPart = typeof planParts[number]
export const partLabels = { income: 'income', costs: 'costs', pockets: 'pockets', wealth: 'investingAndLoans' } as const

export interface PlanLine {
  key: LineKey
  kind: LineKind
  id: string
  name: string
  detail?: string
  warning?: string
  type: 'income' | 'costs' | 'pocket' | 'asset' | 'liability'
  icon?: IconId
  color: string
  itemColor?: string
  date: string | null
  cents: number
  previous: number | null
  was?: 'lastSetAside'
  repeats?: boolean
  every?: Interval
  running?: boolean
  continued?: boolean
  pocket?: string
  payment?: Payment
  earlier?: string
  last?: string
  expected?: boolean
  skipped?: boolean
  fixed?: boolean
  restore?: (amount_cents: number) => MonthEdit
}

export type Undo = { key: LineKey; month: string; edit: MonthEdit }

export function undoOf({ key, id, cents, restore }: Pick<PlanLine, 'key' | 'id' | 'cents' | 'restore'>, month: string, { skip, later }: LineScope = {}): Undo | undefined {
  const edit = skip ? { costs: [{ id, skip: false }] } : later ? undefined : restore?.(cents)
  return edit && { key, month, edit }
}

function joined(...parts: (string | false | undefined)[]) {
  return parts.filter(Boolean).join(' · ')
}

export function incomeLine(row: IncomeRow): PlanLine {
  const { asset_id, name, owner, icon, color, icon_color, date, day, amount_cents, previous_cents, every, earlier, note } = row
  return {
    key: lineKey('income', asset_id), kind: 'income', id: asset_id, name, detail: joined(owner, every !== undefined && everyText(every)), type: 'income', icon, color, itemColor: icon_color, date,
    cents: amount_cents, previous: previous_cents, repeats: !!every, every, earlier,
    restore: every ? undefined : amount_cents => ({ income: [{ asset_id, amount_cents, day, note, repeat: every === 0 ? { every } : undefined }] }),
  }
}

export function costLine(row: CostRow, month: string): PlanLine {
  const { id, name, category_id, icon, category_icon, color, date, day, property_id, payment, amount_cents, previous_cents, every, ended, pocket_id, pocket, continued, earlier, note } = row
  const next = ended ? 0 : every
  return {
    key: lineKey('cost', id), kind: 'cost', id, name, detail: joined(pocket && tr('fromPocket', { name: pocket }), repeatText(row, month)), type: 'costs', icon: icon ?? category_icon, color, date,
    cents: amount_cents, previous: previous_cents, repeats: !!next, every: next, running: isRunning(row), continued, pocket, payment, earlier, last: planEnd(row),
    restore: next ? undefined : amount_cents => ({ costs: [{ id, name, category_id, amount_cents, day, note, icon, property_id, payment, pocket_id, repeat: next === 0 ? { every: next } : undefined }] }),
  }
}

export function pocketLine(row: PocketRow, color: string, month: string): PlanLine {
  const { id, name, icon, icon_color, amount_cents, previous_cents, balance_cents, needed_cents = 0, archived } = row
  return {
    key: lineKey('pocket', id), kind: 'pocket', id, name, type: 'pocket', icon, color, itemColor: icon_color, date: null,
    detail: joined(archived && tr('archived'), tr('nowIs', { amount: budgetMoney(balance_cents) }), amount_cents < needed_cents && tr('billsNeed', { amount: budgetMoney(needed_cents) })),
    warning: pocketWarning(row, month),
    cents: amount_cents, previous: previous_cents, was: 'lastSetAside', fixed: archived,
  }
}

export function wealthLine(row: WealthRow): PlanLine {
  const { asset_id, name, owner, kind, icon, color, icon_color, date, day, amount_cents, previous_cents, note } = row
  return {
    key: lineKey('wealth', asset_id), kind: 'wealth', id: asset_id, name, detail: owner, type: kind, icon, color, itemColor: icon_color, date,
    cents: amount_cents, previous: previous_cents, restore: amount_cents => ({ wealth: [{ asset_id, amount_cents, day, note }] }),
  }
}

export function expectedLines({ income, costs, wealth }: Pick<BudgetMonth, 'income' | 'costs' | 'wealth'>, month: string) {
  const expected = (line: PlanLine) => ({ ...line, expected: true })
  return { income: income.map(row => expected(incomeLine(row))), costs: costs.map(row => expected(costLine(row, month))), wealth: wealth.map(row => expected(wealthLine(row))) }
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
