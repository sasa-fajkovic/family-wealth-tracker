import { formatMonths, formatYears, tr } from '../../i18n.ts'
import type { Asset, Category, DataPoint, Person } from '../../types'
import type { Budget, PocketHistory } from '../../types/budget'
import { currentMonth, monthIndex, shiftMonth } from '../../utils/budget.ts'
import { owed } from '../../utils/debts.ts'
import { formatEur, formatMonth, formatSignedEur } from '../../utils/format.ts'
import { pctFmt } from '../../utils/formatters.ts'
import { isActiveInMonth, resolveInclusion } from '../../utils/household.ts'
import { sortedBy } from '../../utils/sorting.ts'
import type { Figure } from './Figures.vue'

export interface HistoryItem {
  id: string
  name: string
  person: string
  category?: Category
  debt: boolean
  counted: boolean
  asset: Asset
}
export interface ItemLine {
  item: HistoryItem
  amount: number
  change: number
  since: string
  entry?: DataPoint
  ended: boolean
}
export interface MonthRow {
  month: string
  amount: number
  change: number | null
  lines: ItemLine[]
  id?: string
  name?: string
  text?: string
  note?: string
  tag?: string
  open?: (opener: HTMLElement) => void
}
export interface YearGroup {
  year: string
  amount: number
  change: number | null
  rows: MonthRow[]
}
export interface History {
  months: string[]
  amounts: number[]
  first: number
  now: number
  debt: boolean
  outside: boolean
  rows: MonthRow[]
}

const cents = (value: number) => Math.round(value * 100)

export function monthsBetween(first: string, last: string) {
  return Array.from({ length: monthIndex(last) - monthIndex(first) + 1 }, (_, i) => shiftMonth(first, i))
}

export function historyItems(assets: Asset[], categories: Category[], people: Pick<Person, 'id' | 'name'>[]): HistoryItem[] {
  const types = new Map(categories.map(category => [category.id, category]))
  const names = new Map(people.map(person => [person.id, person.name]))
  return assets.map(asset => {
    const category = types.get(asset.category_id)
    return {
      asset, category,
      id: asset.id,
      name: asset.name,
      person: names.get(asset.person_id) ?? '',
      debt: category?.type === 'liability',
      counted: resolveInclusion(asset, category).effective_include_in_current_wealth,
    }
  })
}

export function entriesByItem(points: DataPoint[]) {
  const items = new Map<string, Map<string, DataPoint>>()
  for (const point of points) {
    const months = items.get(point.asset_id) ?? new Map<string, DataPoint>()
    const other = months.get(point.year_month)
    if (!other || Date.parse(point.updated_at) >= Date.parse(other.updated_at)) months.set(point.year_month, point)
    items.set(point.asset_id, months)
  }
  return items
}

export function wealthHistory(items: HistoryItem[], points: DataPoint[], { today = currentMonth(), signed = false } = {}): History | undefined {
  const entries = entriesByItem(points)
  const shown = items.filter(item => entries.has(item.id))
  const recorded = shown.flatMap(item => [...entries.get(item.id)!.keys()]).sort()
  if (!recorded.length) return
  const months = monthsBetween(recorded[0], [today, ...recorded].sort().pop()!)

  const debt = !signed && shown.every(item => item.debt)
  const outside = !shown.some(item => item.counted)
  const totals = months.map(() => 0)
  const lines = months.map((): ItemLine[] => [])
  for (const item of shown) {
    const own = entries.get(item.id)!
    let point: DataPoint | undefined
    let before: number | undefined
    months.forEach((month, i) => {
      const ended = !isActiveInMonth(item.asset, month)
      const entry = ended ? undefined : own.get(month)
      point = entry ?? point
      if (!point || (ended && !before)) return
      const value = ended ? 0 : point.value
      if (item.counted || outside) totals[i] += cents(value)
      const shown = debt ? owed(value) : value
      const previous = before ?? 0
      lines[i].push({
        item, entry, ended,
        amount: shown,
        change: (cents(shown) - cents(debt ? owed(previous) : previous)) / 100,
        since: point.year_month,
      })
      before = value
    })
  }

  const first = lines.findIndex(month => month.some(line => line.item.counted || outside))
  const amounts = totals.map(total => (debt ? Math.abs(total) : total) / 100)
  const rows = months.flatMap((month, i): MonthRow[] => {
    if (!lines[i].some(line => line.entry || line.change)) return []
    return [{
      month,
      amount: amounts[i],
      change: i > first ? (cents(amounts[i]) - cents(amounts[i - 1])) / 100 : null,
      lines: sortedBy(lines[i], ({ item }) => item.name),
    }]
  })
  return { months, amounts, rows, first, debt, outside, now: months.indexOf(today) }
}

export function incomeRows(points: DataPoint[], id: string): MonthRow[] {
  return [...entriesByItem(points).get(id)?.values() ?? []]
    .sort((a, b) => a.year_month.localeCompare(b.year_month))
    .map(point => ({ month: point.year_month, amount: point.value, change: null, lines: [] }))
}

export function costRows(months: Budget['months'], id: string): MonthRow[] {
  return Object.keys(months).sort().flatMap(month => months[month].costs
    .filter(cost => cost.id === id)
    .map(cost => ({ month, amount: cost.amount_cents / 100, change: null, lines: [] })))
}

function planDate(month: string, day?: number) {
  const [year, part] = month.split('-').map(Number)
  return day ? `${month}-${String(Math.min(day, new Date(Date.UTC(year, part, 0)).getUTCDate())).padStart(2, '0')}` : undefined
}

export interface ItemPayment {
  item: string
  month: string
  date?: string
  source: string
  note?: string
  cents: number
}
export function itemPayments({ months, movements, pockets }: Pick<Budget, 'months' | 'movements' | 'pockets'>, id: string, assets: Pick<Asset, 'id' | 'name'>[]): ItemPayment[] {
  const names = new Map([...pockets.map(({ id, name }) => ['pocket:' + id, name] as const), ...assets.map(({ id, name }) => ['wealth:' + id, name] as const)])
  const planned = Object.entries(months).flatMap(([month, { wealth }]) => wealth.filter(line => line.asset_id === id && line.amount_cents)
    .map(({ day, note, amount_cents }) => ({ item: 'wealth:' + id, month, date: planDate(month, day), source: tr('income'), note, cents: amount_cents })))
  const moved = movements.filter(({ to }) => to.kind === 'wealth' && to.id === id).map(({ id: move, date, from, note, amount_cents }) => ({
    item: 'move:' + move, month: date.slice(0, 7), date, note, cents: amount_cents,
    source: 'id' in from ? names.get(from.kind + ':' + from.id) ?? from.id : tr(from.kind === 'available' ? 'income' : 'moneyYouAlreadyHad'),
  }))
  return [...planned, ...moved].sort((a, b) => (b.date ?? b.month).localeCompare(a.date ?? a.month))
}

export function monthlyEnd(months: Budget['months'], id: string) {
  const lineIn = (month: string) => months[month].costs.find(cost => cost.id === id)
  const filled = Object.keys(months).sort().filter(month => months[month].costs.length && !months[month].skipped?.some(cost => cost.id === id))
  const last = filled.filter(month => { const line = lineIn(month); return line && line.every === undefined }).pop()
  const next = filled.find(month => last && month > last)
  return next && (lineIn(next) ? next : last)
}

type PocketLine = PocketHistory['lines'][number]
export function pocketRows(lines: PocketLine[], { describe, dated, tag, open }: {
  describe: (line: PocketLine) => string | undefined
  dated: (line: PocketLine) => string | undefined
  tag: (line: PocketLine) => string | undefined
  open: (line: PocketLine, opener: HTMLElement) => void
}): MonthRow[] {
  return lines.map(line => ({
    month: line.month, amount: line.balance_cents / 100, change: line.delta_cents / 100, lines: [],
    id: line.id + line.month, name: dated(line), text: describe(line), note: line.note, tag: tag(line), open: opener => open(line, opener),
  }))
}

export function reached(months: string[], today: string) {
  return Math.max(0, months.filter(month => month <= today).length - 1)
}

export function pocketTrace(rows: MonthRow[], marked: string, today = currentMonth()) {
  if (!rows.length) return
  const balances = new Map(rows.map(row => [row.month, row.amount]))
  const months = monthsBetween(rows[0].month, [today, rows[rows.length - 1].month].sort().pop()!)
  let balance = 0
  const values = months.map(month => balance = balances.get(month) ?? balance)
  return { months, values, today: reached(months, today), marked: reached(months, marked) }
}

export function rowNear(rows: MonthRow[], month: string): MonthRow | undefined {
  return rows.filter(row => row.month <= month).pop() ?? rows[0]
}

export function costTrace(rows: MonthRow[], until: string, today = currentMonth()) {
  const amounts = new Map(rows.map(row => [row.month, row.amount]))
  const months = monthsBetween(rows[0].month, [until, rows[rows.length - 1].month].sort().pop()!)
  return { months, values: months.map(month => amounts.get(month) ?? null), today: reached(months, today) }
}

export function byYear(rows: MonthRow[], sum = false): YearGroup[] {
  const years: YearGroup[] = []
  for (const row of rows) {
    const year = row.month.slice(0, 4)
    let group = years[years.length - 1]
    if (group?.year !== year) {
      group = { year, amount: 0, change: null, rows: [] }
      years.push(group)
    }
    group.amount = sum ? (cents(group.amount) + cents(row.amount)) / 100 : row.amount
    if (row.change !== null) group.change = (cents(group.change ?? 0) + cents(row.change)) / 100
    group.rows.unshift(row)
  }
  return years.reverse()
}

export function lastYear(rows: MonthRow[], end: string) {
  const first = rows[0]?.month
  const from = shiftMonth(end, -11)
  const start = first && first > from ? first : from
  const total = rows.reduce((sum, row) => row.month >= start && row.month <= end ? sum + cents(row.amount) : sum, 0)
  return { start, total: total / 100, average: Math.round(total / (monthIndex(end) - monthIndex(start) + 1)) / 100 }
}

function duration(months: number) {
  const [years, rest] = [Math.floor(months / 12), months % 12]
  return [years && formatYears(years), rest && formatMonths(rest)].filter(Boolean).join(' ')
}

export function endFigure(end: string, closed?: string | null): Figure {
  const figure = { label: tr('expectedEnd'), value: formatMonth(end) }
  if (!closed) return figure
  const early = monthIndex(end) - monthIndex(closed)
  const extra = early ? tr(early > 0 ? 'paidOffEarly' : 'paidOffLate', { time: duration(Math.abs(early)) }) : tr('paidOffOnTime')
  return { ...figure, value: figure.value + ',', extra }
}

export function sinceFigure(debt: boolean, month: string, first: number, now: number): Figure {
  const change = (cents(now) - cents(first)) / 100
  const paid = debt && change < 0
  const share = change && first > 0 ? pctFmt.format(Math.abs(change) / first) : ''
  return {
    label: tr(paid ? 'paidOffSince' : 'since') + ' ' + formatMonth(month, 'short'),
    value: paid ? formatEur(-change) : change ? formatSignedEur(change) : formatEur(0),
    extra: share && !paid ? (change > 0 ? '+' : '−') + share : share,
    tone: !change ? undefined : (change > 0) === !debt ? 'up' : 'down',
  }
}
