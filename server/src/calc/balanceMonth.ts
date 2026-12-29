import type { BalanceMonth, HouseholdMonth, MonthlyBalance } from '../../../contracts/household.js'
import type { Asset, Database, DataPoint } from '../models/index.js'
import { acceptsMonthlyEntry, isActiveItem } from '../shared/household.js'
import { ObservationIndex } from './observations.js'
import { monthRange } from './utils.js'

function balanceReader(points: readonly DataPoint[], month: string) {
  const index = new ObservationIndex(points)
  return (asset: Asset): MonthlyBalance => {
    let previous: DataPoint | undefined
    const recorded = new Map<string, number>()
    for (const point of index.history(asset.id)) {
      if (point.year_month > month) break
      if (point.year_month < month) previous = point
      recorded.set(point.year_month, point.value)
    }
    const [first] = recorded.keys()
    const span = first && monthRange(first, isActiveItem(asset, month) || recorded.has(month) ? month : previous!.year_month)
    const planned = asset.expected_end ? index.after(asset.id, month).map(({ year_month, value }) => ({ year_month, value })) : []
    return {
      asset_id: asset.id,
      active: acceptsMonthlyEntry(asset, month),
      value: recorded.get(month) ?? null,
      previous: previous ? { year_month: previous.year_month, value: previous.value } : null,
      ...(span && { span: { months: span, values: span.map(key => recorded.get(key) ?? null) } }),
      ...(planned.length && { planned }),
    }
  }
}

export function householdMonth(db: Database, points: readonly DataPoint[], month: string): HouseholdMonth {
  const read = balanceReader(points, month)
  const expenses = (db.budget?.months[month]?.costs ?? []).flatMap(({ id, property_id, person_id, name, amount_cents }) =>
    property_id ? [{ id, property_id, ...(person_id && { person_id }), label: name, amount_cents }] : [])
  return {
    month,
    ...(expenses.length && { property_expenses: expenses }),
    persons: db.persons.map(({ id, name }) => ({ id, name })),
    categories: db.categories,
    assets: db.assets,
    balances: db.assets.map(read),
  }
}

export function balanceMonth(db: Database, points: readonly DataPoint[], month: string): BalanceMonth {
  const read = balanceReader(points, month)
  const categories = db.categories.flatMap(({ id, name, color, type, icon }) =>
    type === 'asset' || type === 'liability' ? [{ id, name, color, type, ...(icon && { icon }) }] : [])
  const shown = new Set(categories.map(category => category.id))
  return {
    month,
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
