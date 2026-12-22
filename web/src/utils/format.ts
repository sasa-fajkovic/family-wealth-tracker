import { locale } from '../i18n.ts'
import { eurFmt } from './formatters.ts'

function dateLabels(options: Intl.DateTimeFormatOptions, count: number) {
  const format = new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' })
  return Array.from({ length: count }, (_, i) => format.format(Date.UTC(2023, options.month ? i : 0, options.month ? 1 : i + 1)))
}
const SHORT_MONTHS = dateLabels({ month: 'short' }, 12)
const LONG_MONTHS = dateLabels({ month: 'long' }, 12)
const WEEKDAYS = dateLabels({ weekday: 'short' }, 7)

function parts(value: string) {
  const [year, month, day] = value.slice(0, 10).split('-').map(Number)
  return { year, month, day }
}

export function formatMonth(yearMonth: string, style: 'long' | 'short' = 'long') {
  const { year, month } = parts(yearMonth)
  if (!year || !month) return yearMonth
  return `${(style === 'long' ? LONG_MONTHS : SHORT_MONTHS)[month - 1]} ${year}`
}

export function formatShortMonth(month: string | null | undefined) {
  return month ? formatMonth(month, 'short') : '—'
}

export function formatMonthRange(first: string, last: string) {
  return first === last ? formatMonth(first, 'short') : `${formatMonth(first, 'short')} – ${formatMonth(last, 'short')}`
}

export function monthLabel(month: number, style: 'long' | 'short' = 'short') {
  return (style === 'long' ? LONG_MONTHS : SHORT_MONTHS)[month - 1]
}

export function formatDay(isoDate: string, withWeekday = false) {
  const { year, month, day } = parts(isoDate)
  if (!year || !month || !day) return isoDate
  const label = `${day} ${SHORT_MONTHS[month - 1]}`
  return withWeekday ? `${WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()]} ${label}` : label
}

export function formatDate(isoDate: string) {
  const { year, month, day } = parts(isoDate)
  if (!year || !month || !day) return isoDate
  return `${day} ${SHORT_MONTHS[month - 1]} ${year}`
}

export function formatDateTime(timestamp: string) {
  const date = new Date(timestamp)
  if (Number.isNaN(date.getTime())) return timestamp
  const time = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
  return `${date.getDate()} ${SHORT_MONTHS[date.getMonth()]} ${date.getFullYear()}, ${time}`
}

export function formatEur(value: number | null | undefined) {
  return value == null ? '—' : eurFmt.format(value)
}

export function parseAmount(text: string): number | null {
  const raw = text.trim().replace(/^−/, '-')
  if (!raw) return null
  const plain = /^-?\d+(?:[.,]\d{1,2})?$/
  const grouped = /^-?\d{1,3}(?:\.\d{3})+,\d{1,2}$/
  const normalized = grouped.test(raw) ? raw.replace(/\./g, '') : raw
  if (!plain.test(normalized)) return Number.NaN
  const value = Number(normalized.replace(',', '.'))
  const cents = Math.round(value * 100)
  return Number.isSafeInteger(cents) && cents / 100 === value ? value : Number.NaN
}

export function amountText(value: number | null) {
  return value === null ? '' : String(value).replace('.', ',')
}

export function formatSignedEur(value: number) {
  return `${value >= 0 ? '+' : '−'}${eurFmt.format(Math.abs(value))}`
}
