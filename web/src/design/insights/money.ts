import { reactive } from 'vue'
import type { Asset, Category, Person, SummaryResponse } from '../../types'
import type { Budget } from '../../types/budget'
import { tr } from '../../i18n.ts'
import { isActiveItem, isPocketOpen } from '../../utils/household.ts'
import { itemNames } from '../../utils/itemNames.ts'
import { byName } from '../../utils/sorting.ts'
import { joined } from '../plan.ts'

type Amount = number | null
export type Grouping = 'person' | 'category' | 'source' | 'cost' | 'pocket' | 'item' | 'payer'

export interface Entry {
  id: string
  ended?: boolean
  open?: (month: string) => boolean
  groups: Partial<Record<Grouping, { id: string; name: string }>>
  amounts: Map<string, number>
}

export interface MoneyRow {
  id: string
  name: string
  entries: string[]
  values: Amount[]
  total: Amount
  share: number | null
  state: 'on' | 'part' | 'off'
}

export const crossedOut = reactive({ income: new Set<string>(), costs: new Set<string>(), pockets: new Set<string>(), wealth: new Set<string>() })

export function incomeEntries(summary: SummaryResponse, people: Pick<Person, 'id' | 'name'>[], sources: Pick<Asset, 'id' | 'archived' | 'closed_at' | 'show_until'>[], now: string): Entry[] {
  const names = new Map(people.map(({ id, name }) => [id, name]))
  const ended = new Set(sources.filter(source => !isActiveItem(source, now) || (source.show_until ?? now) < now).map(({ id }) => id))
  return summary.asset_series.map(source => {
    const person = names.get(source.person_id)
    return {
      id: source.asset_id, ended: ended.has(source.asset_id),
      groups: {
        person: { id: source.person_id, name: person ?? source.person_id },
        category: { id: source.category_id, name: source.category_name },
        source: { id: source.asset_id, name: person ? source.asset_name + ' · ' + person : source.asset_name },
      },
      amounts: new Map(summary.months.flatMap((month, i): [string, number][] =>
        source.observation_status[i] === 'observed' ? [[month, Math.round(source.values[i] * 100)]] : [])),
    }
  }).filter(({ amounts }) => amounts.size)
}

type Spending = Pick<Budget, 'months' | 'pockets' | 'movements'>

function payerOf(pockets: Budget['pockets'], id = '') {
  return { id, name: id ? pockets.find(pocket => pocket.id === id)?.name ?? id : tr('income') }
}

function pocketMoves({ movements }: Pick<Budget, 'movements'>) {
  return movements.flatMap(({ date, from, to, amount_cents }) => from.kind === 'pocket' ? [{ month: date.slice(0, 7), pocket_id: from.id, to, amount_cents }] : [])
}

export function costEntries({ months, pockets, movements }: Spending, categories: Pick<Category, 'id' | 'name'>[], assets: Pick<Asset, 'id' | 'name'>[], people: Pick<Person, 'id' | 'name'>[]): Entry[] {
  const names = new Map(categories.map(({ id, name }) => [id, name]))
  const owners = new Map(assets.map(({ id, name }) => [id, name]))
  const persons = new Map(people.map(({ id, name }) => [id, name]))
  const personOf = (id = '') => persons.get(id) ?? tr('shared')
  const spent = pocketMoves({ movements }).flatMap(({ to, pocket_id, ...line }) => to.kind !== 'spent' ? []
    : [{ ...line, pocket_id, id: 'spent', name: tr('spent'), category_id: to.category_id ?? '', person_id: pockets.find(({ id }) => id === pocket_id)?.person_id, property_id: undefined }])
  const lines = [...Object.keys(months).sort().flatMap(month => months[month].costs.map(line => ({ ...line, month }))), ...spent]
  const categoryOf = (id: string) => names.get(id) ?? (id || tr('noCategory'))
  const costs = new Map(lines.map(({ id, name, category_id, person_id, property_id }) =>
    [id, { name, person: personOf(person_id), place: owners.get(property_id ?? '') ?? categoryOf(category_id) }]))
  const label = ({ name, person, place }: { name: string; person: string; place: string }) => {
    const alike = [...costs.values()].filter(cost => cost.name === name)
    const theirs = alike.filter(cost => cost.person === person)
    return joined(name, theirs.length < alike.length && person, theirs.some(cost => cost.place !== place) && place)
  }
  const entries = new Map<string, Entry>()
  for (const { id: cost, category_id, person_id = '', pocket_id = '', amount_cents, month } of lines) {
    const id = [category_id, cost, person_id, pocket_id].join(' ')
    const name = label(costs.get(cost)!)
    const entry = entries.get(id) ?? {
      id, amounts: new Map(), groups: {
        person: { id: person_id, name: personOf(person_id) }, category: { id: category_id, name: categoryOf(category_id) }, cost: { id: name, name }, payer: payerOf(pockets, pocket_id),
      },
    }
    add(entry.amounts, month, amount_cents)
    entries.set(id, entry)
  }
  return [...entries.values()]
}

function add(amounts: Entry['amounts'], month: string, amount_cents: number) {
  return amounts.set(month, (amounts.get(month) ?? 0) + amount_cents)
}

export function pocketEntries({ months, pockets }: Pick<Budget, 'months' | 'pockets'>): Entry[] {
  return pockets.map(({ id, name, open_from, closed_at, pays_bills }) => {
    const amounts: Entry['amounts'] = new Map()
    for (const [month, entries] of Object.entries(months)) {
      for (const line of entries.pockets) if (line.pocket_id === id) add(amounts, month, line.amount_cents)
      if (pays_bills) for (const line of entries.costs) if (line.pocket_id === id) add(amounts, month, -line.amount_cents)
    }
    return { id, groups: { pocket: { id, name } }, amounts, open: month => isPocketOpen({ open_from, closed_at }, month) }
  })
}

export function wealthEntries({ months, pockets, movements }: Spending, assets: Asset[], persons: Person[]): Entry[] {
  const name = itemNames({ assets, persons })
  const items = new Map(assets.map(item => [item.id, { id: item.id, name: name(item) }]))
  const planned = Object.entries(months).flatMap(([month, { wealth }]) => wealth.map(({ asset_id, amount_cents }) => ({ month, asset_id, amount_cents, pocket_id: '' })))
  const paid = pocketMoves({ movements }).flatMap(({ to, ...line }) => to.kind === 'wealth' && to.id ? [{ ...line, asset_id: to.id }] : [])
  const entries = new Map<string, Entry>()
  for (const { month, asset_id, pocket_id, amount_cents } of [...planned, ...paid]) {
    const item = items.get(asset_id)
    if (!item) continue
    const id = [asset_id, pocket_id].join(' ')
    const entry = entries.get(id) ?? { id, groups: { item, payer: payerOf(pockets, pocket_id) }, amounts: new Map() }
    add(entry.amounts, month, amount_cents)
    entries.set(id, entry)
  }
  return [...entries.values()]
}

export const paidByPocket = ({ groups }: Entry) => !!groups.payer?.id

export function monthsOf(entries: Entry[]) {
  const months = entries.flatMap(({ amounts }) => [...amounts.keys()]).sort()
  return { first: months[0] as string | undefined, last: months[months.length - 1] as string | undefined }
}

function sum(amounts: (number | null | undefined)[]): Amount {
  const known = amounts.filter(amount => amount !== null && amount !== undefined)
  return known.length ? known.reduce((total, amount) => total + amount, 0) : null
}
const euros = (cents: Amount) => cents === null ? null : cents / 100

function stateOf(entries: Entry[], hidden: ReadonlySet<string>): MoneyRow['state'] {
  const on = entries.filter(({ id }) => !hidden.has(id)).length
  return !on ? 'off' : on < entries.length ? 'part' : 'on'
}

interface View {
  months: string[]
  end: number
  grouping: Grouping
  hidden: ReadonlySet<string>
}

export function moneyView(entries: Entry[], { months, end, grouping, hidden }: View) {
  const monthly = (rows: Entry[]) => months.map(month => sum(rows.map(({ amounts }) => amounts.get(month))))
  const shown = entries.filter(({ id }) => !hidden.has(id))
  const values = monthly(shown)
  const total = sum(values)
  const pocketed = monthly(shown.filter(paidByPocket))
  const past = end ? values.slice(0, end) : values
  const counted = sum(past)
  const filled = (amounts: Amount[]) => amounts.filter(amount => amount !== null).length
  const groups = new Map<string, { id: string; name: string; entries: Entry[] }>()
  for (const entry of entries) {
    const group = entry.groups[grouping]
    if (!group) continue
    groups.set(group.id, { ...group, entries: [...groups.get(group.id)?.entries ?? [], entry] })
  }
  const rows = [...groups.values()].flatMap((group): (Omit<MoneyRow, 'share'>)[] => {
    const here = group.entries.filter(({ amounts, open }) => months.some(month => amounts.has(month) || open?.(month)))
    if (!here.length) return []
    const on = here.filter(({ id }) => !hidden.has(id))
    const amounts = monthly(on.length ? on : here)
    return [{
      id: group.id, name: group.name, entries: group.entries.map(({ id }) => id),
      values: amounts.map(euros), total: sum(amounts) ?? (here.some(({ open }) => open) ? 0 : null),
      state: stateOf(here, hidden),
    }]
  })
  const { first } = monthsOf(entries)
  const shared = !!total && rows.every(({ state, total }) => state === 'off' || (total ?? 0) >= 0)
  return {
    values: values.map(euros),
    total: euros(total),
    average: counted === null ? null : euros(counted / filled(past)),
    latest: euros(values[end - 1] ?? null),
    previous: euros(values[end - 2] ?? null),
    pocketed: { total: euros(sum(pocketed)), latest: euros(pocketed[end - 1] ?? null) },
    recorded: filled(values.slice(0, end)), first,
    expected: first ? months.slice(0, end).filter(month => month >= first).length : 0,
    empty: rows.every(({ values }) => values.every(value => value === null)),
    nothing: rows.every(({ state, values }) => state === 'off' || values.every(value => value === null)),
    state: stateOf(entries, hidden),
    rows: byName(rows.map((row): MoneyRow => ({
      ...row, total: euros(row.total),
      share: row.state === 'off' || row.total === null || !shared ? null : row.total / total,
    }))),
  }
}

export type MoneyView = ReturnType<typeof moneyView>
