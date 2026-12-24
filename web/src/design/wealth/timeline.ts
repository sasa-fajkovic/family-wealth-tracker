import type { ProjectionComparison, ProjectionsResponse, SummaryResponse } from '../../types'
import { owed } from '../../utils/debts.ts'
import { hasBalance } from '../../utils/wealthComparisons.ts'
import { difference, growthNote, total, type Amount } from '../projections/model.ts'

export interface Holding {
  id: string
  name: string
  category: string
  group: string
  color: string
  person: string
  debt: boolean
  joined: boolean
  note?: string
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
  share: number | null
  note?: string
  items: Row[]
}

export function recordedTimeline(summary: SummaryResponse): Timeline {
  const today = summary.current_month ? summary.months.indexOf(summary.current_month) : -1
  return {
    months: summary.months,
    today: today < 0 ? summary.months.length - 1 : today,
    holdings: summary.asset_series.filter(row => row.category_type === 'asset' || row.category_type === 'liability').map(row => ({
      id: row.asset_id, name: row.asset_name, category: row.category_id, group: row.category_name, color: row.color,
      person: row.person_id, debt: row.category_type === 'liability', joined: true,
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
    return [{
      id: asset.id, name: asset.name, category: type.id, group: type.name, color: type.color,
      person: asset.person_id, debt: type.type === 'liability',
      joined: !fact || fact.effective_include_in_current_wealth === fact.effective_include_in_projections,
      note: after && growthNote(asset, fact?.annual_growth ?? 0, projection.asOf),
      values: [...before?.values ?? past.months.map(() => null), ...after ?? projection.months.map(() => null)],
    }]
  })
  return { months: [...past.months, ...projection.months], today: past.months.length - 1, holdings }
}

export function filtered(timeline: Timeline, { person, category }: { person?: string | null; category?: string | null }): Timeline {
  return {
    ...timeline,
    holdings: timeline.holdings.filter(holding => (!person || holding.person === person) && (!category || holding.category === category)),
  }
}

export function lineOf({ holdings, months }: Timeline) {
  const debt = holdings.length > 0 && holdings.every(holding => holding.debt)
  const values = months.map((_, i) => total(holdings.map(holding => holding.values[i])))
  return { debt, joined: holdings.every(holding => holding.joined), values: debt ? values.map(owed) : values }
}

function row(holdings: Holding[], at: number, from: number | undefined, facts: Pick<Row, 'id' | 'name' | 'note'>): Row {
  const [{ debt, color }] = holdings
  const shown = (i: number) => {
    const value = total(holdings.map(holding => holding.values[i]))
    return debt ? owed(value) : value
  }
  const value = shown(at) ?? 0
  return { ...facts, color, debt, value, change: from === undefined ? null : difference(value, shown(from) ?? 0), share: null, items: [] }
}

function ordered(rows: Row[]) {
  const kept = rows.filter(row => row.value || row.change).sort((a, b) => Number(a.debt) - Number(b.debt) || b.value - a.value || a.name.localeCompare(b.name))
  const owned = kept.reduce((sum, row) => row.debt ? sum : sum + Math.max(0, row.value), 0)
  return kept.map(row => ({ ...row, share: row.debt || row.value < 0 || !owned ? null : row.value / owned }))
}

export function rowsAt({ holdings }: Timeline, at: number, from?: number) {
  return ordered([...new Set(holdings.map(holding => holding.category))].map(id => {
    const own = holdings.filter(holding => holding.category === id)
    return { ...row(own, at, from, { id, name: own[0].group }), items: itemsAt(own, at, from) }
  }))
}

export function itemsAt(holdings: Holding[], at: number, from?: number) {
  return ordered(holdings.map(holding => row([holding], at, from, holding)))
}

export function firstMonth(values: Amount[]) {
  return Math.max(0, values.findIndex(value => value !== null))
}

export function sinceMonth(summary: SummaryResponse, start: number): SummaryResponse {
  return {
    ...summary,
    months: summary.months.slice(start),
    totals: summary.totals.slice(start),
    series: summary.series.map(row => ({ ...row, values: row.values.slice(start) })),
    asset_series: summary.asset_series.map(row => ({
      ...row,
      values: row.values.slice(start),
      observation_months: row.observation_months.slice(start),
      observation_status: row.observation_status.slice(start),
    })),
  }
}
