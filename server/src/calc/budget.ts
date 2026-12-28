import type {
  BudgetMonth, BudgetOverview, BudgetTotals, CostRow, IncomeRow, LedgerEnd, LedgerLine, MonthSummary, Payment, PocketHistory, UpcomingRow, WealthRow,
} from '../../../contracts/budget.js'
import { costsOf, type Movement } from '../models/budget.js'
import { contentOf, dated, entriesOf, itemOwner, lastFilled, pocketName, type BudgetData, type MonthContent } from './budgetData.js'
import { pocketRows } from './pockets.js'
import { carriedMonth, costMonths, earlierMonth, hasBegun, incomeMonths, isAwaited, laterRows, monthlyIncome, nextChange } from './repeats.js'
import { adjacentMonth } from './utils.js'

function incomeRows(data: BudgetData, month: string, { entries, income } = contentOf(data, month)): IncomeRow[] {
  const days = new Map(Object.entries(entries.income_days ?? {}))
  const repeats = new Map(data.budget.repeats?.income.filter(repeat => hasBegun(repeat, month)).map(repeat => [repeat.asset_id, repeat]))
  const previous = data.income.get(adjacentMonth(month, -1) ?? '')
  const continued = new Set([...data.income].flatMap(([key, amounts]) => key > month ? [...amounts.keys()] : []))
  return [...income].map(([asset_id, amount_cents]) => {
    const { asset, category, owner, style } = data.items.get(asset_id)!
    const repeat = repeats.get(asset_id)
    const note = entries.income_notes?.[asset_id]
    return {
      asset_id, name: asset.name, owner_id: asset.person_id, owner, category_id: category.id, category: category.name, ...style,
      amount_cents, previous_cents: previous?.get(asset_id) ?? null, ...dated(month, days.get(asset_id)), ...(note && { note }),
      ...(repeat && { every: repeat.every }), ...(continued.has(asset_id) && { continued: true }), ...earlierMonth(data, repeat, month, incomeMonths(data, asset_id)),
    }
  })
}

function costRows(data: BudgetData, month: string, { entries }: Pick<MonthContent, 'entries'> = contentOf(data, month)): CostRow[] {
  const previous = new Map(costsOf(entriesOf(data, lastFilled(data, month) ?? '')).map(line => [line.id, line.amount_cents]))
  const inMonths = (months: string[]) => new Set(months.flatMap(key => costsOf(entriesOf(data, key)).map(line => line.id)))
  const begun = inMonths(data.filled.filter(key => key < month))
  const continued = inMonths(data.filled.filter(key => key > month))
  const repeats = new Map(data.budget.repeats?.costs.map(repeat => [repeat.id, repeat]))
  return entries.costs.map(line => {
    const category = data.categories.get(line.category_id)!
    return {
      ...line, category: category.name, color: category.color, ...(category.icon && { category_icon: category.icon }),
      ...pocketName(data, line.pocket_id), previous_cents: previous.get(line.id) ?? null, ...dated(month, line.day),
      ...((line.every || (line.every === 0 && begun.has(line.id) && !continued.has(line.id))) && !repeats.has(line.id) && { ended: true }), ...(continued.has(line.id) && { continued: true }), ...earlierMonth(data, repeats.get(line.id), month, costMonths(data, line.id)),
      ...nextChange(data, line, month),
    }
  })
}

function wealthRows(data: BudgetData, month: string, { entries } = contentOf(data, month)): WealthRow[] {
  const previous = new Map(entriesOf(data, lastFilled(data, month) ?? '').wealth.map(line => [line.asset_id, line.amount_cents]))
  return entries.wealth.map(line => {
    const { asset, category, owner, style } = data.items.get(line.asset_id)!
    return {
      ...line, name: asset.name, owner, kind: category.type === 'liability' ? 'liability' : 'asset', ...style,
      previous_cents: previous.get(line.asset_id) ?? null, ...dated(month, line.day),
    }
  })
}

function moveEnd(data: BudgetData, end: Movement['from'] | Movement['to']): LedgerEnd {
  const { categories, items, budget } = data
  if (end.kind === 'pocket') return { ...end, label: budget.pockets.find(p => p.id === end.id)?.name }
  if (end.kind === 'wealth' && end.id) {
    const { asset, category } = items.get(end.id)!
    return { ...end, label: asset.name, ...itemOwner(data, end.id), category: category.name }
  }
  if (end.kind === 'spent' && end.category_id) return { kind: 'spent', id: end.category_id, category: categories.get(end.category_id)?.name }
  return { kind: end.kind }
}

function moveLine(data: BudgetData, { id, date, from, to, amount_cents, note, booked_at }: Movement): LedgerLine {
  return { id, source: 'move', date, from: moveEnd(data, from), to: moveEnd(data, to), amount_cents, note, ...(booked_at && { booked: true }) }
}

type Planned = Pick<CostRow, 'date' | 'amount_cents' | 'note'>

function planLine(id: string, { date, amount_cents, note = '' }: Planned, end: Pick<LedgerLine, 'from'> | Pick<LedgerLine, 'to'>): LedgerLine {
  return { id, source: 'plan', date, from: { kind: 'available' }, to: { kind: 'available' }, ...end, amount_cents, note }
}

function costLine(month: string, row: CostRow) {
  const { id, name, category, pocket_id, pocket } = row
  return planLine(`cost:${id}:${month}`, row,
    { to: { kind: 'cost', id, label: name, category }, ...(pocket_id && { from: { kind: 'pocket', id: pocket_id, label: pocket } }) })
}

function pocketLine(month: string, row: Planned & { id: string; name: string }) {
  return planLine(`pocket:${row.id}:${month}`, row, { to: { kind: 'pocket', id: row.id, label: row.name } })
}

function monthLedger(data: BudgetData, month: string, { income, costs, pockets, wealth }: Pick<BudgetMonth, 'income' | 'costs' | 'pockets' | 'wealth'>) {
  const lines = [
    ...income.map(row => planLine(`income:${row.asset_id}:${month}`, row,
      { from: { kind: 'income', id: row.asset_id, label: row.name, ...itemOwner(data, row.asset_id), category: row.category } })),
    ...costs.map(row => costLine(month, row)),
    ...pockets.filter(row => row.amount_cents).map(row => pocketLine(month, row)),
    ...wealth.map(row => planLine(`wealth:${row.asset_id}:${month}`, row,
      { to: { kind: 'wealth', id: row.asset_id, label: row.name, ...itemOwner(data, row.asset_id), category: data.items.get(row.asset_id)!.category.name } })),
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
  const costs_cents = sum(costs.map(line => line.pocket_id ? 0 : line.amount_cents))
  const from_pockets_cents = sum(costs.map(line => line.pocket_id ? line.amount_cents : 0))
  const pockets_cents = sum(pockets.map(line => line.amount_cents))
  const wealth_cents = sum(wealth.map(line => line.amount_cents))
  const moved_in_cents = moved(moves.filter(move => move.to.kind === 'available'))
  const moved_out_cents = moved(moves.filter(move => move.from.kind === 'available'))
  const spent_cents = costs_cents + from_pockets_cents + moved(moves.filter(move => move.to.kind === 'spent'))
  return {
    income_cents, costs_cents, from_pockets_cents, pockets_cents, wealth_cents, moved_in_cents, moved_out_cents,
    left_cents: income_cents - costs_cents - pockets_cents - wealth_cents + moved_in_cents - moved_out_cents,
    spent_cents, kept_cents: income_cents - spent_cents,
  }
}

function uncopiedMoves(data: BudgetData, from: string) {
  const { moved_in_cents, moved_out_cents } = monthTotals(data, from)
  return moved_out_cents - moved_in_cents
}

function unbalanced(data: BudgetData) {
  return data.filled.map(month => ({ month, left_cents: monthTotals(data, month).left_cents })).filter(({ left_cents }) => left_cents)
}

export function budgetMonth(data: BudgetData, month: string): BudgetMonth {
  const { copied_from, skipped = [] } = entriesOf(data, month)
  const copy_from = lastFilled(data, month) ?? data.filled.find(other => other > month)
  const later = laterRows(data, month)
  const rows = {
    income: incomeRows(data, month), costs: costRows(data, month),
    pockets: pocketRows(data, month, later.costs), wealth: wealthRows(data, month),
  }
  const awaited = isAwaited(data, month) ? expectedContent(data, month) : undefined
  const left = awaited ? awaited.entries.skipped ?? [] : skipped
  return {
    revision: data.revision, month, filled: data.filled.includes(month), ...(copied_from && { copied_from, uncopied_moves_cents: uncopiedMoves(data, copied_from) }), ...(copy_from && { copy_from }),
    filled_months: data.filled, unbalanced_months: unbalanced(data), totals: monthTotals(data, month), ...rows, ledger: monthLedger(data, month, rows),
    ...(left.length && { skipped: costRows(data, month, { entries: { ...entriesOf(data, month), costs: left } }) }),
    later, monthly_income: monthlyIncome(data), ...(awaited && { expected: { income: incomeRows(data, month, awaited), costs: costRows(data, month, awaited), wealth: wealthRows(data, month, awaited) } }),
  }
}

function summarize(data: BudgetData, month: string): MonthSummary {
  const amounts = new Map<string, number>()
  for (const { category_id, amount_cents, pocket_id } of entriesOf(data, month).costs) {
    if (pocket_id) continue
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

export function payments(data: BudgetData, month: string, content = contentOf(data, month)) {
  const key = (kind: UpcomingRow['kind'], item_id: string, every?: number, payment?: Payment) =>
    ({ id: `${kind}:${item_id}:${month}`, kind, item_id, repeats: !!every, ...(payment && { payment }) })
  return [
    ...incomeRows(data, month, content).map(({ asset_id, every, name, category, owner, date, day, amount_cents, color, icon }) =>
      ({ ...key('income', asset_id, every), label: name, category, detail: owner, date, day, amount_cents, color, icon })),
    ...costRows(data, month, content).map(({ id, every, name, category, date, day, amount_cents, color, icon, category_icon, payment }) =>
      ({ ...key('cost', id, every, payment), label: name, category, detail: category, date, day, amount_cents, color, icon: icon ?? category_icon })),
    ...wealthRows(data, month, content).map(({ asset_id, name, owner, date, day, amount_cents, color, icon }) =>
      ({ ...key('wealth', asset_id), label: name, category: data.items.get(asset_id)!.category.name, detail: owner, date, day, amount_cents, color, icon })),
  ]
}

function expectedContent(data: BudgetData, month: string): MonthContent {
  const { entries, income } = carriedMonth(data, month)
  const recorded = data.income.get(month)
  return { entries, income: new Map([...income].filter(([id]) => !recorded?.has(id))) }
}

function upcoming(data: BudgetData, month: string): UpcomingRow[] {
  return [...payments(data, month), ...isAwaited(data, month) ? payments(data, month, expectedContent(data, month)) : []]
    .flatMap(({ id, kind, label, detail, date, amount_cents, icon, payment }) => date ? [{ id, kind, label, detail, date, amount_cents, icon, ...(payment && { payment }) }] : [])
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
    const content = contentOf(data, month)
    const line = content.entries.pockets.find(line => line.pocket_id === id)
    if (line?.amount_cents) lines.push({ ...pocketLine(month, { ...pocket, ...line, ...dated(month, line.day) }), month, delta_cents: line.amount_cents })
    const costs = content.entries.costs.filter(cost => cost.pocket_id === id && cost.amount_cents)
    for (const row of costRows(data, month, { ...content, entries: { ...content.entries, costs } })) {
      lines.push({ ...costLine(month, row), month, delta_cents: -row.amount_cents })
    }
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
