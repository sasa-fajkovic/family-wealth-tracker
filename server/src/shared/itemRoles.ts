export const itemRoles = ['name', 'property', 'account', 'employer', 'client', 'loan'] as const
export type ItemRole = typeof itemRoles[number]
type Kind = 'asset' | 'cash-inflow' | 'liability' | 'expense'
type Group = { name: string; type: Kind; item_role?: ItemRole }

export const roleOptions: Record<Kind, ItemRole[]> = {
  expense: ['name'],
  asset: ['name', 'property', 'account'],
  'cash-inflow': ['name', 'employer', 'client'],
  liability: ['name', 'loan'],
}

export function isProperty({ name, type, item_role }: Group) {
  if (type !== 'asset') return false
  return item_role ? item_role === 'property' : /^(real estate|propert(y|ies)|apartments?|homes?|rental properties)$/i.test(name.trim())
}

export function properties<T extends { category_id: string }>(categories: (Group & { id: string })[], items: T[]) {
  const ids = new Set(categories.filter(isProperty).map(c => c.id))
  return items.filter(item => ids.has(item.category_id))
}
