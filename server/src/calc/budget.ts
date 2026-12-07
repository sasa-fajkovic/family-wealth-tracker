import { daysInMonth, isScheduled } from '../models/budget.js'
import type { Budget, BudgetTerms, BudgetTiming } from '../models/budget.js'

type Rule = Budget['rules'][number]
type Source = 'rule' | 'override' | 'one-off'

function occurrence(id: string, source: Source, scheduledMonth: string, terms: BudgetTerms, timing: BudgetTiming) {
  const { label, category, bucket, amount_cents } = terms
  const { month, due } = timing
  const day = due && Math.min(due.day, daysInMonth(month))
  return {
    id, source, scheduled_month: scheduledMonth, month, label, category, bucket, amount_cents,
    date: day ? month + '-' + String(day).padStart(2, '0') : null,
    confidence: due?.confidence ?? null,
  }
}

function ruleOccurrences(rule: Rule, month: string) {
  const revisions = [...rule.revisions].reverse()
  const exceptions = new Map(rule.exceptions.map(e => [e.month, e]))
  const origins = new Set([month])
  for (const edit of rule.exceptions) {
    if ('timing' in edit && edit.timing?.month === month) origins.add(edit.month)
  }
  const rows = []
  for (const origin of origins) {
    if ((rule.end_from && origin >= rule.end_from) || !isScheduled(rule.revisions[0].effective_from, rule.frequency, origin)) continue
    const edit = exceptions.get(origin)
    if (edit && 'skip' in edit) continue
    const revision = revisions.find(r => r.effective_from <= origin)!
    const timing = edit?.timing ?? { month: origin, due: revision.due }
    if (timing.month !== month) continue
    rows.push(occurrence(`rule:${rule.id}:${origin}`, edit ? 'override' : 'rule', origin, { ...revision, ...edit }, timing))
  }
  return rows
}

export function budgetMonth(budget: Budget, month: string) {
  const occurrences = budget.rules.flatMap(rule => ruleOccurrences(rule, month))
  for (const item of budget.one_offs) {
    if (item.timing.month === month) {
      occurrences.push(occurrence(`one-off:${item.id}`, 'one-off', month, item, item.timing))
    }
  }
  occurrences.sort((a, b) => (a.date ?? '9999-99-99').localeCompare(b.date ?? '9999-99-99', 'en') || a.id.localeCompare(b.id, 'en'))
  const totals = { income_cents: 0, fixed_cents: 0, flexible_cents: 0, remaining_cents: 0 }
  for (const row of occurrences) {
    const key = `${row.bucket}_cents` as const
    totals[key] += row.amount_cents
  }
  totals.remaining_cents = totals.income_cents - totals.fixed_cents - totals.flexible_cents
  return { month, occurrences, totals }
}
