import type { BudgetMonth, BudgetOccurrence, MonthPlan, PocketPlan } from '../../../contracts/budget.js'
import type { BudgetLinks } from './budgetLinks.js'
import { pocketArchive, ruleInEffect } from '../shared/budgetSchedule.js'
import { daysInMonth, isScheduled } from '../models/budget.js'
import type { Budget, BudgetTerms, BudgetTiming } from '../models/budget.js'

type Rule = Budget['rules'][number]
type Source = BudgetOccurrence['source']

function occurrence(sourceId: string, source: Source, scheduledMonth: string, terms: BudgetTerms & Pick<Rule, 'icon'>, timing: BudgetTiming, weekly = false): BudgetOccurrence {
  const { label, category, bucket, amount_cents } = terms
  const { month, due } = timing
  const day = due && Math.min(due.day, daysInMonth(month))
  const planId = source === 'one-off' ? 'one-off:' + sourceId : `rule:${sourceId}:${scheduledMonth}`
  const date = day ? month + '-' + String(day).padStart(2, '0') : null
  return {
    id: weekly ? `rule:${sourceId}:${date}` : planId, plan_id: planId, source_id: sourceId, source, scheduled_month: scheduledMonth, month, label, category, bucket, amount_cents,
    ...(terms.property_id && { property_id: terms.property_id }),
    ...(terms.icon && { icon: terms.icon }),
    date,
    confidence: due?.confidence ?? null,
  }
}

function weeklyDays(firstDate: string, month: string) {
  const offset = (new Date(firstDate).getUTCDay() - new Date(month + '-01').getUTCDay() + 7) % 7
  const first = firstDate.startsWith(month) ? Number(firstDate.slice(-2)) : 1 + offset
  const days = []
  for (let day = first; day <= daysInMonth(month); day += 7) days.push(day)
  return days
}

export function ruleActive(rule: Rule, month: string, edit = rule.exceptions.find(e => e.month === month)) {
  return isScheduled(rule.revisions[0].effective_from, rule.frequency, month)
    && (ruleInEffect(rule, month) || Boolean(edit && 'active' in edit && edit.active))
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
    const edit = exceptions.get(origin)
    if ((edit && 'skip' in edit) || !ruleActive(rule, origin, edit)) continue
    const revision = revisions.find(r => r.effective_from <= origin)!
    const source = edit ? 'override' : 'rule'
    const terms = { ...revision, ...edit, icon: rule.icon }
    if (rule.frequency === 'weekly') {
      for (const day of weeklyDays(rule.first_date!, month)) {
        rows.push(occurrence(rule.id, source, origin, terms, { month, due: { day, confidence: 'known' } }, true))
      }
      continue
    }
    const timing = edit?.timing ?? { month: origin, due: revision.due }
    if (timing.month !== month) continue
    rows.push(occurrence(rule.id, source, origin, terms, timing))
  }
  return rows
}

export function monthPayments(budget: Budget, month: string, resolve?: BudgetLinks) {
  const occurrences = budget.rules.flatMap(rule => {
    const rows = ruleOccurrences(rule, month)
    return resolve && rule.asset_id ? rows.map(row => resolve(rule, row)) : rows
  })
  for (const item of budget.one_offs) {
    if (item.timing.month === month) {
      occurrences.push(occurrence(item.id, 'one-off', month, item, item.timing))
    }
  }
  occurrences.sort((a, b) => (a.date ?? '9999-99-99').localeCompare(b.date ?? '9999-99-99', 'en') || a.id.localeCompare(b.id, 'en'))
  return occurrences
}

export function monthPlan(budget: Budget, month: string, resolve?: BudgetLinks): MonthPlan {
  const occurrences = monthPayments(budget, month, resolve)
  const totals = { income_cents: 0, fixed_cents: 0, flexible_cents: 0, remaining_cents: 0 }
  for (const row of occurrences) {
    const key = `${row.bucket}_cents` as const
    totals[key] += row.amount_cents
    if (!Number.isSafeInteger(totals[key])) throw new RangeError('Budget total exceeds safe cent precision')
  }
  totals.remaining_cents = totals.income_cents - totals.fixed_cents - totals.flexible_cents
  const started = (budget.pockets ?? []).flatMap(pocket => {
    const usual = [...pocket.targets].reverse().find(t => t.month <= month)
    if (!usual) return []
    const override = pocket.overrides.find(t => t.month === month)
    const skipped = override && 'skip' in override
    const active = override && 'active' in override && override.active
    const archivedFrom = skipped ? month : !active && pocketArchive(pocket, month)?.from
    const target = override && !skipped ? override : usual
    return [{
      id: pocket.id, name: pocket.name, target_cents: archivedFrom ? 0 : target.amount_cents,
      ...(archivedFrom && { archived_from: archivedFrom }),
      usual_cents: usual.amount_cents,
    }]
  })
  const pockets = started.filter(p => !p.archived_from)
  const archived_pockets = started.filter((p): p is typeof p & { archived_from: string } => p.archived_from !== undefined)
  const unallocated_cents = pockets.reduce((left, p) => left - p.target_cents, totals.remaining_cents)
  if (!Number.isSafeInteger(unallocated_cents)) throw new RangeError('Available amount exceeds safe cent precision')
  const origin = budget.origins?.[month]
  return { month, occurrences, totals, pockets, archived_pockets, unallocated_cents, ...(origin && { origin }) }
}

export function budgetMonth(budget: Budget, month: string, resolve?: BudgetLinks): BudgetMonth {
  const plan = monthPlan(budget, month, resolve)
  const ledger = new Map(budget.pockets?.map(p => [p.id, p.movements]))
  function withBalance<T extends PocketPlan>(target: T) {
    let opening_cents = 0
    let deposits_cents = 0
    let withdrawals_cents = 0
    for (const move of ledger.get(target.id) ?? []) {
      if (move.date < month) opening_cents += move.amount_cents
      else if (move.date.startsWith(month)) {
        if (move.amount_cents > 0) deposits_cents += move.amount_cents
        else withdrawals_cents -= move.amount_cents
      }
    }
    return {
      ...target, opening_cents, deposits_cents, withdrawals_cents,
      balance_cents: opening_cents + deposits_cents - withdrawals_cents,
    }
  }
  return { ...plan, pockets: plan.pockets.map(withBalance), archived_pockets: plan.archived_pockets.map(withBalance) }
}
