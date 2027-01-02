import type { BudgetMonth, CostLine, RepeatRow } from '../../../contracts/budget.js'
import { costsOf } from '../models/budget.js'
import { acceptsMonthlyEntry, isPocketOpen } from '../shared/household.js'
import { contentOf, entriesOf, lastFilled, ownerOf, pocketName, type BudgetData, type MonthContent } from './budgetData.js'
import { adjacentMonth, monthIndex } from './utils.js'

type Schedule = { every: number; first?: string; since?: string }
type Repeat = Schedule & { id?: string }
export type ScheduledLine = CostLine & { first?: string; since?: string }

export function isDue({ every, first }: Schedule, month: string) {
  const distance = first ? monthIndex(month) - monthIndex(first) : -1
  return distance >= 0 && distance % every === 0
}

export function hasBegun({ since = '' }: Schedule, month: string) {
  return month >= since
}

export function endsRun({ filled, budget }: Pick<BudgetData, 'filled' | 'budget'>, { id, every }: CostLine, month: string) {
  const before = filled.filter(key => key < month)
  const lineIn = (key: string) => costsOf(budget.months[key]).find(line => line.id === id)
  const last = before.filter(lineIn).at(-1)
  if (every !== 0 || !last) return false
  const run = { every: lineIn(last)!.every ?? 1, first: last }
  return isDue(run, month) && !before.some(key => key > last && isDue(run, key))
}

export function isAwaited({ filled, current }: Pick<BudgetData, 'filled' | 'current'>, month: string) {
  return month >= current && !filled.includes(month)
}

function skippedCosts(data: BudgetData, month: string) {
  return entriesOf(data, month).skipped ?? []
}

function skippedMonths(data: BudgetData, id?: string) {
  return Object.keys(data.budget.months).filter(month => skippedCosts(data, month).some(line => line.id === id))
}

function withoutNote<T extends { note?: string }>({ note: _note, ...line }: T) {
  return line
}

function changesOf({ budget }: BudgetData, id: string) {
  return (budget.changes ?? []).filter(change => change.id === id).sort((a, b) => a.from.localeCompare(b.from))
}

function withChange<T extends CostLine>(data: BudgetData, line: T, from: string, month: string): T[] {
  const changes = changesOf(data, line.id).filter(change => change.from > from && change.from <= month)
  if (changes.some(change => change.amount_cents === null)) return []
  return [{ ...line, amount_cents: changes.at(-1)?.amount_cents ?? line.amount_cents }]
}

export function nextChange(data: BudgetData, { id, every, amount_cents }: CostLine, month: string) {
  if (every !== undefined || data.budget.repeats?.costs.some(repeat => repeat.id === id)) return
  const filled = data.filled.find(key => key > month) ?? '9999-99'
  const change = changesOf(data, id).find(change => change.from > month && change.from < filled && change.amount_cents !== amount_cents)
  return change && { next_change: { from: change.from, amount_cents: change.amount_cents } }
}

export function carriedMonth(data: BudgetData, month: string, from = lastFilled(data, month) ?? ''): MonthContent {
  const { entries, income } = contentOf(data, from)
  const repeats = data.budget.repeats ?? { costs: [], income: [] }
  const open = (id: string) => acceptsMonthlyEntry(data.items.get(id)!.asset, month)
  const pockets = new Set(data.budget.pockets.filter(pocket => isPocketOpen(pocket, month)).map(pocket => pocket.id))
  const replaces = (repeat: Schedule) => hasBegun(repeat, month) || isDue(repeat, month)
  const repeated = new Set(repeats.costs.filter(replaces).map(repeat => repeat.id))
  const planned = new Set(repeats.income.filter(replaces).map(repeat => repeat.asset_id))
  const left = new Set(skippedCosts(data, month).map(line => line.id))
  const costs = [
    ...costsOf(entries).filter(line => line.every === undefined && !repeated.has(line.id)).flatMap(line => withChange(data, withoutNote(line), from, month)),
    ...repeats.costs.filter(repeat => isDue(repeat, month)).map(({ first: _first, since: _since, ...line }) => line),
  ].map(({ pocket_id, ...line }) => ({ ...line, ...(pocket_id && pockets.has(pocket_id) && { pocket_id }) }))
  const skipped = costs.filter(line => left.has(line.id))
  const due = repeats.income.filter(repeat => isDue(repeat, month) && open(repeat.asset_id))
  const monthly = (id: string) => open(id) && !planned.has(id)
  return {
    entries: {
      costs: costs.filter(line => !left.has(line.id)), ...(skipped.length && { skipped }), pockets: entries.pockets.filter(line => pockets.has(line.pocket_id)).map(withoutNote),
      wealth: entries.wealth.filter(line => open(line.asset_id)).map(withoutNote),
      income_days: Object.fromEntries([
        ...Object.entries(entries.income_days ?? {}).filter(([id]) => monthly(id)), ...due.flatMap(({ asset_id, day }) => day ? [[asset_id, day] as const] : []),
      ]),
    },
    income: new Map([...[...income].filter(([id]) => monthly(id)), ...due.map(({ asset_id, amount_cents = 0 }) => [asset_id, amount_cents] as const)]),
  }
}

function costHistory({ budget: { months, repeats } }: BudgetData) {
  const lines = new Map<string, { month: string; line: CostLine }[]>(repeats?.costs.map(({ id }) => [id, []]))
  for (const month of Object.keys(months).sort()) for (const line of costsOf(months[month])) lines.set(line.id, [...lines.get(line.id) ?? [], { month, line }])
  return lines
}

function listedCosts(data: BudgetData, month: string) {
  return new Set([entriesOf(data, month), ...isAwaited(data, month) ? [carriedMonth(data, month).entries] : []].flatMap(costsOf).map(line => line.id))
}

function emptyLine({ budget }: BudgetData, { note: _note, pocket_id, ...line }: CostLine, month: string): CostLine {
  const pocket = budget.pockets.find(({ id }) => id === pocket_id)
  return { ...line, amount_cents: 0, ...(pocket && isPocketOpen(pocket, month) && { pocket_id }) }
}

export function openCosts(data: BudgetData, month: string): CostLine[] {
  const repeats = new Map(data.budget.repeats?.costs.map(repeat => [repeat.id, repeat]))
  const listed = listedCosts(data, month)
  return [...costHistory(data)].flatMap(([id, all]) => {
    const last = all.filter(({ month: key }) => key <= month).at(-1)
    const continued = all.at(-1)?.month !== last?.month
    const repeat = repeats.get(id)
    const ends = changesOf(data, id).filter(change => change.amount_cents === null && last && change.from > last.month)
    const runs = () => {
      if (repeat && month >= data.current) return true
      if (!last || ends.some(change => change.from <= month)) return false
      if (repeat) return true
      return last.line.every === 0 ? !endsRun(data, last.line, last.month) : continued || ends.length > 0
    }
    if (listed.has(id) || !runs()) return []
    const { first: _first, since: _since, ...line }: ScheduledLine = repeat && !continued ? repeat : last?.line ?? repeat!
    const every = repeat && hasBegun(repeat, month) ? repeat.every : line.every
    return [{ ...emptyLine(data, line, month), ...(every !== undefined && { every }) }]
  })
}

export function closedCosts(data: BudgetData, month: string) {
  const listed = new Set([...listedCosts(data, month), ...openCosts(data, month).map(line => line.id)])
  return [...costHistory(data)].flatMap(([id, all]) => {
    const before = all.filter(({ month: key }) => key < month)
    const last = before.at(-1)
    const regular = before.filter(({ line }) => line.every !== 0).at(-1)
    const end = changesOf(data, id).find(change => change.amount_cents === null && last && change.from > last.month)
    if (!last || !(regular || end) || listed.has(id)) return []
    const carried = last.line.every === undefined && !end
    const shown = (key: string) => data.filled.includes(key) || (!carried && key >= data.current)
    let first = end?.from ?? adjacentMonth(last.month, 1)
    while (first && first < month && !shown(first)) first = adjacentMonth(first, 1)
    if (first !== month || !shown(month)) return []
    const { every: _every, ...line } = last.line
    const every = regular ? regular.line.every : 0
    return [{ last, regular, line: { ...emptyLine(data, line, month), ...(every !== undefined && { every }) } }]
  })
}

export function plannedMonth(data: BudgetData, month: string) {
  return data.filled.includes(month) ? contentOf(data, month) : carriedMonth(data, month)
}

export function costMonths(data: BudgetData, id: string) {
  return data.filled.filter(month => entriesOf(data, month).costs.some(line => line.id === id))
}

export function incomeMonths({ income }: BudgetData, id: string) {
  return [...income.keys()].filter(month => income.get(month)!.has(id)).sort()
}

export function monthlyIncome({ income, budget }: BudgetData) {
  const planned = new Set(budget.repeats?.income.map(repeat => repeat.asset_id))
  return [...new Set([...income.values()].flatMap(amounts => [...amounts.keys()]))].filter(id => !planned.has(id)).sort()
}

export function nextDue({ every, first }: Schedule, month: string, taken: string[]) {
  let due = every ? first : undefined
  if (due && due < month) due = adjacentMonth(due, Math.ceil((monthIndex(month) - monthIndex(due)) / every) * every)
  while (due && taken.includes(due)) due = adjacentMonth(due, every)
  return due
}

export function earlierMonth(data: BudgetData, repeat: Repeat | undefined, month: string, present: string[]) {
  const due = repeat && nextDue(repeat, data.current, [...data.filled, ...present, ...skippedMonths(data, repeat.id)])
  return due && due < month ? { earlier: due } : undefined
}

function comingMonths(data: BudgetData, repeat: Repeat, month: string, present: string[]) {
  const { filled, current } = data
  const taken = [...filled, ...present, ...skippedMonths(data, repeat.id)]
  const listed = present.find(key => key >= month)
  const due = nextDue(repeat, month, taken)
  if (listed && (!due || listed < due)) return { next: listed, change_in: listed }
  if (!due) return
  const continued = present.some(key => key > due) && { continued: true as const }
  const first = nextDue(repeat, current, taken) ?? due
  if (filled.includes(month) && month < first) return { next: due, change_in: month, ...continued }
  let start: string | undefined = [current, filled[0] ?? '', present.filter(key => key < first).at(-1) ?? ''].sort()[2]
  while (start && taken.includes(start)) start = adjacentMonth(start, 1)
  return { next: due, change_in: start && start < first ? start : first, ...continued }
}

export function laterRows(data: BudgetData, month: string): BudgetMonth['later'] {
  const { costs = [], income = [] } = data.budget.repeats ?? {}
  const sorted = (rows: RepeatRow[]) => rows.sort((a, b) => a.next.localeCompare(b.next) || (a.day ?? 0) - (b.day ?? 0))
  return {
    costs: sorted(costs.flatMap(({ first, since: _since, ...line }): RepeatRow[] => {
      const coming = comingMonths(data, { id: line.id, first, every: line.every }, month, costMonths(data, line.id))
      if (!coming || entriesOf(data, month).costs.some(cost => cost.id === line.id)) return []
      const planned = withoutNote<CostLine>(entriesOf(data, coming.next).costs.find(cost => cost.id === line.id) ?? line)
      const { name, color, icon } = data.categories.get(planned.category_id)!
      return [{ ...planned, ...ownerOf(data, planned), every: line.every, ...coming, category: name, color, ...(icon && { category_icon: icon }), ...pocketName(data, planned.pocket_id) }]
    })),
    income: sorted(income.flatMap(({ asset_id, every, first, amount_cents = 0, day }): RepeatRow[] => {
      if (!every || data.income.get(month)?.has(asset_id)) return []
      const { asset, category, style } = data.items.get(asset_id)!
      const coming = comingMonths(data, { first, every }, month, incomeMonths(data, asset_id))
      if (!coming || !acceptsMonthlyEntry(asset, coming.next)) return []
      const planned = data.income.get(coming.next)?.get(asset_id) ?? amount_cents
      return [{ id: asset_id, name: asset.name, every, ...coming, ...(day && { day }), amount_cents: planned, category_id: category.id, category: category.name, ...style }]
    })),
  }
}
