import type { Category } from '../models/index.js'
import { toSlug } from '../shared/slug.js'

const expenseColors = ['#387adc', '#07846c', '#825bce', '#be8119', '#dc5d57', '#c7498d', '#2594b6', '#76a944', '#bd6e56', '#7583df']

export function uniqueId(base: string, taken: ReadonlySet<string>) {
  let id = base
  for (let n = 2; taken.has(id); n++) id = base + '-' + n
  return id
}

export function categoryId(categories: Category[], type: Category['type'], name: string) {
  const preferred = toSlug(name) || type
  const existing = categories.find(c => c.id === preferred)
  if (!existing || existing.type === type) return preferred
  return type + '-' + preferred
}

export function findCategory(categories: Category[], type: Category['type'], name: string) {
  return categories.find(c => c.type === type && c.name.toLowerCase() === name.toLowerCase())
}

export function findOrAddCategory(categories: Category[], type: 'expense' | 'cash-inflow', name: string, icon?: Category['icon']) {
  const existing = findCategory(categories, type, name)
  if (existing) return existing
  const used = new Set(categories.map(c => c.color))
  const created: Category = {
    id: uniqueId(categoryId(categories, type, name), new Set(categories.map(c => c.id))), type, name, ...(icon && { icon }),
    color: type === 'cash-inflow' ? '#089981' : expenseColors.find(color => !used.has(color)) ?? expenseColors[categories.length % expenseColors.length],
    projected_yearly_growth: 0, include_in_current_wealth: false, include_in_projections: false,
  }
  categories.push(created)
  return created
}
