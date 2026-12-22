import { createHash } from 'node:crypto'
import type { BudgetState } from '../../../contracts/budget.js'
import { budgetSchema, emptyBudget, type Budget } from '../models/budget.js'

export function budgetState(input?: Budget): BudgetState {
  const budget = budgetSchema.parse(input ?? emptyBudget())
  const revision = createHash('sha256').update(JSON.stringify(budget)).digest('hex')
  return { revision, budget }
}
