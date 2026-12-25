import { tr } from '../../i18n'
import type { Category } from '../../types'

export const categoryNames = {
  asset: tr('assets'),
  'cash-inflow': tr('income'),
  liability: tr('debts'),
  expense: tr('costs'),
} satisfies Record<Category['type'], string>

export const sectionOfType = (type: Category['type']) => type === 'cash-inflow' ? 'income' : type === 'expense' ? 'costs' : type

export const categoryOptions = Object.entries(categoryNames).map(([value, label]) => ({ value, label }))
