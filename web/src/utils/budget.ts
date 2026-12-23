import { language, locale } from '../i18n.ts'
import { formatMonth } from './format.ts'
import { euroFormat } from './formatters.ts'

export function amountInput(cents: number) {
  const magnitude = BigInt(Math.abs(cents))
  return `${cents < 0 ? '-' : ''}${magnitude / 100n}.${String(magnitude % 100n).padStart(2, '0')}`
}

export function budgetMoney(cents: number) {
  const magnitude = BigInt(Math.abs(cents))
  const euros = magnitude / 100n
  const whole = cents < 0 ? (euros === 0n ? -0 : -euros) : euros
  return euroFormat.formatToParts(whole).map(part =>
    part.type === 'fraction' ? String(magnitude % 100n).padStart(2, '0') : part.type === 'minusSign' ? '−' : part.value,
  ).join('')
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
