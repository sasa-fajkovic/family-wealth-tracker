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

export function itemRole(group?: Group): ItemRole {
  if (!group) return 'name'
  if (group.item_role) return group.item_role
  const name = group.name.trim().toLowerCase()
  if (group.type === 'asset') {
    if (/^(real estate|propert(y|ies)|apartments?|homes?|rental properties)$/.test(name)) return 'property'
    if (/\b(accounts?|investments?|savings|cash|banking)\b/.test(name)) return 'account'
  }
  if (group.type === 'cash-inflow') {
    if (/\b(salar(y|ies)|wages?|employment)\b/.test(name)) return 'employer'
    if (/\b(freelanc(e|ing)|side business|self-employed)\b/.test(name)) return 'client'
  }
  if (group.type === 'liability' && /\b(mortgages?|loans?)\b/.test(name)) return 'loan'
  return 'name'
}

export function properties<T extends { category_id: string }>(categories: (Group & { id: string })[], items: T[]) {
  const ids = new Set(categories.filter(c => c.type === 'asset' && itemRole(c) === 'property').map(c => c.id))
  return items.filter(item => ids.has(item.category_id))
}
