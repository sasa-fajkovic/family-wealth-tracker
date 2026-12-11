import { isActiveInMonth } from '../calc/closure.js'
import { resolveInclusion } from '../calc/inclusion.js'
import { resolveGrowthRate } from '../calc/projections.js'
import type { Asset, Category, DataPoint, Database } from '../models/index.js'

type Observation = { id: string; month: string; value: number; notes: string | null }

function observation(point: DataPoint): Observation {
  return { id: point.id, month: point.year_month, value: point.value, notes: point.notes ?? null }
}

function newer(point: DataPoint, current: DataPoint | undefined): boolean {
  if (!current) return true
  if (point.year_month !== current.year_month) return point.year_month > current.year_month
  return Date.parse(point.updated_at) >= Date.parse(current.updated_at)
}

function pointsByAsset(points: DataPoint[]): Map<string, DataPoint[]> {
  const grouped = new Map<string, DataPoint[]>()
  for (const point of points) {
    const list = grouped.get(point.asset_id)
    if (list) list.push(point)
    else grouped.set(point.asset_id, [point])
  }
  return grouped
}

function latestOnOrBefore(points: DataPoint[], month: string): DataPoint | undefined {
  let latest: DataPoint | undefined
  for (const point of points) if (point.year_month <= month && newer(point, latest)) latest = point
  return latest
}

function latestBefore(points: DataPoint[], month: string): DataPoint | undefined {
  return latestOnOrBefore(points.filter(point => point.year_month < month), month)
}

function inMonth(points: DataPoint[], month: string): DataPoint | undefined {
  let latest: DataPoint | undefined
  for (const point of points) if (point.year_month === month && newer(point, latest)) latest = point
  return latest
}

function firstAfter(points: DataPoint[], month: string): DataPoint | undefined {
  let first: DataPoint | undefined
  for (const point of points) {
    if (point.year_month <= month) continue
    if (!first || point.year_month < first.year_month || (point.year_month === first.year_month && newer(point, first))) first = point
  }
  return first
}

function visibleIn(asset: Asset, month: string): boolean {
  return isActiveInMonth(asset, month) && (!asset.show_from || asset.show_from <= month) && (!asset.show_until || asset.show_until >= month)
}

export function describeCategory(category: Category) {
  return {
    id: category.id,
    name: category.name,
    type: category.type,
    projected_yearly_growth: category.projected_yearly_growth,
    include_in_current_wealth: category.include_in_current_wealth ?? true,
    include_in_projections: category.include_in_projections ?? true,
  }
}

export interface AssetFilter {
  person_id?: string
  category_id?: string
  category_type?: Category['type']
  include_closed?: boolean
}

export function listAssets(db: Database, points: DataPoint[], currentMonth: string, filter: AssetFilter = {}) {
  const grouped = pointsByAsset(points)
  const categories = new Map(db.categories.map(category => [category.id, category]))
  const persons = new Map(db.persons.map(person => [person.id, person]))
  return db.assets
    .filter(asset => !filter.person_id || asset.person_id === filter.person_id)
    .filter(asset => !filter.category_id || asset.category_id === filter.category_id)
    .filter(asset => !filter.category_type || categories.get(asset.category_id)?.type === filter.category_type)
    .filter(asset => filter.include_closed || isActiveInMonth(asset, currentMonth))
    .map(asset => {
      const category = categories.get(asset.category_id)
      const assetPoints = grouped.get(asset.id) ?? []
      const latest = latestOnOrBefore(assetPoints, currentMonth)
      const planned = firstAfter(assetPoints, currentMonth)
      const inclusion = resolveInclusion(asset, category)
      return {
        id: asset.id,
        name: asset.name,
        category_id: asset.category_id,
        category_name: category?.name ?? null,
        category_type: category?.type ?? null,
        person_id: asset.person_id,
        person_name: persons.get(asset.person_id)?.name ?? null,
        projected_yearly_growth: asset.projected_yearly_growth,
        effective_yearly_growth: resolveGrowthRate(asset, db.categories),
        include_in_current_wealth: asset.include_in_current_wealth ?? null,
        include_in_projections: asset.include_in_projections ?? null,
        ...inclusion,
        closed_at: asset.closed_at ?? null,
        show_from: asset.show_from ?? null,
        show_until: asset.show_until ?? null,
        notes: asset.notes ?? null,
        created_at: asset.created_at,
        balance_count: assetPoints.length,
        latest_balance: latest ? observation(latest) : null,
        next_planned_balance: planned ? observation(planned) : null,
      }
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'en') || a.id.localeCompare(b.id, 'en'))
}

export function balanceChecklist(db: Database, points: DataPoint[], month: string, filter: { person_id?: string; category_type?: Category['type'] } = {}) {
  const grouped = pointsByAsset(points)
  const categories = new Map(db.categories.map(category => [category.id, category]))
  const persons = new Map(db.persons.map(person => [person.id, person]))
  const rows = db.assets
    .filter(asset => visibleIn(asset, month))
    .filter(asset => !filter.person_id || asset.person_id === filter.person_id)
    .filter(asset => !filter.category_type || categories.get(asset.category_id)?.type === filter.category_type)
    .map(asset => {
      const category = categories.get(asset.category_id)
      const assetPoints = grouped.get(asset.id) ?? []
      const recorded = inMonth(assetPoints, month)
      const previous = latestBefore(assetPoints, month)
      const carries = category?.type !== 'cash-inflow'
      const status = recorded ? 'recorded' : carries && previous ? 'carried' : 'missing'
      return {
        asset_id: asset.id,
        asset_name: asset.name,
        category_id: asset.category_id,
        category_name: category?.name ?? null,
        category_type: category?.type ?? null,
        person_id: asset.person_id,
        person_name: persons.get(asset.person_id)?.name ?? null,
        status,
        recorded: recorded ? observation(recorded) : null,
        previous: previous ? observation(previous) : null,
        closes_this_month: asset.closed_at === month,
      }
    })
    .sort((a, b) => a.asset_name.localeCompare(b.asset_name, 'en') || a.asset_id.localeCompare(b.asset_id, 'en'))
  const counts = { recorded: 0, carried: 0, missing: 0, total: rows.length }
  for (const row of rows) counts[row.status as 'recorded' | 'carried' | 'missing']++
  return { month, counts, rows }
}

export interface BalanceFilter {
  asset_id?: string
  person_id?: string
  category_id?: string
  from?: string
  to?: string
  sort: 'year_month' | 'value' | 'updated_at'
  order: 'asc' | 'desc'
  limit: number
  offset: number
}

export function listBalances(db: Database, points: DataPoint[], filter: BalanceFilter) {
  const assets = new Map(db.assets.map(asset => [asset.id, asset]))
  const filtered = points.filter(point => {
    if (filter.asset_id && point.asset_id !== filter.asset_id) return false
    if (filter.from && point.year_month < filter.from) return false
    if (filter.to && point.year_month > filter.to) return false
    if (filter.person_id || filter.category_id) {
      const asset = assets.get(point.asset_id)
      if (!asset) return false
      if (filter.person_id && asset.person_id !== filter.person_id) return false
      if (filter.category_id && asset.category_id !== filter.category_id) return false
    }
    return true
  })
  const direction = filter.order === 'asc' ? 1 : -1
  filtered.sort((a, b) => {
    const primary = filter.sort === 'value' ? a.value - b.value
      : filter.sort === 'updated_at' ? Date.parse(a.updated_at) - Date.parse(b.updated_at)
        : a.year_month.localeCompare(b.year_month)
    return direction * primary || a.asset_id.localeCompare(b.asset_id, 'en') || a.id.localeCompare(b.id)
  })
  const items = filtered.slice(filter.offset, filter.offset + filter.limit).map(point => ({
    id: point.id,
    asset_id: point.asset_id,
    asset_name: assets.get(point.asset_id)?.name ?? null,
    month: point.year_month,
    value: point.value,
    notes: point.notes ?? null,
    created_at: point.created_at,
    updated_at: point.updated_at,
  }))
  return { total: filtered.length, offset: filter.offset, limit: filter.limit, items }
}
