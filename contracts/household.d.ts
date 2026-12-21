import type { IconId } from '../server/src/shared/icons.js'

export type { IconId }

export interface Category {
  icon?: IconId | null
  id: string
  name: string
  projected_yearly_growth: number
  color: string
  type: 'asset' | 'cash-inflow' | 'liability'
  include_in_current_wealth?: boolean
  include_in_projections?: boolean
}

export interface Person {
  id: string
  name: string
}

export interface Asset {
  icon?: IconId | null
  archived?: boolean
  id: string
  name: string
  category_id: string
  projected_yearly_growth: number | null
  notes?: string
  include_in_current_wealth?: boolean | null
  include_in_projections?: boolean | null
  closed_at?: string | null
  person_id: string
  created_at: string
  show_from?: string
  show_until?: string
}

export interface DataPoint {
  id: string
  asset_id: string
  year_month: string
  value: number
  notes?: string
  created_at: string
  updated_at: string
}

export interface AssetDetails extends Asset {
  effective_include_in_current_wealth?: boolean
  effective_include_in_projections?: boolean
}

export interface MonthlyBalance {
  asset_id: string
  active: boolean
  value: number | null
  previous: Pick<DataPoint, 'year_month' | 'value'> | null
  history: (number | null)[]
}

export interface BalanceEntry extends MonthlyBalance {
  icon?: IconId | null
  name: string
  category_id: string
  person_id: string
}

export interface HouseholdMonth {
  month: string
  history_months: string[]
  persons: Person[]
  categories: Category[]
  assets: Asset[]
  balances: MonthlyBalance[]
}

export interface BalanceMonth {
  month: string
  history_months: string[]
  persons: Person[]
  categories: Pick<Category, 'id' | 'name' | 'type' | 'color' | 'icon'>[]
  entries: BalanceEntry[]
}
