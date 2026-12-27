import { language, locale } from '../i18n.ts'
import { formatMonth } from './format.ts'
import { eurFmt } from './formatters.ts'

export const paymentLabels = { 'direct-debit': 'directDebit', manual: 'manualPayment' } as const

export function amountInput(cents: number) {
  return (cents / 100).toFixed(2).replace('.', ',')
}

export function budgetMoney(cents: number) {
  return eurFmt.format((cents || 0) / 100)
}

export function signedMoney(cents: number) {
  return (cents < 0 ? '−' : '+') + budgetMoney(Math.abs(cents))
}

export function currentMonth() {
  return today().slice(0, 7)
}

export function today() {
  const now = new Date()
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(part => String(part).padStart(2, '0')).join('-')
}

export function isMonth(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value)
}

export const minMonth = '1900-01'
export const maxMonth = '2100-12'

export function isSupportedMonth(value: unknown): value is string {
  return isMonth(value) && value >= minMonth && value <= maxMonth
}

export function monthIndex(month: string) {
  const [year, part] = month.split('-').map(Number)
  return year * 12 + part - 1
}

export function shiftMonth(month: string, delta: number) {
  const index = monthIndex(month) + delta
  return `${String(Math.floor(index / 12)).padStart(4, '0')}-${String(index % 12 + 1).padStart(2, '0')}`
}

export function monthName(month: string) {
  return formatMonth(month)
}

const ordinals = new Intl.PluralRules(locale, { type: 'ordinal' })
const endings: Partial<Record<Intl.LDMLPluralRule, string>> = { one: 'st', two: 'nd', few: 'rd' }

export function dayLabel(date: string) {
  const day = Number(date.slice(8))
  return day + (language === 'en' ? endings[ordinals.select(day)] ?? 'th' : '.')
}
