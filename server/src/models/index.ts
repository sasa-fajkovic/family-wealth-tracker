import type { Category, Person, Asset } from '../../../contracts/household.js'
import type { Planning } from './planning.js'
import type { Ledger } from './review.js'
import type { Budget } from '../../../contracts/budget.js'

export type { Category, Person, Asset, DataPoint } from '../../../contracts/household.js'

export interface Database {
  categories: Category[]
  assets: Asset[]
  persons: Person[]
  budget?: Budget
  review?: Ledger
  planning?: Planning
}
