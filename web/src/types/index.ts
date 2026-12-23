import type { ItemRole } from '../../../server/src/shared/itemRoles.js'
import type { IconId } from '../../../contracts/household'
export type { IconId, Category, Person, AssetDetails as Asset, DataPoint, BalanceMonth, HouseholdMonth } from '../../../contracts/household'

// ── API Request Payloads ───────────────────────────────────────────────────────
// Used by the API client create/update functions.

export interface CreateCategoryPayload {
  item_role?: ItemRole
  icon?: IconId | null
  include_in_current_wealth?: boolean
  include_in_projections?: boolean
  name: string
  projected_yearly_growth: number
  color: string
  type: 'asset' | 'cash-inflow' | 'liability' | 'expense'
}

export interface UpdateCategoryPayload {
  item_role?: ItemRole
  icon?: IconId | null
  include_in_current_wealth?: boolean
  include_in_projections?: boolean
  name: string
  projected_yearly_growth: number
  color: string
  type: 'asset' | 'cash-inflow' | 'liability' | 'expense'
}

export interface CreateAssetPayload {
  property_id?: string | null
  icon?: IconId | null
  icon_color?: string | null
  include_in_current_wealth?: boolean | null
  include_in_projections?: boolean | null
  name: string
  category_id: string
  projected_yearly_growth: number | null
  notes?: string
  person_id: string
  expected_end?: string | null
  show_from?: string | null   // YYYY-MM or null/undefined to clear
  show_until?: string | null
}

export interface UpdateAssetPayload {
  property_id?: string | null
  archived?: boolean
  icon?: IconId | null
  icon_color?: string | null
  closed_at?: string | null
  expected_end?: string | null
  include_in_current_wealth?: boolean | null
  include_in_projections?: boolean | null
  name: string
  category_id: string
  projected_yearly_growth: number | null
  notes?: string
  person_id: string
  show_from?: string | null
  show_until?: string | null
}

export type CreatePersonPayload = Omit<import('../../../contracts/household').Person, 'id'>
export type UpdatePersonPayload = CreatePersonPayload

export type * from '../../../contracts/insights'
