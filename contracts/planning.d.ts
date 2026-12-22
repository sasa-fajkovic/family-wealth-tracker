import type { Person } from './household.js'

export type Owner = string | null
export interface PropertyScenario {
  enabled: boolean
  owner_id: Owner
  deposit_month: string | null
  deposit_cents: number
  closing_month: string | null
  price_cents: number
  value_cents: number
  annual_growth_pct: number
  loan_month: string | null
  loan_cents: number
  loan_interest_pct: number
  monthly_principal_cents: number
  rent_month: string | null
  monthly_rent_cents: number
  rent_rule_id: string | null
}
export interface ScenarioPlan {
  as_of: string
  years: number
  include_budget: boolean
  cash_pct: number
  investment_pct: number
  investment_growth_pct: number
  cash_asset_ids: string[]
  excluded_budget_sources: string[]
  budget_owners: { source: string; owner_id: Owner }[]
  property: PropertyScenario
  vsop: { enabled: boolean; owner_id: Owner; month: string | null; payout_cents: number }
  transfers: { id: string; month: string; from_owner: Owner; to_owner: Owner; amount_cents: number; destination: 'cash' | 'investments' }[]
}
export interface PlanState {
  revision: string
  plan: ScenarioPlan
  persons: Person[]
  current_month: string
  cash_options: { id: string; label: string; owner_id: string }[]
  sources: { key: string; label: string; income_rule: boolean }[]
}
export interface Balances {
  funding_gap_cents: number
  cash_cents: number
  investments_cents: number
  unallocated_cents: number
  recorded_assets_cents: number
  recorded_debt_cents: number
  property_cents: number
  deposit_cents: number
  loan_cents: number
  net_worth_cents: number
}
export type ScenarioEventKind =
  | 'scenarioLoanInterest'
  | 'scenarioLoanPrincipal'
  | 'scenarioLoanDraw'
  | 'scenarioPurchaseDeposit'
  | 'scenarioPurchaseClosing'
  | 'scenarioExpectedRent'
  | 'scenarioContingentVsopPayout'
  | 'scenarioTransferOut'
  | 'scenarioTransferToCash'
  | 'scenarioTransferToInvestments'

export interface Simulation {
  as_of: string
  opening: Balances
  recorded: { id: string; label: string; owner_id: Owner; observation_month: string | null; amount_cents: number | null; bucket: 'recorded_debt_cents' | 'cash_cents' | 'recorded_assets_cents' }[]
  months: (Balances & { month: string; expected_flow_cents: number; events: { kind?: ScenarioEventKind; label: string; owner_id: Owner; amount_cents: number }[] })[]
  ignored_future_points: number
  missing_opening: number
}
