import type { Category, Person, Expense, Asset } from '../../../contracts/household.js'
import type { Planning } from './planning.js'
import type { Ledger } from './review.js'
import type { Budget } from './budget.js'

export type { Category, Person, Expense, Asset, DataPoint } from '../../../contracts/household.js'

export interface Database {
  categories: Category[]
  assets: Asset[]
  expenses?: Expense[]
  persons: Person[]
  budget?: Budget
  review?: Ledger
  planning?: Planning
}
