import type { Asset } from '../../../contracts/household.js'

export function isActiveItem(item: Pick<Asset, 'archived' | 'closed_at'>, month: string) {
  return !item.archived && (!item.closed_at || item.closed_at >= month)
}

export function acceptsMonthlyEntry(item: Asset, month: string) {
  return isActiveItem(item, month) && (!item.show_from || item.show_from <= month)
    && (!item.show_until || item.show_until >= month)
}

export function sharesName(items: readonly Asset[], { id, name, person_id }: Asset) {
  return items.some(other => other.id !== id && other.name === name && other.person_id !== person_id)
}
