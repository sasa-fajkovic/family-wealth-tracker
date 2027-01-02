import type { RouteLocationRaw } from 'vue-router'
import type { BudgetMonth, CostRow, IncomeRow, Payment, PocketPayment, PocketRow, WealthRow } from '../types/budget'
import type { IconId } from '../types'
import { tr } from '../i18n.ts'
import { budgetMoney, currentMonth, monthName, today } from '../utils/budget.ts'
import { monthLabel } from '../utils/format.ts'
import { lineKey, pocketWarning, sumCents, type LineKey, type LineKind } from '../utils/budgetAmounts.ts'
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
  flow?: string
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
  paid?: PocketPayment[]
  note?: string
  earlier?: string
  last?: string
  next?: string
  expected?: boolean
  skipped?: boolean
  fixed?: boolean
  unplanned?: boolean
  closed?: boolean
  auto?: boolean
}

export type Undo = { key: LineKey; month: string }

export function joined(...parts: (string | false | undefined)[]) {
  return parts.filter(Boolean).join(' · ')
}

export function incomeLine(row: IncomeRow): PlanLine {
  const { asset_id, name, owner, icon, color, icon_color, date, note, amount_cents, previous_cents, every, earlier, closed } = row
  return {
    key: lineKey('income', asset_id), kind: 'income', id: asset_id, name, detail: joined(owner, every !== undefined && everyText(every)), type: 'income', icon, color, itemColor: icon_color, date,
    cents: amount_cents, previous: previous_cents, repeats: !!every, every, note, earlier, closed,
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

export function openCostLine(row: CostRow, month: string, next?: string): PlanLine {
  const line = costLine(row, month)
  const { repeats, every = 1, owner, pocket } = line
  return {
    ...line, detail: joined(owner, pocket && tr('fromPocket', { name: pocket }), repeats && everyText(every), next && tr('nextIn', { month: monthName(next) })),
    date: null, unplanned: true, running: false, last: undefined, next,
  }
}

export function closedLine(line: PlanLine): PlanLine {
  return { ...line, closed: true, fixed: true }
}

export function pocketToday({ id, date, amount_cents, balance_cents }: PocketRow, costs: CostRow[], now = today()) {
  const open = costs.filter(row => row.pocket_id === id && row.amount_cents && (!row.date || row.date > now))
  const [coming_cents, toPay_cents] = [date && date > now ? amount_cents : 0, sumCents(open)]
  return { count: open.length, toPay_cents, coming_cents, today_cents: balance_cents + toPay_cents - coming_cents }
}

export function pocketLine(row: PocketRow, color: string, month: string, costs: CostRow[]): PlanLine {
  const { id, name, owner, icon, icon_color, note, amount_cents, opening_cents, in_cents, out_cents, balance_cents, needed_cents = 0, auto, bills = [] } = row
  const amount = (cents: number) => ({ amount: budgetMoney(cents) })
  const named = monthLabel(+month.slice(5), 'long')
  const { count, toPay_cents, coming_cents, today_cents } = pocketToday(row, costs)
  const recurring = () => joined(
    ...month === currentMonth() ? [tr('todayIs', amount(today_cents)), !!coming_cents && tr('inIs', amount(coming_cents)), !!count && tr('toPayIs', { ...amount(toPay_cents), count })]
      : [tr('startIs', amount(opening_cents)), tr('inIs', amount(in_cents)), tr('costsAre', amount(out_cents))],
    tr('endOf', { ...amount(balance_cents), month: named }),
  )
  const flow = auto ? recurring() : joined(
    tr('startIs', amount(opening_cents)), tr('inIs', amount(in_cents)), tr('outIs', amount(out_cents)), tr('nowIs', amount(balance_cents)),
    amount_cents < needed_cents && tr('billsNeed', amount(needed_cents)),
  )
  const due = bills.filter(({ next }) => next === month).length
  return {
    key: lineKey('pocket', id), kind: 'pocket', id, name, owner, type: 'pocket', icon, color, itemColor: icon_color, date: null, auto,
    detail: joined(owner, auto && (bills.length ? tr('billsToMove', { count: bills.length, due, month: named }) : tr('noRecurringCosts'))),
    flow: flow.replace(/([^·]) /g, '$1\u00a0'),
    warning: pocketWarning(row, month),
    cents: amount_cents, previous: null, note, closed: row.closed_at === month,
  }
}

export function wealthLine(row: WealthRow): PlanLine {
  const { asset_id, name, owner, kind, icon, color, icon_color, date, note, amount_cents, previous_cents, paid, closed } = row
  return {
    key: lineKey('wealth', asset_id), kind: 'wealth', id: asset_id, name, detail: owner, type: kind, icon, color, itemColor: icon_color, date,
    cents: amount_cents, previous: previous_cents, note, paid, closed,
  }
}

export function paidFromPockets({ paid = [] }: Pick<PlanLine, 'paid'>) {
  return sumCents(paid)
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
