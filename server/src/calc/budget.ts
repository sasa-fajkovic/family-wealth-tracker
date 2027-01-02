import type {
  BudgetMonth, BudgetOverview, BudgetTotals, CostRow, IncomeRow, LedgerEnd, LedgerLine, MonthSummary, PocketHistory, PocketPayment, WealthRow,
} from '../../../contracts/budget.js'
import { costsOf, type Movement } from '../models/budget.js'
import { isActiveInMonth } from '../shared/household.js'
import { contentOf, dated, emptyMonth, entriesOf, itemOwner, lastFilled, ownerOf, pocketName, type BudgetData, type MonthContent, type SavedBudget } from './budgetData.js'
import { pocketRows } from './pockets.js'
import { carriedMonth, closedCosts, costMonths, earlierMonth, endsRun, hasBegun, incomeMonths, isAwaited, laterRows, monthlyIncome, nextChange, openCosts } from './repeats.js'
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
      ...(asset.closed_at === month && { closed: true }), ...(repeat && { every: repeat.every }), ...(continued.has(asset_id) && { continued: true }), ...earlierMonth(data, repeat, month, incomeMonths(data, asset_id)),
    }
  })
}

function costRows(data: BudgetData, month: string, { entries }: Pick<MonthContent, 'entries'> = contentOf(data, month)): CostRow[] {
  const previous = new Map(costsOf(entriesOf(data, lastFilled(data, month) ?? '')).map(line => [line.id, line.amount_cents]))
  const continued = new Set(data.filled.filter(key => key > month).flatMap(key => costsOf(entriesOf(data, key)).map(line => line.id)))
  const repeats = new Map(data.budget.repeats?.costs.map(repeat => [repeat.id, repeat]))
  return entries.costs.map(line => {
    const category = data.categories.get(line.category_id)!
    return {
      ...line, ...ownerOf(data, line), category: category.name, color: category.color, ...(category.icon && { category_icon: category.icon }),
      ...pocketName(data, line.pocket_id), previous_cents: previous.get(line.id) ?? null, ...dated(month, line.day),
      ...((line.every || endsRun(data, line, month)) && !repeats.has(line.id) && { ended: true }), ...(continued.has(line.id) && { continued: true }), ...earlierMonth(data, repeats.get(line.id), month, costMonths(data, line.id)),
      ...nextChange(data, line, month),
    }
  })
}

function pocketPayments(data: BudgetData, month: string) {
  const paid = new Map<string, PocketPayment[]>()
  for (const { id, date, from, to, amount_cents, note } of data.moves.get(month) ?? []) {
    if (from.kind !== 'pocket' || to.kind !== 'wealth' || !to.id) continue
    paid.set(to.id, [...paid.get(to.id) ?? [], { id, date, pocket_id: from.id, ...pocketName(data, from.id)!, amount_cents, note }])
  }
  for (const rows of paid.values()) rows.sort((a, b) => a.date.localeCompare(b.date))
  return paid
}

function wealthAmounts(data: BudgetData, month: string) {
  const amounts = new Map(entriesOf(data, month).wealth.map(line => [line.asset_id, line.amount_cents]))
  for (const [id, rows] of pocketPayments(data, month)) amounts.set(id, (amounts.get(id) ?? 0) + sum(rows.map(row => row.amount_cents)))
  return amounts
}

function wealthRows(data: BudgetData, month: string, { entries }: Pick<MonthContent, 'entries'> = contentOf(data, month)): WealthRow[] {
  const previous = wealthAmounts(data, lastFilled(data, month) ?? '')
  const payments = pocketPayments(data, month)
  return entries.wealth.map(line => {
    const { asset, category, owner, style } = data.items.get(line.asset_id)!
    const paid = payments.get(asset.id)
    return {
      ...line, name: asset.name, owner, kind: category.type === 'liability' ? 'liability' : 'asset', ...style,
      previous_cents: previous.get(line.asset_id) ?? null, ...dated(month, line.day), ...(paid && { paid }), ...(asset.closed_at === month && { closed: true }),
    }
  })
}

function unplannedItems(data: BudgetData, month: string) {
  const planned = new Set(entriesOf(data, month).wealth.map(line => line.asset_id))
  const paid = pocketPayments(data, month)
  const items = [...data.items.values()].filter(({ asset }) => !planned.has(asset.id))
  const open = items.filter(({ asset, category }) => {
    const [first] = data.observations.history(asset.id)
    return category.type === 'liability' && first && first.year_month <= month && isActiveInMonth(asset, month)
  })
  const rows = (some: typeof items) => wealthRows(data, month, { entries: { ...emptyMonth, wealth: some.map(({ asset }) => ({ asset_id: asset.id, amount_cents: 0 })) } })
  const open_debts = rows(open)
  const paid_items = rows(items.filter(item => !open.includes(item) && paid.has(item.asset.id)))
  return { ...(open_debts.length && { open_debts }), ...(paid_items.length && { paid_items }) }
}

function closedRows(data: BudgetData, month: string, listed: Pick<BudgetMonth, 'income' | 'wealth'>) {
  const shown = new Set([...listed.income, ...listed.wealth].map(row => row.asset_id))
  const closing = [...data.items.values()].filter(({ asset }) => asset.closed_at === month && !shown.has(asset.id))
  const sources = closing.filter(({ asset, category }) => category.type === 'cash-inflow' && incomeMonths(data, asset.id).some(key => key < month))
  const items = closing.filter(({ asset, category }) => category.type === 'asset' && data.filled.some(key => key < month && wealthAmounts(data, key).has(asset.id)))
  const income = incomeRows(data, month, { entries: emptyMonth, income: new Map(sources.map(({ asset }) => [asset.id, 0])) })
  const costs = costRows(data, month, { entries: { ...emptyMonth, costs: closedCosts(data, month).map(({ line }) => line) } })
  const wealth = wealthRows(data, month, { entries: { ...emptyMonth, wealth: items.map(({ asset }) => ({ asset_id: asset.id, amount_cents: 0 })) } })
  const closed = { ...(income.length && { income }), ...(costs.length && { costs }), ...(wealth.length && { wealth }) }
  return Object.keys(closed).length ? { closed } : undefined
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
  const { id, name, owner, category, pocket_id, pocket } = row
  return planLine(`cost:${id}:${month}`, row,
    { to: { kind: 'cost', id, label: name, ...(owner && { owner }), category }, ...(pocket_id && { from: { kind: 'pocket', id: pocket_id, label: pocket } }) })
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

export function budgetMonth(data: SavedBudget, month: string): BudgetMonth {
  const { copied_from, skipped = [] } = entriesOf(data, month)
  const copy_from = lastFilled(data, month) ?? data.filled.find(other => other > month)
  const later = laterRows(data, month)
  const rows = {
    income: incomeRows(data, month), costs: costRows(data, month),
    pockets: pocketRows(data, month, later.costs), wealth: wealthRows(data, month),
  }
  const awaited = isAwaited(data, month) ? expectedContent(data, month) : undefined
  const left = awaited ? awaited.entries.skipped ?? [] : skipped
  const open_costs = costRows(data, month, { entries: { ...emptyMonth, costs: openCosts(data, month) } })
  const expected = awaited && { income: incomeRows(data, month, awaited), costs: costRows(data, month, awaited), wealth: wealthRows(data, month, awaited) }
  const unplanned = unplannedItems(data, month)
  const { open_debts = [], paid_items = [] } = unplanned
  return {
    revision: data.revision, month, filled: data.filled.includes(month), ...(copied_from && { copied_from, uncopied_moves_cents: uncopiedMoves(data, copied_from) }), ...(copy_from && { copy_from }),
    filled_months: data.filled, unbalanced_months: unbalanced(data), totals: monthTotals(data, month), ...rows, ...unplanned, ledger: monthLedger(data, month, rows),
    ...(left.length && { skipped: costRows(data, month, { entries: { ...entriesOf(data, month), costs: left } }) }),
    ...(open_costs.length && { open_costs }), later, monthly_income: monthlyIncome(data), ...(expected && { expected }),
    ...closedRows(data, month, { income: [...rows.income, ...expected?.income ?? []], wealth: [...rows.wealth, ...expected?.wealth ?? [], ...open_debts, ...paid_items] }),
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

export function payments(data: BudgetData, month: string) {
  return [
    ...incomeRows(data, month).map(({ asset_id, name, category, date, amount_cents }) => ({ id: `income:${asset_id}:${month}`, kind: 'income' as const, label: name, category, date, amount_cents })),
    ...costRows(data, month).map(({ id, name, category, date, amount_cents }) => ({ id: `cost:${id}:${month}`, kind: 'cost' as const, label: name, category, date, amount_cents })),
    ...wealthRows(data, month).map(({ asset_id, name, date, amount_cents }) => ({ id: `wealth:${asset_id}:${month}`, kind: 'wealth' as const, label: name, category: data.items.get(asset_id)!.category.name, date, amount_cents })),
  ]
}

function expectedContent(data: BudgetData, month: string): MonthContent {
  const { entries, income } = carriedMonth(data, month)
  const recorded = data.income.get(month)
  return { entries, income: new Map([...income].filter(([id]) => !recorded?.has(id))) }
}

export function budgetOverview(data: SavedBudget, month: string): BudgetOverview {
  const months = Array.from({ length: 12 }, (_, i) => adjacentMonth(month, i - 11)).filter(key => key !== undefined)
  return { month: budgetMonth(data, month), history: months.map(key => summarize(data, key)) }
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
  return { pocket: { ...pocket, ...ownerOf(data, pocket) }, lines: history.reverse() }
}
