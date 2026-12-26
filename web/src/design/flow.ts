import type { RouteLocationRaw } from 'vue-router'
import type { PlanPart } from './plan'

export type Flow = { id: string; label: string; value: number; color: string; to?: RouteLocationRaw; target?: PlanPart }

export function allocationLabel(income: number, allocated: number) {
  if (income <= 0) return '—'
  const value = allocated / income * 100
  if (value > 999) return '>999%'
  if (value < 100 && value >= 99.5) return '<100%'
  if (value > 100 && value < 100.5) return '>100%'
  return Math.round(value) + '%'
}
