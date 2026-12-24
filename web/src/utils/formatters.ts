// Shared Intl formatters — module-level singletons reused across chart components.
import { language, locale } from '../i18n.ts'

const moneyLocale = language === 'en' ? 'de-DE' : locale
export const euroFormat = new Intl.NumberFormat(moneyLocale, { style: 'currency', currency: 'EUR' })
export const eurFmt = { format: (value: number) => euroFormat.format(value).replace('-', '−') }
const wholeEuros = new Intl.NumberFormat(moneyLocale, { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 })
export const formatWholeEur = (value: number | null) => value === null ? '—' : wholeEuros.format(value).replace('-', '−')
export const signedWhole = (value: number | null) => (value !== null && value >= .5 ? '+' : '') + formatWholeEur(value)
export const pctFmt = new Intl.NumberFormat(moneyLocale, { style: 'percent', maximumFractionDigits: 1 })

export const rateFmt = new Intl.NumberFormat(moneyLocale, { style: 'percent', maximumFractionDigits: 2 })

export function formatShare(ratio: number) {
  return ratio > 0 && ratio < .0005 ? '<' + pctFmt.format(.001) : pctFmt.format(ratio)
}

const shortAmount = new Intl.NumberFormat(locale, { notation: 'compact', maximumSignificantDigits: 3 })

export function formatCompactEur(value: number | null) {
  return value === null ? '—' : shortAmount.format(value).replace('K', 'k') + ' €'
}

const axisFormats = new Map<number, Intl.NumberFormat>()

export function formatAxisValue(value: number, step: number) {
  if (!Number.isFinite(value)) return '—'
  if (value === 0 || Math.abs(value) < Math.abs(step) * 1e-10) return '0'
  const ratio = step ? Math.abs(value / step) : 1
  const digits = Math.min(16, Math.max(3, Math.floor(Math.log10(ratio)) + 3))
  let format = axisFormats.get(digits)
  if (!format) {
    format = new Intl.NumberFormat(locale, { notation: 'compact', maximumSignificantDigits: digits })
    axisFormats.set(digits, format)
  }
  return format.format(value)
}

export function moneyTick(value: number | string, index: number, ticks: { value: number }[]) {
  const number = Number(value)
  const neighbor = ticks[index + 1] ?? ticks[index - 1]
  return formatAxisValue(number, neighbor ? neighbor.value - number : 0)
}
