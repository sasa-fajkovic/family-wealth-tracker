import { reactive } from 'vue'
import type { Asset, Category, Person, SummaryResponse } from '../../types'
import type { Budget, MonthEntries } from '../../types/budget'
import { tr } from '../../i18n.ts'
import { isActiveItem } from '../../utils/household.ts'
import { itemNames } from '../../utils/itemNames.ts'
import { byName } from '../../utils/sorting.ts'
import { joined } from '../plan.ts'

type Amount = number | null
export type Grouping = 'person' | 'category' | 'source' | 'cost' | 'pocket' | 'item'

export interface Entry {
  id: string
  ended?: boolean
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

export function costEntries(months: Budget['months'], categories: Pick<Category, 'id' | 'name'>[], assets: Pick<Asset, 'id' | 'name'>[], people: Pick<Person, 'id' | 'name'>[]): Entry[] {
  const names = new Map(categories.map(({ id, name }) => [id, name]))
  const owners = new Map(assets.map(({ id, name }) => [id, name]))
  const persons = new Map(people.map(({ id, name }) => [id, name]))
  const personOf = (id = '') => persons.get(id) ?? tr('shared')
  const lines = Object.keys(months).sort().flatMap(month => months[month].costs.filter(({ pocket_id }) => !pocket_id).map(line => ({ ...line, month })))
  const costs = new Map(lines.map(({ id, name, category_id, person_id, property_id }) =>
    [id, { name, person: personOf(person_id), place: owners.get(property_id ?? '') ?? names.get(category_id) ?? category_id }]))
  const label = ({ name, person, place }: { name: string; person: string; place: string }) => {
    const alike = [...costs.values()].filter(cost => cost.name === name)
    const theirs = alike.filter(cost => cost.person === person)
    return joined(name, theirs.length < alike.length && person, theirs.some(cost => cost.place !== place) && place)
  }
  const entries = new Map<string, Entry>()
  for (const { id: cost, category_id, person_id = '', amount_cents, month } of lines) {
    const id = [category_id, cost, person_id].join(' ')
    const name = label(costs.get(cost)!)
    const entry = entries.get(id) ?? {
      id, groups: { person: { id: person_id, name: personOf(person_id) }, category: { id: category_id, name: names.get(category_id) ?? category_id }, cost: { id: name, name } }, amounts: new Map(),
    }
    entry.amounts.set(month, (entry.amounts.get(month) ?? 0) + amount_cents)
    entries.set(id, entry)
  }
  return [...entries.values()]
}

function plannedEntries(months: Budget['months'], grouping: Grouping, owners: { id: string; name: string }[], linesOf: (entries: MonthEntries, id: string) => { amount_cents: number }[]): Entry[] {
  return owners.map(({ id, name }) => ({
    id, groups: { [grouping]: { id, name } },
    amounts: new Map(Object.entries(months).flatMap(([month, entries]): [string, number][] => {
      const lines = linesOf(entries, id)
      return lines.length ? [[month, lines.reduce((total, { amount_cents }) => total + amount_cents, 0)]] : []
    })),
  })).filter(({ amounts }) => amounts.size)
}

export function pocketEntries(months: Budget['months'], pockets: Budget['pockets']) {
  return plannedEntries(months, 'pocket', pockets, (entries, id) => entries.pockets.filter(({ pocket_id }) => pocket_id === id))
}

export function wealthEntries(months: Budget['months'], assets: Asset[], persons: Person[]) {
  const name = itemNames({ assets, persons })
  return plannedEntries(months, 'item', assets.map(item => ({ id: item.id, name: name(item) })), (entries, id) => entries.wealth.filter(({ asset_id }) => asset_id === id))
}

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
    const here = group.entries.filter(({ amounts }) => months.some(month => amounts.has(month)))
    if (!here.length) return []
    const on = here.filter(({ id }) => !hidden.has(id))
    const amounts = monthly(on.length ? on : here)
    return [{
      id: group.id, name: group.name, entries: group.entries.map(({ id }) => id),
      values: amounts.map(euros), total: sum(amounts),
      state: stateOf(here, hidden),
    }]
  })
  const { first } = monthsOf(entries)
  return {
    values: values.map(euros),
    total: euros(total),
    average: counted === null ? null : euros(counted / filled(past)),
    latest: euros(values[end - 1] ?? null),
    previous: euros(values[end - 2] ?? null),
    recorded: filled(values.slice(0, end)), first,
    expected: first ? months.slice(0, end).filter(month => month >= first).length : 0,
    nothing: rows.every(({ state }) => state === 'off'),
    state: stateOf(entries, hidden),
    rows: byName(rows.map((row): MoneyRow => ({
      ...row, total: euros(row.total),
      share: row.state === 'off' || row.total === null || !total ? null : row.total / total,
    }))),
  }
}

export type MoneyView = ReturnType<typeof moneyView>
