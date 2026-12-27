import { monthIndex, shiftMonth } from '../utils/budget.ts'
import { owed } from '../utils/debts.ts'

export interface TraceInput {
  months: string[]
  values: (number | null)[]
  debt?: boolean
  income?: boolean
  end?: string | null
  planned?: { year_month: string; value: number }[]
}

export function balanceTrace({ months, values, debt, income, end, planned = [] }: TraceInput) {
  const first = values.findIndex(value => value !== null)
  if (first < 0) return
  const shown = values.slice(first).map(value => debt ? owed(value) : value)
  const period = months.slice(first)
  const now = shown.length - 1
  const month = period[now]
  let last = now
  while (shown[last] === null) last--
  if (!income) shown.fill(shown[last], last + 1)
  let from = { year_month: month, value: shown[now] ?? 0 }
  const ahead = debt && end && from.value ? [...planned, { year_month: end, value: 0 }] : []
  for (const next of ahead) {
    const [value, steps] = [owed(next.value), monthIndex(next.year_month) - monthIndex(from.year_month)]
    for (let step = 1; step <= steps; step++) {
      shown.push(Math.round((from.value + (value - from.value) * step / steps) * 100) / 100)
      period.push(shiftMonth(from.year_month, step))
    }
    from = { year_month: next.year_month, value }
  }
  return { months: period, values: shown, now, last }
}
