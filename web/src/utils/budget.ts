import { eurFmt } from './formatters'
import type { BudgetBucket, BudgetRule } from '../types/budget'

export const budgetGroups: Record<BudgetBucket, string> = {
  income: 'Income',
  fixed: 'Fixed costs',
  flexible: 'Flexible plan',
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
  return new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(month + '-01T00:00:00Z'))
}

export function activeRevision(rule: BudgetRule, month: string) {
  return [...rule.revisions].reverse().find(revision => revision.effective_from <= month)
}
