import type { BudgetIcon, CategoryIcon } from '../server/src/shared/budgetIcons.js'
export type { BudgetIcon, CategoryIcon } from '../server/src/shared/budgetIcons.js'

export type BudgetBucket = 'income' | 'fixed' | 'flexible'
export type Frequency = 'weekly' | 'monthly' | 'quarterly' | 'yearly'
export type Confidence = 'known' | 'estimated'
export interface DueDay {
  day: number
  confidence: Confidence
}
export interface Timing {
  month: string
  due?: DueDay
}
export interface BudgetTerms {
  property_id?: string | null
  label: string
  category: string
  bucket: BudgetBucket
  amount_cents: number
}
export interface BudgetRevision extends BudgetTerms {
  effective_from: string
  due?: DueDay
}
export interface BudgetAdjustment extends Partial<BudgetTerms> {
  month: string
  timing?: Timing
  active?: true
}
export interface BudgetRule {
  expense_id?: string
  id: string
  asset_id?: string
  icon?: BudgetIcon
  frequency: Frequency
  first_date?: string
  pauses?: { from: string; until: string }[]
  revisions: BudgetRevision[]
  exceptions: (BudgetAdjustment | { month: string; skip: true })[]
  end_from?: string
}
export interface OneOff extends BudgetTerms {
  expense_id?: string
  id: string
  icon?: BudgetIcon
  timing: Timing
}
export interface PocketTarget { month: string; amount_cents: number }
export type PocketOverride = (PocketTarget & { active?: true }) | { month: string; skip: true }
export interface PocketArchive { from: string; until?: string }
export interface PocketMovement { id: string; date: string; amount_cents: number; note: string }
export interface Pocket {
  id: string
  name: string
  targets: PocketTarget[]
  overrides: PocketOverride[]
  movements: PocketMovement[]
  archives?: PocketArchive[]
}
export interface PocketPlan {
  id: string
  name: string
  archived_from?: string
  target_cents: number
  usual_cents: number
}
export interface MonthlyPocket extends PocketPlan {
  opening_cents: number
  deposits_cents: number
  withdrawals_cents: number
  balance_cents: number
}
export interface BudgetCategory {
  name: string
  effective_from: string
  end_from?: string
}
export type MonthOrigin =
  | { kind: 'import' | 'estimate'; detail: string }
  | { kind: 'copy'; from: string; carry: boolean }
export interface Budget {
  origins?: Record<string, MonthOrigin>
  rules: BudgetRule[]
  one_offs: OneOff[]
  pockets?: Pocket[]
  category_icons?: CategoryIcon[]
  cost_categories?: BudgetCategory[]
  income_categories?: BudgetCategory[]
}
export interface BudgetState {
  revision: string
  budget: Budget
}
export interface BudgetSave extends BudgetState {
  delete_pocket_id?: string
  delete_rule_id?: string
}
export interface MonthlyLink {
  month: string
  amount_cents: number
  initial_value?: number
}
export interface IncomeReceipt {
  revision: string
  rule_id: string
  month: string
  amount_cents: number
  previous: { id: string; updated_at: string } | null
}
export type HouseholdLink = {
  asset_id: string
  closed_at?: string
  name: string
  owner_id: string
  owner: string
} & (
  | { kind: 'income'; expected_cents: number; received_cents: number | null; receipt: IncomeReceipt['previous']; archived: boolean }
  | { kind: 'debt'; balance_cents: number | null; balance_month: string | null }
)
export interface BudgetOccurrence extends BudgetTerms {
  link?: HouseholdLink
  id: string
  icon?: BudgetIcon
  plan_id: string
  source_id: string
  source: 'rule' | 'override' | 'one-off'
  month: string
  scheduled_month: string
  date: string | null
  confidence: Confidence | null
}
export interface MonthlyFigures {
  month: string
  unallocated_cents: number
  totals: Record<`${BudgetBucket}_cents` | 'remaining_cents', number>
}
export interface MonthPlan<T extends PocketPlan = PocketPlan> extends MonthlyFigures {
  origin?: MonthOrigin
  pockets: T[]
  archived_pockets: (T & { archived_from: string })[]
  occurrences: BudgetOccurrence[]
}
export type BudgetMonth = MonthPlan<MonthlyPocket>
export interface BudgetSnapshot {
  state: BudgetState
  month: BudgetMonth
  copy_from?: string
}
export interface PlanSummary extends MonthlyFigures {
  has_plan: boolean
  categories: { category: string; amount_cents: number; icon?: BudgetIcon }[]
}
export interface BudgetOverview {
  month: MonthPlan
  history: PlanSummary[]
  following: BudgetOccurrence[]
}
export type MonthAction = { month: string } & (
  { kind: 'clear' } | { kind: 'copy'; from: string; carry: boolean; selected?: string[] }
)
export type BudgetMonthAction = MonthAction & { revision: string }
export type MonthActionMode = 'preview' | 'apply'
