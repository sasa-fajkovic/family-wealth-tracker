import type { Asset, Category, Person } from '../../../contracts/household'
export type { IconId, Category, Person, Asset, DataPoint, BalanceMonth, HouseholdMonth } from '../../../contracts/household'

// ── API Request Payloads ───────────────────────────────────────────────────────
// Used by the API client create/update functions.

export type CreateCategoryPayload = Omit<Category, 'id' | 'item_role'>
export type UpdateCategoryPayload = CreateCategoryPayload

export type UpdateAssetPayload = Omit<Asset, 'id' | 'created_at' | 'show_from' | 'show_until'> & { show_from?: string | null; show_until?: string | null }
export type CreateAssetPayload = Omit<UpdateAssetPayload, 'archived' | 'closed_at'>

export type CreatePersonPayload = Omit<Person, 'id'>
export type UpdatePersonPayload = CreatePersonPayload

export type * from '../../../contracts/insights'
