import { tr, locale } from '../i18n'
import { formatMonth } from './format'
import { eurFmt } from './formatters'
import type { BudgetBucket, BudgetOccurrence, BudgetRevision, BudgetRule } from '../types/budget'
export { archivePeriods, linkedCutoff, resumeRule, ruleInEffect, setRuleEnd, stopRuleFrom, setPocketAmount, setPocketArchive } from '../../../server/src/shared/budgetSchedule'

export const budgetGroups: Record<BudgetBucket, string> = {
  income: tr('income'),
  fixed: tr('fixedExpenses'),
  flexible: tr('flexiblePlan'),
}

export function categoryName(names: string[], input: string) {
  const name = input.trim()
  return names.includes(name) ? name : names.find(existing => existing.toLowerCase() === name.toLowerCase()) ?? name
}

export function budgetId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('')
}

export function amountInput(cents: number) {
  const magnitude = BigInt(Math.abs(cents))
  return `${cents < 0 ? '-' : ''}${magnitude / 100n}.${String(magnitude % 100n).padStart(2, '0')}`
}

export function budgetMoney(cents: number) {
  const magnitude = BigInt(Math.abs(cents))
  const euros = magnitude / 100n
  const whole = cents < 0 ? (euros === 0n ? -0 : -euros) : euros
  return eurFmt.formatToParts(whole).map(part =>
    part.type === 'fraction' ? String(magnitude % 100n).padStart(2, '0') : part.value,
  ).join('')
}

export function householdDetail(row: BudgetOccurrence) {
  const link = row.link
  if (!link) return ''
  const parts = [link.name !== row.label ? link.name : '', link.owner]
  if (link.kind === 'income') {
    if (link.received_cents === null) parts.push(tr('expectedLabel'))
    else if (link.expected_cents !== link.received_cents) parts.push(tr('expectedLabel') + ' ' + budgetMoney(link.expected_cents))
  } else if (link.balance_cents !== null) {
    parts.push(budgetMoney(Math.abs(link.balance_cents)) + ' owed')
    if (link.balance_month && link.balance_month !== row.month) parts.push(monthName(link.balance_month))
  } else parts.push(tr('debtPayment'))
  return parts.filter(Boolean).join(' · ')
}

export function inputCents(amount: string) {
  const match = /^(\d+)(?:[.,](\d{1,2}))?$/.exec(amount.trim())
  if (!match) throw new Error(tr('enterANonnegativeAmountWithUpToTwo'))
  const cents = Number(match[1] + (match[2] ?? '').padEnd(2, '0'))
  if (!Number.isSafeInteger(cents)) throw new Error(tr('amountExceedsTheSupportedRange'))
  return cents
}

export function receivedCents(amount: string) {
  const value = amount.trim()
  return value.startsWith('-') ? -inputCents(value.slice(1)) : inputCents(value)
}

export function currentMonth() {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
}

export function isMonth(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value)
}

export function shiftMonth(month: string, delta: number) {
  const [year, part] = month.split('-').map(Number)
  const index = year * 12 + part - 1 + delta
  return `${String(Math.floor(index / 12)).padStart(4, '0')}-${String(index % 12 + 1).padStart(2, '0')}`
}

export function monthName(month: string) {
  return formatMonth(month)
}

export function weeklySchedule(firstDate: string, month: string) {
  const first = new Date(firstDate)
  if (!isMonth(month) || !Number.isFinite(first.getTime()) || first.toISOString().slice(0, 10) !== firstDate || month < firstDate.slice(0, 7)) return
  const visit = new Date(month + '-01')
  const weekday = first.toLocaleDateString(locale, { weekday: 'long', timeZone: 'UTC' })
  visit.setUTCDate(firstDate.startsWith(month) ? first.getUTCDate() : 1 + (first.getUTCDay() - visit.getUTCDay() + 7) % 7)
  const days = []
  while (visit.toISOString().startsWith(month + '-')) {
    days.push(visit.getUTCDate())
    visit.setUTCDate(visit.getUTCDate() + 7)
  }
  return { weekday, days }
}

export function activeRevision(rule: BudgetRule, month: string) {
  return [...rule.revisions].reverse().find(revision => revision.effective_from <= month)
}

export function setBudgetRevision(rule: BudgetRule, revision: BudgetRevision) {
  const current = activeRevision(rule, revision.effective_from)
  if (current && current.amount_cents === revision.amount_cents && current.label === revision.label &&
    (current.property_id ?? null) === (revision.property_id ?? null) && current.category === revision.category && current.bucket === revision.bucket &&
    current.due?.day === revision.due?.day && current.due?.confidence === revision.due?.confidence) return
  if (current) {
    for (const field of ['label', 'category'] as const) {
      if (current[field] === revision[field]) continue
      for (const later of rule.revisions) {
        if (later.effective_from <= revision.effective_from) continue
        if (later[field] !== current[field] || (field === 'category' && (later.bucket === 'income') !== (current.bucket === 'income'))) break
        later[field] = revision[field]
      }
    }
  }
  rule.revisions = [...rule.revisions.filter(r => r.effective_from !== revision.effective_from), revision]
    .sort((a, b) => a.effective_from.localeCompare(b.effective_from))
}
