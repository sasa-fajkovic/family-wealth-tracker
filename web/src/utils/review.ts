import type { Decision, ReviewOccurrence, Source } from '../types/review'
import { budgetMoney } from './budget'
import { formatDay } from './format'

export const providerNames = { n26: 'N26', tr: 'Trade Republic' }
export const decisionNames: Record<Decision['kind'], string> = {
  unreviewed: 'Unresolved', excluded: 'Excluded', occurrence: 'Planned occurrence', manual_item: 'Manual item',
  income: 'Income', expense: 'Expense', transfer: 'Household transfer', refund: 'Linked refund', split: 'Split allocation',
}
export function confirmedProgress(occurrences: Pick<ReviewOccurrence, 'actual'>[]) {
  const done = occurrences.filter(row => row.actual).length
  return { done, total: occurrences.length, label: `${done} of ${occurrences.length} confirmed` }
}
export function decisionLabel(d: Decision) {
  if (d.kind === 'income' || d.kind === 'expense') return `${decisionNames[d.kind]} · ${d.category}`
  if (d.kind === 'split') return `Split · ${d.parts.length} allocations`
  return decisionNames[d.kind]
}
export function sourceAmount(s: Pick<Source, 'amount_cents' | 'amount_text' | 'currency'>) {
  return s.amount_cents === null ? `${s.amount_text} ${s.currency}` : budgetMoney(s.amount_cents)
}
export function sourceCaption(s: Source) {
  return `${s.date ? formatDay(s.date) : 'Undated'} · ${s.label} · ${sourceAmount(s)} · ${s.account_id}`
}

export function incompleteDecision(d: Decision): boolean {
  switch (d.kind) {
    case 'expense':
    case 'income': return !d.category.trim()
    case 'occurrence': return !d.occurrence_id
    case 'manual_item': return !d.item_id
    case 'transfer': return !d.counterpart_id
    case 'refund': return !d.original_id
    case 'split': return d.parts.some(p => p.amount_cents <= 0 || incompleteDecision(p.target))
    default: return false
  }
}
