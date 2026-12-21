import { eurFmt } from './formatters'

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const LONG_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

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
  const raw = text.trim().replace(/[\s€]/g, '').replace(/^−/, '-')
  if (!raw) return null
  const normalized = raw.includes(',') ? raw.replace(/\./g, '').replace(',', '.') : raw
  return /^-?\d+(\.\d+)?$/.test(normalized) ? Number(normalized) : Number.NaN
}

export function amountText(value: number | null) {
  return value === null ? '' : String(value).replace('.', ',')
}

export function formatSignedEur(value: number) {
  return `${value >= 0 ? '+' : '−'}${eurFmt.format(Math.abs(value))}`
}
