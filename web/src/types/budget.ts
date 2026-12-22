import type { BudgetBucket, BudgetOccurrence } from '../../../contracts/budget'
export type * from '../../../contracts/budget'

export type BudgetSection = 'income' | 'costs'
export type BudgetTarget =
  | { kind: 'new-rule'; month: string; day?: number; defaults?: { bucket: BudgetBucket; category?: string; assetId?: string; expenseId?: string } }
  | { kind: 'new-one-off'; month: string }
  | { kind: 'occurrence'; row: BudgetOccurrence; receive?: boolean }
  | { kind: 'skipped'; month: string; ruleId: string }
