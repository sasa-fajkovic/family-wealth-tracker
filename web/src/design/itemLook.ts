import type { Asset, Category, IconId } from '../types'
import { sectionOfType } from '../components/admin/householdCategories'

export interface Look {
  name?: string
  icon?: IconId | null
  type?: 'income' | 'costs' | 'pocket' | 'asset' | 'liability'
  color?: string
  itemColor?: string | null
}

export const plainLooks = {
  income: { type: 'income', color: 'var(--chart-in)' },
  costs: { type: 'costs', color: 'var(--chart-out)' },
  wealth: { type: 'asset', color: 'var(--chart-blue)' },
  owned: { type: 'asset', color: 'var(--wt-text-muted)' },
  none: { color: 'var(--wt-text-muted)' },
} satisfies Record<string, Look>

export function categoryLook({ name, icon, color, type }: Pick<Category, 'name' | 'icon' | 'color' | 'type'>): Look {
  return { name, icon, color, type: sectionOfType(type) }
}

export function itemLooks(categories: Category[]) {
  const known = new Map(categories.map(category => [category.id, category]))
  return ({ name, category_id, icon, icon_color }: Pick<Asset, 'name' | 'category_id' | 'icon' | 'icon_color'>): Look => {
    const category = known.get(category_id)
    return { ...category && categoryLook(category), name, icon: icon ?? category?.icon, itemColor: icon_color }
  }
}

export function pocketLook(pocket: { name: string; icon?: IconId | null; icon_color?: string }, color: string): Look {
  return { name: pocket.name, icon: pocket.icon, type: 'pocket', color, itemColor: pocket.icon_color }
}
