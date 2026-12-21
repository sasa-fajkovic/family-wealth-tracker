import type { BalanceMonth, HouseholdMonth, MonthlyBalance } from '../../../contracts/household.js'
import type { Asset, Database, DataPoint } from '../models/index.js'
import { acceptsMonthlyEntry } from '../shared/household.js'
import { ObservationIndex } from './observations.js'
import { adjacentMonth } from './utils.js'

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
  return { months, read }
}

export function householdMonth(db: Database, points: readonly DataPoint[], month: string): HouseholdMonth {
  const { months, read } = balanceWindow(points, month, 11)
  return {
    month,
    history_months: months,
    persons: db.persons,
    categories: db.categories,
    assets: db.assets,
    balances: db.assets.map(read),
  }
}

export function balanceMonth(db: Database, points: readonly DataPoint[], month: string): BalanceMonth {
  const { months, read } = balanceWindow(points, month, 6)
  return {
    month,
    history_months: months,
    persons: db.persons.map(({ id, name }) => ({ id, name })),
    categories: db.categories.map(({ id, name, color, type, icon }) => ({ id, name, color, type, ...(icon && { icon }) })),
    entries: db.assets.filter(asset => !asset.archived).map(asset => ({
      ...read(asset),
      name: asset.name,
      ...(asset.icon && { icon: asset.icon }),
      category_id: asset.category_id,
      person_id: asset.person_id,
    })),
  }
}
