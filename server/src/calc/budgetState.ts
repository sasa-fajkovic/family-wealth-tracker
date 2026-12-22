import type { BudgetState } from '../../../contracts/budget.js'
import { budgetSchema, emptyBudget } from '../models/budget.js'
import type { Database, DataPoint } from '../models/index.js'
import { digest } from '../util/digest.js'

export function budgetState(db: Database, points: readonly DataPoint[]): BudgetState {
  const budget = budgetSchema.parse(db.budget ?? emptyBudget())
  const groups = new Set(db.categories.filter(c => c.type === 'cash-inflow').map(c => c.id))
  const sources = new Set(db.assets.filter(a => groups.has(a.category_id)).map(a => a.id))
  const income = points.filter(p => sources.has(p.asset_id)).map(p => [p.id, p.asset_id, p.year_month, p.value])
  return { revision: digest([budget, income]), budget }
}
