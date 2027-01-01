import { tr } from '../../i18n.ts'
import type { IconId, ProjectionComparison, ProjectionsResponse, SummaryResponse } from '../../types'
import { owed } from '../../utils/debts.ts'
import { formatMonth } from '../../utils/format.ts'
import { groupName, pocketGroup } from '../../utils/pocketWealth.ts'
import { byName } from '../../utils/sorting.ts'
import { hasBalance } from '../../utils/wealthComparisons.ts'
import { pocketColors } from '../planColors.ts'
import { difference, growthNote, total, type Amount } from '../projections/model.ts'

export interface Holding {
  id: string
  name: string
  category: string
  group: string
  owner?: string
  color: string
  debt: boolean
  joined: boolean
  archived?: boolean
  listed?: boolean
  pocket?: boolean
  closed?: string | null
  icon?: IconId | null
  iconColor?: string | null
  tint?: string
  groupIcon?: IconId | null
  note?: string
  rate?: number
  values: Amount[]
}
export interface Timeline {
  months: string[]
  today: number
  holdings: Holding[]
}
export interface Row {
  id: string
  name: string
  color: string
  debt: boolean
  value: number
  change: number | null
  open: boolean
  share: number | null
  note?: string
  icon?: IconId | null
  iconColor?: string | null
  tint?: string
  owners: string[]
  items: Row[]
}

export function recordedTimeline(summary: SummaryResponse): Timeline {
  const current = summary.current_month ? summary.months.indexOf(summary.current_month) : -1
  const today = current < 0 ? summary.months.length - 1 : current
  const now = summary.months[today]
  const isPocket = (row: SummaryResponse['asset_series'][number]) => row.category_id === pocketGroup
  const ended = (row: SummaryResponse['asset_series'][number]) => !!row.closed_at && (isPocket(row) ? row.closed_at < now : row.closed_at <= now)
  const tint = pocketColors(summary.asset_series.filter(row => isPocket(row) && !ended(row) && hasBalance(row, summary.months, today)).map(row => ({ name: row.asset_name })))
  return {
    months: summary.months, today,
    holdings: summary.asset_series.filter(row => row.category_type === 'asset' || row.category_type === 'liability').map(row => ({
      id: row.asset_id, name: row.asset_name, category: row.category_id, group: groupName(row.category_id, row.category_name), owner: row.person_id, color: row.color,
      icon: row.asset_icon ?? (isPocket(row) ? null : row.category_icon), iconColor: row.asset_icon_color, groupIcon: row.category_icon,
      tint: isPocket(row) ? tint({ name: row.asset_name }) : undefined,
      debt: row.category_type === 'liability', joined: true, archived: ended(row), listed: row.category_type === 'asset' && !ended(row), pocket: isPocket(row), closed: row.closed_at,
      values: row.values.map((value, i) => hasBalance(row, summary.months, i) ? value : null),
    })),
  }
}

export function forecastTimeline({ historical, projection }: ProjectionsResponse, { assets, categories }: Pick<ProjectionComparison, 'assets' | 'categories'>): Timeline {
  const past = recordedTimeline(historical)
  const future = new Map(projection.asset_series.map(row => [row.asset_id, row.values]))
  const facts = new Map(projection.asset_metadata.map(row => [row.asset_id, row]))
  const types = new Map(categories.map(category => [category.id, category]))
  const known = new Map(past.holdings.map(holding => [holding.id, holding]))
  const holdings = assets.flatMap((asset): Holding[] => {
    const [before, after, type, fact] = [known.get(asset.id), future.get(asset.id), types.get(asset.category_id), facts.get(asset.id)]
    if (!type || (!before && !after)) return []
    const end = asset.expected_end && asset.expected_end > projection.asOf ? asset.expected_end : undefined
    const rate = after && !end ? fact?.annual_growth ?? 0 : undefined
    return [{
      id: asset.id, name: asset.name, category: type.id, group: groupName(type.id, type.name), color: type.color,
      debt: type.type === 'liability', pocket: type.id === pocketGroup,
      joined: !fact || fact.effective_include_in_current_wealth === fact.effective_include_in_projections,
      rate, note: rate !== undefined ? growthNote([rate]) : after && end && tr('until', { month: formatMonth(end, 'short') }),
      values: [...before?.values ?? past.months.map(() => null), ...after ?? projection.months.map(() => null)],
    }]
  })
  return { months: [...past.months, ...projection.months], today: past.months.length - 1, holdings }
}

export function lineOf({ holdings, months }: Timeline) {
  return { joined: holdings.every(holding => holding.joined), values: months.map((_, i) => total(holdings.map(holding => holding.values[i]))) }
}

function row(holdings: Holding[], at: number, from: number | undefined, facts: Pick<Row, 'id' | 'name' | 'note' | 'icon' | 'iconColor'>): Row {
  const [{ debt, color }] = holdings
  const shown = (i: number) => {
    const value = total(holdings.map(holding => holding.values[i]))
    return debt ? owed(value) : value
  }
  const value = shown(at) ?? 0
  return { ...facts, color, debt, value, change: from === undefined ? null : difference(value, shown(from) ?? 0), open: holdings.some(({ pocket, listed, values }) => pocket || (listed && values[at] !== null)), share: null, owners: [...new Set(holdings.flatMap(({ owner }) => owner ?? []))], items: [] }
}

function ordered(rows: Row[]) {
  const kept = byName(rows.filter(row => row.value || row.change || row.open)).sort((a, b) => b.value - a.value)
  const owned = kept.reduce((sum, row) => row.debt ? sum : sum + Math.max(0, row.value), 0)
  return kept.map(row => ({ ...row, share: row.debt || row.value < 0 || !owned ? null : row.value / owned }))
}

export function rowsAt({ holdings, months }: Timeline, at: number, from?: number) {
  const held = holdings.filter(({ archived, pocket, closed, values }) => pocket ? values[at] !== null && !(closed && closed < months[from ?? at]) : !archived || values[at])
  return ordered([...new Set(held.map(holding => holding.category))].map(id => {
    const own = held.filter(holding => holding.category === id)
    const rates = own.flatMap(({ rate }) => rate ?? [])
    const note = rates.length === own.length ? growthNote(rates) : own.every(holding => holding.note === own[0].note) ? own[0].note : undefined
    const items = itemsAt(own, at, from)
    return { ...row(holdings.filter(holding => holding.category === id), at, from, { id, name: own[0].group, icon: own[0].groupIcon, note }), owners: [...new Set(items.flatMap(({ owners }) => owners))], items }
  }))
}

function itemsAt(holdings: Holding[], at: number, from?: number) {
  return ordered(holdings.map(holding => row([holding], at, from, holding)))
}

export function notCounted({ holdings, months }: Timeline, at: number, { assets, categories }: Pick<ProjectionComparison, 'assets' | 'categories'>) {
  const counted = new Set(holdings.filter(({ values }) => values[at] !== null).map(({ id }) => id))
  return categories.filter(({ type }) => type !== 'cash-inflow').flatMap(({ id, name }) => {
    const own = assets.filter(asset => asset.category_id === id && !(asset.closed_at && asset.closed_at <= months[at]))
    const out = own.filter(asset => !counted.has(asset.id))
    return out.length && out.length === own.length ? [name] : out.map(asset => asset.name)
  })
}

export function firstMonth(values: Amount[]) {
  return Math.max(0, values.findIndex(value => value !== null))
}
