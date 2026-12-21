import type { BudgetMonth, BudgetOccurrence, MonthlyFigures } from '../types/budget'

export function budgetFigures({ totals, unallocated_cents }: MonthlyFigures) {
  return {
    income: totals.income_cents,
    costs: totals.fixed_cents + totals.flexible_cents,
    pockets: totals.remaining_cents - unallocated_cents,
    left: unallocated_cents,
  }
}

export function planRows({ occurrences }: BudgetMonth) {
  const weeklyCounts = new Map<string, number>()
  const rows: BudgetOccurrence[] = []
  for (const payment of occurrences) {
    const key = payment.plan_id
    if (payment.id === key) {
      rows.push(payment)
      continue
    }
    if (!weeklyCounts.has(key)) rows.push({ ...payment, id: key })
    weeklyCounts.set(key, (weeklyCounts.get(key) ?? 0) + 1)
  }
  return { rows, weeklyCounts }
}

export function previousAmounts(previous: BudgetMonth, rows: BudgetOccurrence[], pockets: BudgetMonth['pockets']) {
  const sources = new Map<string, number>()
  for (const payment of previous.occurrences) {
    if (payment.source !== 'one-off' && payment.month === payment.scheduled_month) {
      sources.set(payment.source_id, payment.amount_cents)
    }
  }
  const amounts = new Map<string, number>()
  for (const row of rows) {
    if (row.source === 'one-off' || row.scheduled_month !== row.month) continue
    const amount = sources.get(row.source_id)
    if (amount !== undefined) amounts.set(row.id, amount)
  }
  const targets = new Map(previous.pockets.map(p => [p.id, p.target_cents]))
  for (const pocket of pockets) {
    const target = targets.get(pocket.id)
    if (target !== undefined) amounts.set(pocket.id, target)
  }
  return amounts
}
