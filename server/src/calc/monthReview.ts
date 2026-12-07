import { budgetMonth } from './budget.js'
import { payments } from './ledger.js'
import type { Budget } from '../models/budget.js'
import type { Ledger } from '../models/review.js'

export function monthReview(plan: Budget, ledger: Ledger, month: string) {
  const planned = budgetMonth(plan, month)
  const all = payments(ledger)
  const byOccurrence = new Map(all.filter(p => p.occurrence_id).map(p => [p.occurrence_id, p]))
  const occurrences = planned.occurrences.map(row => {
    const actual = byOccurrence.get(row.id) ?? null
    const control = ledger.categories.find(c => c.month === month && c.category === row.category)
    const covered_by_category = row.bucket === 'flexible' && !!control?.covered_occurrence_ids?.includes(row.id) &&
      (control.mode === 'total' || control.complete === true)
    return { ...row, actual, covered_by_category, variance_cents: actual ? actual.amount_cents - row.amount_cents : null }
  })
  const actuals = all.filter(p => p.date.startsWith(month))
  const sources = ledger.sources.filter(s => !s.date || s.date.startsWith(month))
  const flexible = planned.occurrences.filter(p => p.bucket === 'flexible')
  const details = actuals.filter(p => p.bucket === 'flexible')
  const controls = ledger.categories.filter(c => c.month === month)
  const names = new Set([...flexible, ...details, ...controls].map(p => p.category))
  const categories = [...names].sort().map(category => {
    const control = controls.find(c => c.category === category)
    const mode = control?.mode ?? 'items'
    const items = details.filter(p => p.category === category)
    const itemized_cents = items.length || control?.complete ? items.reduce((sum, p) => sum + p.amount_cents, 0) : null
    const total_cents = control?.total_cents ?? null
    const actual_cents = mode === 'total' ? total_cents : itemized_cents
    const planned_cents = flexible.filter(p => p.category === category).reduce((sum, p) => sum + p.amount_cents, 0)
    return { category, mode, complete: control?.complete ?? false, covered_occurrence_ids: control?.covered_occurrence_ids ?? [], approximate: control?.approximate ?? false, total_cents, itemized_cents, actual_cents, planned_cents,
      variance_cents: actual_cents === null ? null : actual_cents - planned_cents, detail_ids: items.map(p => p.id) }
  })
  function sum(bucket: 'income' | 'fixed') {
    const items = actuals.filter(p => p.bucket === bucket)
    return items.length ? items.reduce((sum, p) => sum + p.amount_cents, 0) : null
  }
  const knownFlexible = categories.flatMap(c => c.actual_cents === null ? [] : [c.actual_cents])
  const confirmed = { income_cents: sum('income'), fixed_cents: sum('fixed'),
    flexible_cents: knownFlexible.length ? knownFlexible.reduce((sum, n) => sum + n, 0) : null }
  const unresolved_sources = sources.filter(s => s.decision.kind === 'unreviewed').length
  const unresolved_occurrences = occurrences.filter(p => !p.actual && !p.covered_by_category).length
  const unresolved_categories = categories.filter(c => c.mode === 'items' && !c.complete).length
  const remaining_cents = !unresolved_sources && !unresolved_occurrences && !unresolved_categories && confirmed.income_cents !== null &&
    confirmed.fixed_cents !== null && confirmed.flexible_cents !== null
    ? confirmed.income_cents - confirmed.fixed_cents - confirmed.flexible_cents : null
  const accounts = new Map(ledger.imports.map(b => [b.account_id, { account_id: b.account_id, owner_id: b.owner_id,
    provider: b.provider, scope: b.provider === 'tr' ? 'partial' : 'activity-export' }]))
  return { month, occurrences, categories, actuals, sources, coverage: { cash_balance_status: 'unknown', accounts: [...accounts.values()] },
    totals: { planned: planned.totals, confirmed: { ...confirmed, remaining_cents } }, unresolved_sources, unresolved_occurrences, unresolved_categories }
}

export function validateReviewVariances(plan: Budget, ledger: Ledger) {
  if (!ledger.sources.some(s => s.decision.kind === 'refund')) return
  const byMonth = new Map<string, Map<string, number>>()
  for (const payment of payments(ledger)) {
    if (payment.bucket !== 'flexible') continue
    const month = payment.date.slice(0, 7)
    const categories = byMonth.get(month) ?? new Map<string, number>()
    categories.set(payment.category, (categories.get(payment.category) ?? 0) + payment.amount_cents)
    byMonth.set(month, categories)
  }
  for (const [month, categories] of byMonth) {
    const credits = [...categories].filter(([category, amount]) => amount < 0 &&
      !ledger.categories.some(c => c.month === month && c.category === category && c.mode === 'total'))
    if (!credits.length) continue
    const rows = budgetMonth(plan, month).occurrences
    for (const [category, amount] of credits) {
      const expected = rows.reduce((sum, r) => sum + (r.bucket === 'flexible' && r.category === category ? r.amount_cents : 0), 0)
      if (!Number.isSafeInteger(amount - expected)) throw new RangeError('Category variance exceeds safe integer cents')
    }
  }
}
