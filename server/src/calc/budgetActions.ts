import type { MonthAction } from '../../../contracts/budget.js'
import { randomUUID } from 'node:crypto'
import { budgetSchema, daysInMonth, isScheduled, type Budget, type BudgetTerms } from '../models/budget.js'
import { pocketArchive, resumeRule, ruleInEffect, setPocketAmount } from '../shared/budgetSchedule.js'
import { monthPlan, ruleActive } from './budget.js'

type Rule = Budget['rules'][number]
type Payment = ReturnType<typeof monthPlan>['occurrences'][number]

export class InvalidMonthSelection extends Error {}

function skipPayments(plan: Budget, month: string) {
  plan.one_offs = plan.one_offs.filter(item => item.timing.month !== month)
  for (const rule of plan.rules) {
    for (const [i, edit] of rule.exceptions.entries()) {
      if ('skip' in edit || !ruleActive(rule, edit.month, edit) || (edit.timing?.month ?? edit.month) !== month) continue
      rule.exceptions[i] = { month: edit.month, skip: true }
    }
    if (ruleActive(rule, month) && !rule.exceptions.some(e => e.month === month)) {
      rule.exceptions.push({ month, skip: true })
    }
  }
}

function copyPayment(plan: Budget, item: Payment, month: string, source: Rule | undefined, carry: boolean) {
  const { label, category, bucket, amount_cents } = item
  const terms: BudgetTerms = { ...(item.property_id && { property_id: item.property_id }), label, category, bucket, amount_cents }
  const origin = item.scheduled_month
  const normal = source && [...source.revisions].reverse().find(r => r.effective_from <= origin)
  const edit = source?.exceptions.find(e => e.month === origin)
  const day = item.date && item.confidence ? { day: Number(item.date.slice(-2)), confidence: item.confidence } : undefined
  const due = source?.frequency === 'weekly' ? undefined : edit && 'timing' in edit && edit.timing ? edit.timing.due : normal?.due ?? day
  const timing = { month, due: due && { ...due, day: Math.min(due.day, daysInMonth(month)) } }
  const rule = source && plan.rules.find(r => r.id === source.id)
  const scheduled = rule && isScheduled(rule.revisions[0].effective_from, rule.frequency, month)
  const moved = rule && ruleActive(rule, month)
    && rule.exceptions.some(e => e.month === month && 'timing' in e && e.timing && e.timing.month !== month)
  if (!rule || !source || origin !== item.month || moved || !scheduled) {
    plan.one_offs.push({ id: randomUUID(), ...terms, timing, ...(item.icon && { icon: item.icon }) })
    return
  }
  const revision = { ...terms, effective_from: month, due }
  rule.exceptions = rule.exceptions.filter(e => e.month !== month)
  const inactive = !ruleInEffect(rule, month)
  if (carry) resumeRule(rule, month)
  const current = [...rule.revisions].reverse().find(r => r.effective_from <= month)!
  const sameDate = current.due?.day === due?.day && current.due?.confidence === due?.confidence
  const sameProperty = (current.property_id ?? null) === (item.property_id ?? null)
  if (carry && sameProperty && sameDate && current.label === label && current.bucket === bucket && current.amount_cents === amount_cents && current.category === category) return
  if (carry) {
    rule.revisions = [...rule.revisions.filter(r => r.effective_from !== month), revision].sort((a, b) => a.effective_from.localeCompare(b.effective_from))
  } else {
    rule.exceptions.push({
      month, amount_cents, ...(!sameProperty && { property_id: item.property_id ?? null }), ...(inactive && { active: true }),
      ...(label !== current.label && { label }), ...(category !== current.category && { category }),
      ...(bucket !== current.bucket && { bucket }), ...(!sameDate && { timing }),
    })
  }
}

export function applyMonthAction(budget: Budget, action: MonthAction) {
  const { month } = action
  const plan = structuredClone(budget)
  const source = action.kind === 'copy' ? monthPlan(budget, action.from) : undefined
  const carry = action.kind === 'copy' && action.carry
  skipPayments(plan, month)
  const rules = new Map(budget.rules.map(r => [r.id, r]))
  const selected = action.kind === 'copy' && action.selected ? new Set(action.selected) : undefined
  const payments = new Map<string, Payment>()
  for (const payment of source?.occurrences ?? []) {
    if (!payments.has(payment.plan_id)) payments.set(payment.plan_id, payment)
  }
  const targets = new Map(source?.pockets.filter(p => !selected || selected.has('pocket:' + p.id)).map(p => [p.id, p.target_cents]))
  let count = targets.size
  for (const [key, payment] of payments) {
    if (selected && !selected.has(key)) continue
    const rule = payment.source === 'one-off' ? undefined : rules.get(payment.source_id)
    copyPayment(plan, payment, month, rule, carry)
    count++
  }
  if (selected && (!count || count !== selected.size || (action.kind === 'copy' && count !== action.selected?.length))) {
    throw new InvalidMonthSelection('Choose one or more items from the source month, each only once.')
  }
  for (const pocket of plan.pockets ?? []) {
    if (pocket.targets[0].month > month) continue
    const amount = targets.get(pocket.id)
    if (amount !== undefined) {
      setPocketAmount(pocket, { month, amount_cents: amount }, !carry)
    } else {
      pocket.overrides = pocket.overrides.filter(t => t.month !== month)
      if (!pocketArchive(pocket, month)) pocket.overrides.push({ month, skip: true })
    }
  }
  if (action.kind === 'copy' && count) {
    plan.origins = { ...plan.origins, [month]: { kind: 'copy', from: action.from, carry } }
  } else if (plan.origins) {
    delete plan.origins[month]
    if (!Object.keys(plan.origins).length) delete plan.origins
  }
  return budgetSchema.parse(plan)
}
