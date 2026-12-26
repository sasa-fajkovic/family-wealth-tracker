import { tr } from '../i18n.ts'
import type { BudgetMonth, CostRepeat, CostRow, RepeatEdit } from '../types/budget'
import { budgetMoney, monthIndex, monthName, shiftMonth } from './budget.ts'

export type Interval = RepeatEdit['every']
export interface Schedule {
  every: Interval
  next: string
}
type Months = Pick<BudgetMonth, 'month' | 'filled' | 'filled_months'>
type Reach = Pick<CostRow, 'continued' | 'earlier'>
type Run = Pick<CostRow, 'every' | 'ended' | 'continued' | 'previous_cents'>

const names = {
  1: 'everyMonth', 2: 'every2Months', 3: 'every3Months', 6: 'every6Months', 12: 'everyYear', 24: 'every2Years', 0: 'justOnce',
} as const
export const intervals: Interval[] = [0, 1, 2, 3, 6, 12, 24]

export function everyLabel(every: Interval) {
  return tr(names[every])
}

function uncapitalized(label: string) {
  return label.charAt(0).toLocaleLowerCase() + label.slice(1)
}

export function everyText(every: Interval) {
  return uncapitalized(everyLabel(every))
}

export function endLabel(month: string) {
  return tr('endsAfter', { month: monthName(month) })
}

export function planEnd({ next_change: change }: Pick<CostRow, 'next_change'>) {
  return change?.amount_cents === null ? shiftMonth(change.from, -1) : undefined
}

export function plannedPrice({ next_change: change }: Pick<CostRow, 'next_change'>) {
  if (typeof change?.amount_cents === 'number') return tr('amountFrom', { amount: budgetMoney(change.amount_cents), month: monthName(change.from) })
}

export function repeatText({ every, ended, next_change }: Pick<CostRow, 'every' | 'ended' | 'next_change'>, month: string) {
  const last = planEnd({ next_change })
  if (last) return uncapitalized(endLabel(last))
  if (next_change) return plannedPrice({ next_change })
  if (every === undefined) return
  return every === 0 && ended ? uncapitalized(endLabel(month)) : everyText(every)
}

export function isRunning({ every, ended, continued, previous_cents }: Run) {
  return !!ended || !!every || (every === undefined && (!!continued || previous_cents !== null))
}

export function removeLabel(schedule?: Schedule, running = false) {
  return tr(schedule && (schedule.every > 1 || (schedule.every && running)) ? 'stopOrRemove' : 'remove')
}

export function dueMonths(month: string, every: Interval, before?: Schedule) {
  const months = Array.from({ length: every > 1 ? every : 0 }, (_, index) => shiftMonth(month, index))
  if (before && before.every === every && every > 1 && !months.includes(before.next)) months.push(before.next)
  return months
}

export function nextDue({ every, first }: Pick<CostRepeat, 'every' | 'first'>, after: string) {
  const periods = Math.floor((monthIndex(after) - monthIndex(first)) / every) + 1
  return shiftMonth(first, Math.max(0, periods) * every)
}

export function repeatEdit({ every, next }: Schedule, before?: Schedule): RepeatEdit | undefined {
  if (before && before.every === every && (every < 2 || before.next === next)) return
  return every > 1 ? { every, first: next } : { every }
}

function monthlyChange({ month, filled, filled_months }: Months, income: boolean, before?: Schedule) {
  const next = filled_months.find(key => key > month)
  const alone = income && !filled
  if (before && before.every > 1 && (next || alone)) return tr('keepsWithoutRepeating', { month: monthName(month), every: everyText(before.every) })
  if (alone || next === shiftMonth(month, 1)) return tr('changesOnlyMonth', { month: monthName(month) })
  if (next) return tr('changesMonthsBefore', { month: monthName(month), next: monthName(next) })
  return tr(income ? 'changesMonthAndLaterAmounts' : 'changesMonthAndLater', { month: monthName(month) })
}

function repeatingChange({ month, filled_months }: Months, { every, next }: Schedule) {
  const distances = filled_months.filter(key => key > month).map(key => monthIndex(key) - monthIndex(next))
  const filled = distances.some(distance => distance >= 0 && distance % every === 0)
  return tr(filled ? 'plannedAlsoInFilled' : 'plannedFor', { month: monthName(next), every: everyText(every) })
}

export function changedMonths(data: Months, schedule: Schedule, before?: Schedule, { continued, earlier }: Reach = {}, { income = false, running = false } = {}) {
  const { every, next } = schedule
  const changed = !!repeatEdit(schedule, before)
  const text = every === 0 ? tr(!changed || !before ? 'changesOnlyMonth' : running ? 'keepsUpToMonth' : 'keepsOnlyInMonth', { month: monthName(data.month) })
    : every === 1 ? monthlyChange(data, income, before)
      : changed ? repeatingChange(data, schedule)
        : tr(continued ? 'changesOnlyMonth' : 'changesMonthAndLater', { month: monthName(next) })
  return earlier && (changed || !continued) ? `${text} ${tr('alsoChangesEarlier', { month: monthName(earlier) })}` : text
}
