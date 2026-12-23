import { monthIndex, shiftMonth } from '../utils/budget.ts'
import { owed } from '../utils/debts.ts'

export interface TraceInput {
  months: string[]
  values: (number | null)[]
  debt?: boolean
  income?: boolean
  end?: string | null
}

export function balanceTrace({ months, values, debt, income, end }: TraceInput) {
  const first = values.findIndex(value => value !== null)
  if (first < 0) return
  const shown = values.slice(first).map(value => debt ? owed(value) : value)
  const period = months.slice(first)
  const now = shown.length - 1
  const month = period[now]
  let last = now
  while (shown[last] === null) last--
  if (!income) shown.fill(shown[last], last + 1)
  const amount = shown[now]
  const steps = debt && end && amount ? monthIndex(end) - monthIndex(month) : 0
  for (let step = 1; step <= steps; step++) {
    shown.push(Math.round(amount! * (steps - step) / steps * 100) / 100)
    period.push(shiftMonth(month, step))
  }
  return { months: period, values: shown, now }
}
