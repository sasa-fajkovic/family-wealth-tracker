import type { Pocket } from '../../../contracts/budget.js'
import type { Asset, Category } from '../../../contracts/household.js'

export function isActiveInMonth(item: Pick<Asset, 'closed_at'>, month: string) {
  return !item.closed_at || month <= item.closed_at
}

export function isPocketOpen({ open_from, closed_at }: Pick<Pocket, 'open_from' | 'closed_at'>, month: string) {
  return open_from <= month && isActiveInMonth({ closed_at }, month)
}

export function isActiveItem(item: Pick<Asset, 'archived' | 'closed_at'>, month: string) {
  return !item.archived && isActiveInMonth(item, month)
}

export function acceptsMonthlyEntry(item: Asset, month: string) {
  return isActiveItem(item, month) && (!item.show_from || item.show_from <= month)
    && (!item.show_until || item.show_until >= month)
}

export function resolveInclusion(
  asset: Pick<Asset, 'include_in_current_wealth' | 'include_in_projections'>,
  category: Pick<Category, 'type' | 'include_in_current_wealth' | 'include_in_projections'> | undefined,
) {
  const wealth = category?.type !== 'cash-inflow' && category?.type !== 'expense'
  return {
    effective_include_in_current_wealth: wealth && (asset.include_in_current_wealth ?? category?.include_in_current_wealth ?? true),
    effective_include_in_projections: wealth && (asset.include_in_projections ?? category?.include_in_projections ?? true),
  }
}

export function sharesName(items: readonly Asset[], { id, name, person_id }: Asset) {
  return items.some(other => other.id !== id && other.name === name && other.person_id !== person_id)
}
