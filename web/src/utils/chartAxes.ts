import type { Scale } from 'chart.js'
import { formatMonth } from './format'

export const flatTicks = { maxRotation: 0, autoSkip: true, autoSkipPadding: 12 } as const

const MONTH_LABEL = /^\d{4}-\d{2}(-\d{2})?$/

function monthText(label: unknown, style: 'long' | 'short') {
  const text = String(label ?? '')
  return MONTH_LABEL.test(text) ? formatMonth(text, style) : text
}

export const monthTicks = {
  ...flatTicks,
  callback(this: Scale, value: string | number) {
    return monthText(this.getLabelForValue(Number(value)), 'short')
  },
}

export function monthTooltipTitle(items: Array<{ label: string }>) {
  return monthText(items[0]?.label, 'long')
}
