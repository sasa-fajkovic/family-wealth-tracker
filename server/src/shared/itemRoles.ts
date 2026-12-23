export const itemRoles = ['name', 'property', 'account', 'employer', 'client', 'loan'] as const
export type ItemRole = typeof itemRoles[number]
