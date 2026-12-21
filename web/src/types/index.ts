import type { IconId } from '../../../contracts/household'
export type { IconId, Category, Person, AssetDetails as Asset, DataPoint, BalanceMonth, HouseholdMonth } from '../../../contracts/household'

// ── API Request Payloads ───────────────────────────────────────────────────────
// Used by the API client create/update functions.

export interface CreateCategoryPayload {
  icon?: IconId | null
  include_in_current_wealth?: boolean
  include_in_projections?: boolean
  name: string
  projected_yearly_growth: number
  color: string
  type: 'asset' | 'cash-inflow' | 'liability'
}

export interface UpdateCategoryPayload {
  icon?: IconId | null
  include_in_current_wealth?: boolean
  include_in_projections?: boolean
  name: string
  projected_yearly_growth: number
  color: string
  type: 'asset' | 'cash-inflow' | 'liability'
}

export interface CreateAssetPayload {
  icon?: IconId | null
  include_in_current_wealth?: boolean | null
  include_in_projections?: boolean | null
  name: string
  category_id: string
  projected_yearly_growth: number | null
  notes?: string
  person_id: string
  show_from?: string | null   // YYYY-MM or null/undefined to clear
  show_until?: string | null
}

export interface UpdateAssetPayload {
  archived?: boolean
  icon?: IconId | null
  closed_at?: string | null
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

export interface CreatePersonPayload {
  name: string
}

export interface UpdatePersonPayload {
  name: string
}

export type * from '../../../contracts/insights'
