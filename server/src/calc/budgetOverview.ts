import type { BudgetOverview, MonthPlan, PlanSummary } from '../../../contracts/budget.js'
import type { Budget } from '../models/budget.js'
import type { BudgetLinks } from './budgetLinks.js'
import { categoryIcon } from '../shared/budgetIcons.js'
import { monthPayments, monthPlan } from './budget.js'
import { adjacentMonth } from './utils.js'

export function recentPlan(budget: Budget, month: string) {
  for (let distance = 1; distance <= 12; distance++) {
    const earlier = adjacentMonth(month, -distance)
    if (!earlier) break
    const plan = monthPlan(budget, earlier)
    if (plan.occurrences.length || plan.pockets.length) return earlier
  }
}

function summarize(budget: Budget, plan: MonthPlan): PlanSummary {
  const { month, totals, unallocated_cents, occurrences, pockets } = plan
  const costs = new Map<string, number>()
  for (const payment of occurrences) {
    if (payment.bucket === 'income') continue
    const { category, amount_cents } = payment
    costs.set(category, (costs.get(category) ?? 0) + amount_cents)
  }
  return {
    month, totals, unallocated_cents, has_plan: Boolean(occurrences.length || pockets.length),
    categories: [...costs].map(([category, amount_cents]) => {
      const icon = categoryIcon(budget, 'costs', category)
      return { category, amount_cents, ...(icon && { icon }) }
    }),
  }
}

export function budgetOverview(budget: Budget, month: string, resolve?: BudgetLinks): BudgetOverview {
  const plan = monthPlan(budget, month, resolve)
  const history = []
  for (let offset = -11; offset < 0; offset++) {
    const earlier = adjacentMonth(month, offset)
    if (earlier) history.push(summarize(budget, monthPlan(budget, earlier, resolve)))
  }
  history.push(summarize(budget, plan))
  const next = adjacentMonth(month, 1)
  const following = next ? monthPayments(budget, next, resolve).filter(p => p.date).slice(0, 6) : []
  return { month: plan, history, following }
}
