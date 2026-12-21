import { formatMonth } from './format'
import { eurFmt } from './formatters'
import type { BudgetBucket, BudgetRevision, BudgetRule } from '../types/budget'
export { archivePeriods, resumeRule, ruleInEffect, setRuleEnd, stopRuleFrom, setPocketAmount, setPocketArchive } from '../../../server/src/shared/budgetSchedule'

export const budgetGroups: Record<BudgetBucket, string> = {
  income: 'Income',
  fixed: 'Fixed costs',
  flexible: 'Flexible plan',
}

export function categoryName(names: string[], input: string) {
  const name = input.trim()
  return names.includes(name) ? name : names.find(existing => existing.toLowerCase() === name.toLowerCase()) ?? name
}

export function budgetId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('')
}

export function amountInput(cents: number) {
  return `${BigInt(cents) / 100n}.${String(BigInt(cents) % 100n).padStart(2, '0')}`
}

export function budgetMoney(cents: number) {
  const magnitude = BigInt(Math.abs(cents))
  const euros = magnitude / 100n
  const whole = cents < 0 ? (euros === 0n ? -0 : -euros) : euros
  return eurFmt.formatToParts(whole).map(part =>
    part.type === 'fraction' ? String(magnitude % 100n).padStart(2, '0') : part.value,
  ).join('')
}

export function inputCents(amount: string) {
  const match = /^(\d+)(?:[.,](\d{1,2}))?$/.exec(amount.trim())
  if (!match) throw new Error('Enter a nonnegative amount with up to two decimal places.')
  const cents = Number(match[1] + (match[2] ?? '').padEnd(2, '0'))
  if (!Number.isSafeInteger(cents)) throw new Error('Amount exceeds the supported range.')
  return cents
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
  const weekday = first.toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' })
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
    current.category === revision.category && current.bucket === revision.bucket &&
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
