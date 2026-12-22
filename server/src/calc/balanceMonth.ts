import type { BalanceMonth, HouseholdMonth, MonthlyBalance } from '../../../contracts/household.js'
import type { Asset, Database, DataPoint } from '../models/index.js'
import { acceptsMonthlyEntry, isActiveItem } from '../shared/household.js'
import { ObservationIndex } from './observations.js'
import { adjacentMonth, monthRange } from './utils.js'

function balanceWindow(points: readonly DataPoint[], month: string, previousMonths: number) {
  const index = new ObservationIndex(points)
  const months = Array.from({ length: previousMonths }, (_, i) => adjacentMonth(month, i - previousMonths))
    .filter((key): key is string => key !== undefined)
  function read(asset: Asset): MonthlyBalance {
    let previous: DataPoint | undefined
    const recent = new Map<string, number>()
    for (const point of index.history(asset.id)) {
      if (point.year_month > month) break
      if (point.year_month < month) previous = point
      if (point.year_month >= (months[0] ?? month)) recent.set(point.year_month, point.value)
    }
    return {
      asset_id: asset.id,
      active: acceptsMonthlyEntry(asset, month),
      value: recent.get(month) ?? null,
      previous: previous ? { year_month: previous.year_month, value: previous.value } : null,
      history: months.map(key => recent.get(key) ?? null),
    }
  }
  function span(asset: Asset): MonthlyBalance['span'] {
    const recorded = new Map(index.history(asset.id).filter(point => point.year_month <= month).map(point => [point.year_month, point.value]))
    const keys = [...recorded.keys()]
    if (!keys.length) return
    const range = monthRange(keys[0], keys[keys.length - 1])
    return { months: range, values: range.map(key => recorded.get(key) ?? null) }
  }
  return { months, read, span }
}

export function householdMonth(db: Database, points: readonly DataPoint[], month: string): HouseholdMonth {
  const { months, read, span } = balanceWindow(points, month, 11)
  const expenses = (db.budget?.months[month]?.costs ?? []).flatMap(({ id, property_id, name, amount_cents }) =>
    property_id ? [{ id, property_id, label: name, amount_cents }] : [])
  return {
    month,
    history_months: months,
    ...(expenses.length && { property_expenses: expenses }),
    persons: db.persons.map(({ id, name }) => ({ id, name })),
    categories: db.categories,
    assets: db.assets,
    balances: db.assets.map(asset => ({
      ...read(asset),
      span: isActiveItem(asset, month) ? undefined : span(asset),
    })),
  }
}

export function balanceMonth(db: Database, points: readonly DataPoint[], month: string): BalanceMonth {
  const { months, read } = balanceWindow(points, month, 6)
  const categories = db.categories.flatMap(({ id, name, color, type, icon }) =>
    type === 'asset' || type === 'liability' ? [{ id, name, color, type, ...(icon && { icon }) }] : [])
  const shown = new Set(categories.map(category => category.id))
  return {
    month,
    history_months: months,
    persons: db.persons.map(({ id, name }) => ({ id, name })),
    categories,
    entries: db.assets.filter(asset => shown.has(asset.category_id)).map(asset => ({
      ...read(asset),
      name: asset.name,
      ...(asset.icon && { icon: asset.icon }),
      ...(asset.icon_color && { icon_color: asset.icon_color }),
      category_id: asset.category_id,
      person_id: asset.person_id,
    })),
  }
}
