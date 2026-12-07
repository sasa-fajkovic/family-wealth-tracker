import type { BudgetBucket, BudgetMonth, BudgetOccurrence, BudgetTerms } from './budget'

export type Provider = 'n26' | 'tr'
export type Allocation =
  | { kind: 'occurrence'; occurrence_id: string; plan_month: string }
  | { kind: 'manual_item'; item_id: string }
  | { kind: 'income'; category: string }
  | { kind: 'expense'; category: string; bucket?: 'fixed' | 'flexible' }
export type Decision = Allocation | { kind: 'unreviewed' | 'excluded' }
  | { kind: 'transfer'; counterpart_id: string }
  | { kind: 'refund'; original_id: string; part?: number }
  | { kind: 'split'; parts: { amount_cents: number; target: Allocation }[] }
export interface Actual extends BudgetTerms {
  id: string
  date: string
  source_id: string | null
  occurrence_id: string | null
  manual_id: string | null
  refund_of: string | null
}
export interface Source {
  id: string
  provider: Provider
  owner_id: string
  account_id: string
  date: string | null
  amount_cents: number | null
  amount_text: string
  currency: string
  label: string
  type: string
  reference: string
  counterparty: string
  transaction_id: string | null
  issue: string | null
  activity: 'cash' | 'funding' | 'investment' | 'refund' | 'unknown'
  decision: Decision
  matches: { occurrence_id: string; plan_month: string; label: string; category: string; bucket: BudgetBucket }[]
}
export interface CategoryReview {
  category: string
  mode: 'total' | 'items'
  total_cents: number | null
  itemized_cents: number | null
  actual_cents: number | null
  planned_cents: number
  variance_cents: number | null
  detail_ids: string[]
  approximate?: boolean
  complete: boolean
  covered_occurrence_ids: string[]
}
export interface ReviewOccurrence extends BudgetOccurrence {
  covered_by_category: boolean
  actual: Actual | null
  variance_cents: number | null
}
export interface MonthReview {
  revision: string
  month: string
  occurrences: ReviewOccurrence[]
  categories: CategoryReview[]
  actuals: Actual[]
  sources: Source[]
  totals: { planned: BudgetMonth['totals']; confirmed: Record<keyof BudgetMonth['totals'], number | null> }
  coverage: { cash_balance_status: 'unknown'; accounts: { account_id: string; owner_id: string; provider: Provider; scope: 'partial' | 'activity-export' }[] }
  unresolved_sources: number
  unresolved_occurrences: number
  unresolved_categories: number
}
export interface ManualItem extends BudgetTerms { id: string; date: string; occurrence_id?: string }
export interface ReviewState {
  revision: string
  ledger: { manual: ManualItem[]; sources: Source[]; imports: { id: string; account_id: string; provider: Provider; owner_id: string }[] }
}
export type Change =
  | { kind: 'occurrence'; occurrence_id: string; plan_month: string; date: string; amount_cents: number }
  | { kind: 'undo_occurrence'; occurrence_id: string }
  | ({ kind: 'item'; id: string; date: string } & BudgetTerms)
  | { kind: 'undo_item'; id: string }
  | { kind: 'category'; month: string; category: string; mode: 'items' | 'total'; total_cents: number | null; approximate?: boolean; complete?: boolean; covered_occurrence_ids?: string[] }
  | { kind: 'classify'; source_id: string; decision: Decision }
export interface StatementUpload { owner_id: string; account_id: string; provider: Provider; csv: string }
export interface PreviewRow extends Source {
  row: number
  status: 'new' | 'ambiguous' | 'duplicate' | 'conflict' | 'unsupported'
  proposals: Decision[]
  existing: { id: string; label: string; date: string | null; amount_cents: number | null; decision: Decision } | null
}
export interface StatementPreview {
  revision: string
  fingerprint: string
  already_applied: boolean
  coverage: 'partial' | 'activity-export'
  rows: PreviewRow[]
}
export interface Choice { row: number; action: 'accept' | 'skip' | 'replace' | 'additional'; decision?: Decision }
export type ReviewTarget = { kind: 'occurrence'; row: ReviewOccurrence } | { kind: 'category'; category?: CategoryReview; intent?: 'finish' | 'reopen' }
  | { kind: 'item'; item?: Actual } | { kind: 'source'; source: Source }
