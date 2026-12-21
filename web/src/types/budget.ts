import type { BudgetBucket, BudgetOccurrence } from '../../../contracts/budget'
export type * from '../../../contracts/budget'

export type BudgetSection = 'income' | 'costs'
export type BudgetTarget =
  | { kind: 'new-rule'; month: string; day?: number; defaults?: { bucket: BudgetBucket; category?: string } }
  | { kind: 'new-one-off'; month: string }
  | { kind: 'occurrence'; row: BudgetOccurrence }
  | { kind: 'skipped'; month: string; ruleId: string }
