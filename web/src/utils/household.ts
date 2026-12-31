import type { Category } from '../types'

export { isActiveInMonth, isActiveItem, isPocketOpen, resolveInclusion } from '../../../server/src/shared/household.ts'

export function assetsIn<T extends { category_id: string }>(categories: Category[], items: T[]) {
  const ids = new Set(categories.filter(({ type }) => type === 'asset').map(({ id }) => id))
  return items.filter(item => ids.has(item.category_id))
}
