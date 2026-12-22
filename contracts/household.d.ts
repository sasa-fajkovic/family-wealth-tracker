import type { ItemRole } from '../server/src/shared/itemRoles.js'
import type { IconId } from '../server/src/shared/icons.js'

export type { IconId }

export interface Category {
  item_role?: ItemRole
  icon?: IconId | null
  id: string
  name: string
  projected_yearly_growth: number
  color: string
  type: 'asset' | 'cash-inflow' | 'liability' | 'expense'
  include_in_current_wealth?: boolean
  include_in_projections?: boolean
}

export interface Expense {
  id: string
  name: string
  category_id: string
  icon?: IconId | null
  icon_color?: string | null
}

export interface HouseholdExpense extends Expense {
  linked: boolean
  payments: { id: string; amount_cents: number }[]
}

export interface AccountReference {
  kind: 'iban' | 'trading' | 'depot'
  institution?: string
  number: string
}

export interface Person {
  id: string
  name: string
  accounts?: AccountReference[]
}

export interface Asset {
  property_id?: string | null
  icon?: IconId | null
  icon_color?: string | null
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

export type HouseholdPlan =
  | { status: 'scheduled'; id: string; amount_cents: number }
  | { status: 'upcoming'; month: string }
  | { status: 'skipped' }

export interface MonthlyBalance {
  plan?: HouseholdPlan
  span?: { months: string[]; values: (number | null)[] }
  asset_id: string
  active: boolean
  value: number | null
  previous: Pick<DataPoint, 'year_month' | 'value'> | null
  history: (number | null)[]
}

export interface BalanceEntry extends MonthlyBalance {
  icon?: IconId | null
  icon_color?: string | null
  name: string
  category_id: string
  person_id: string
}

export interface HouseholdMonth {
  expenses?: HouseholdExpense[]
  property_expenses?: { id: string; property_id: string; label: string; amount_cents: number }[]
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
  categories: (Pick<Category, 'id' | 'name' | 'color' | 'icon'> & { type: Exclude<Category['type'], 'expense'> })[]
  entries: BalanceEntry[]
}
