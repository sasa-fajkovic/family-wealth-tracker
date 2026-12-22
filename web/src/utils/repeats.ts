import { tr } from '../i18n.ts'
import type { BudgetMonth, RepeatEdit } from '../types/budget'
import { monthIndex, monthName, shiftMonth } from './budget.ts'

export type Interval = RepeatEdit['every']
export interface Schedule {
  every: Interval
  next: string
}
type Months = Pick<BudgetMonth, 'month' | 'filled_months'>

const names = {
  1: 'everyMonth', 2: 'every2Months', 3: 'every3Months', 6: 'every6Months', 12: 'everyYear', 24: 'every2Years', 0: 'justOnce',
} as const
export const intervals: Interval[] = [1, 2, 3, 6, 12, 24, 0]

export function everyLabel(every: Interval) {
  return tr(names[every])
}

export function everyText(every: Interval) {
  const label = everyLabel(every)
  return label.charAt(0).toLocaleLowerCase() + label.slice(1)
}

export function dueMonths(month: string, every: Interval, before?: Schedule) {
  const months = Array.from({ length: every > 1 ? every : 0 }, (_, index) => shiftMonth(month, index))
  if (before && before.every === every && every > 1 && !months.includes(before.next)) months.push(before.next)
  return months
}

export function repeatEdit({ every, next }: Schedule, before?: Schedule): RepeatEdit | undefined {
  if (before && before.every === every && (every < 2 || before.next === next)) return
  return every > 1 ? { every, first: next } : { every }
}

export function repeatMonth({ month, filled_months }: Months, next: string) {
  return filled_months.includes(next) ? next : month
}

export function changedMonths({ month, filled_months }: Months, schedule: Schedule, before?: Schedule) {
  const { every, next } = schedule
  const changed = !!repeatEdit(schedule, before)
  const later = filled_months.filter(key => key > month)
  if (every === 0 && changed && before) return tr('keepsOnlyInMonth', { month: monthName(month) })
  if (every < 2) return tr('changesOnlyMonth', { month: monthName(month) })
  if (changed) return tr(later.length ? 'plannedAlsoInFilled' : 'plannedFor', { month: monthName(next), every: everyText(every) })
  const planned = filled_months.includes(month) && next === month && later.some(key => (monthIndex(key) - monthIndex(month)) % every === 0)
  return tr(planned ? 'changesOnlyMonth' : 'changesMonthAndLater', { month: monthName(next) })
}
