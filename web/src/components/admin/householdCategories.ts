import { tr } from '../../i18n'
import type { Category } from '../../types'

export const categoryNames = {
  asset: tr('assets'),
  'cash-inflow': tr('income'),
  liability: tr('debts'),
  expense: tr('expenses'),
} satisfies Record<Category['type'], string>

export const categoryOptions = Object.entries(categoryNames).map(([value, label]) => ({ value, label }))
