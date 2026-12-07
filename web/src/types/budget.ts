export type BudgetBucket = 'income' | 'fixed' | 'flexible'
export type Frequency = 'monthly' | 'quarterly' | 'yearly'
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
}
export interface BudgetRule {
  id: string
  frequency: Frequency
  revisions: BudgetRevision[]
  exceptions: (BudgetAdjustment | { month: string; skip: true })[]
  end_from?: string
}
export interface OneOff extends BudgetTerms {
  id: string
  timing: Timing
}
export interface BudgetState {
  revision: string
  budget: { rules: BudgetRule[]; one_offs: OneOff[] }
}
export interface BudgetOccurrence extends BudgetTerms {
  id: string
  source: 'rule' | 'override' | 'one-off'
  month: string
  scheduled_month: string
  date: string | null
  confidence: Confidence | null
}
export interface BudgetMonth {
  month: string
  occurrences: BudgetOccurrence[]
  totals: Record<`${BudgetBucket}_cents` | 'remaining_cents', number>
}
export type BudgetTarget =
  | { kind: 'new-rule' | 'new-one-off'; month: string }
  | { kind: 'occurrence'; row: BudgetOccurrence }
  | { kind: 'skipped'; month: string; ruleId: string }
