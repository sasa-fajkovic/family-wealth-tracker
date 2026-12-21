import type { IconId } from './icons.js'

export type BudgetIcon = IconId
export interface CategoryIcon {
  section: 'income' | 'costs'
  name: string
  icon: BudgetIcon
}

export function categoryIconKey(section: CategoryIcon['section'], name: string) {
  return section + ':' + name.trim().toLowerCase()
}

export function categoryIcon(budget: { category_icons?: CategoryIcon[] }, section: CategoryIcon['section'], name: string) {
  const key = categoryIconKey(section, name)
  return budget.category_icons?.find(entry => categoryIconKey(entry.section, entry.name) === key)?.icon
}
