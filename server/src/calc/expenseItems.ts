import type { Budget } from '../models/budget.js'
import type { Category, Database, Expense } from '../models/index.js'
import { categoryIcon } from '../shared/budgetIcons.js'
import { toSlug } from '../util/slug.js'

export function categoryId(categories: Category[], type: Category['type'], name: string) {
  const preferred = toSlug(name).replace(/^-+/, '') || type
  const existing = categories.find(c => c.id === preferred)
  if (!existing || existing.type === type) return preferred
  return type + '-' + preferred
}

export function linkBudgetItems(db: Database, budget: Budget) {
  const categories = [...db.categories]
  const expenses = [...db.expenses ?? []]
  const names = new Map(categories.map(c => [c.type + ':' + c.name.toLowerCase(), c]))
  const items = new Map(expenses.map(e => [e.category_id + ':' + e.name.toLowerCase(), e]))
  const ids = new Set(expenses.map(e => e.id))
  const previousRules = new Map(db.budget?.rules.map(entry => [entry.id, entry]))
  const previousOneOffs = new Map(db.budget?.one_offs.map(entry => [entry.id, entry]))
  function category(name: string, income: boolean) {
    const type = income ? 'cash-inflow' : 'expense'
    const key = type + ':' + name.toLowerCase()
    const existing = names.get(key)
    if (existing) return existing
    const base = categoryId(categories, type, name)
    let id = base
    for (let n = 2; categories.some(c => c.id === id); n++) id = base + '-' + n
    const icon = categoryIcon(budget, income ? 'income' : 'costs', name)
    const created: Category = {
      id, type, name, ...(icon && { icon }), color: income ? '#089981' : '#7583df',
      projected_yearly_growth: 0, include_in_current_wealth: false, include_in_projections: false,
    }
    names.set(key, created)
    categories.push(created)
    return created
  }

  for (const entry of budget.cost_categories ?? []) if (!entry.end_from) category(entry.name, false)
  for (const entry of budget.income_categories ?? []) if (!entry.end_from) category(entry.name, true)
  for (const entry of [...budget.rules, ...budget.one_offs]) {
    const terms = 'revisions' in entry ? entry.revisions.at(-1)! : entry
    const before = 'revisions' in entry ? previousRules.get(entry.id) : previousOneOffs.get(entry.id)
    const old = before && ('revisions' in before ? before.revisions.at(-1)! : before)
    if (terms.bucket === 'income' || ('asset_id' in entry && entry.asset_id)) {
      if (terms.bucket === 'income' && !('asset_id' in entry && entry.asset_id)) category(terms.category, true)
      continue
    }
    const prior = before?.expense_id
    const changed = old && (terms.label !== old.label || terms.category !== old.category || entry.icon !== before?.icon)
    if (prior && !entry.expense_id) entry.expense_id = prior
    if (entry.expense_id) {
      if (changed && prior === entry.expense_id) {
        const item = expenses.find(e => e.id === prior)
        if (!item) continue
        const update = { ...item, name: terms.label, category_id: category(terms.category, false).id, icon: entry.icon }
        items.delete(item.category_id + ':' + item.name.toLowerCase())
        items.set(update.category_id + ':' + update.name.toLowerCase(), update)
        expenses[expenses.indexOf(item)] = update
      }
      continue
    }
    const group = category(terms.category, false)
    const key = group.id + ':' + terms.label.toLowerCase()
    let item = items.get(key)
    if (!item) {
      let id = entry.id
      for (let n = 2; ids.has(id); n++) id = entry.id + '-' + n
      item = { id, category_id: group.id, name: terms.label, ...(entry.icon && { icon: entry.icon }) }
      expenses.push(item)
      ids.add(id)
      items.set(key, item)
    }
    entry.expense_id = item.id
    if (!entry.icon && item.icon) entry.icon = item.icon
  }
  return { ...db, categories, ...(expenses.length && { expenses }), budget }
}

export function updateExpense(db: Database, item: Expense) {
  const old = db.expenses?.find(e => e.id === item.id)
  const category = db.categories.find(c => c.id === item.category_id)
  if (!old || !category) return
  const prior = db.categories.find(c => c.id === old.category_id)
  for (const entry of [...db.budget?.rules ?? [], ...db.budget?.one_offs ?? []]) {
    if (entry.expense_id !== item.id) continue
    if (item.icon) entry.icon = item.icon
    else delete entry.icon
    const terms = 'revisions' in entry ? [...entry.revisions, ...entry.exceptions] : [entry]
    for (const row of terms) {
      if ('label' in row && row.label === old.name) row.label = item.name
      if ('category' in row && row.category && row.category === prior?.name) row.category = category.name
    }
  }
  Object.assign(old, item)
}

export function changeBudgetCategory(db: Database, current: Category, next?: Category) {
  if (!db.budget || (current.type !== 'expense' && current.type !== 'cash-inflow')) return
  const income = current.type === 'cash-inflow'
  const section = income ? 'income' : 'costs'
  const key = income ? 'income_categories' : 'cost_categories'
  const budget = db.budget
  const matches = (name: string) => name.toLowerCase() === current.name.toLowerCase()
  if (budget[key]) budget[key] = budget[key].flatMap(row => {
    if (!matches(row.name)) return [row]
    return next && next.id === current.id ? [{ ...row, name: next.name }] : []
  })
  if (budget.category_icons) budget.category_icons = budget.category_icons.filter(row => row.section !== section || !matches(row.name))
  if (!next) return
  if (next.icon && next.id === current.id) {
    budget.category_icons ??= []
    budget.category_icons.push({ section, name: next.name, icon: next.icon })
  }
  for (const entry of [...budget.rules, ...budget.one_offs]) {
    const rows = 'revisions' in entry ? [...entry.revisions, ...entry.exceptions] : [entry]
    for (const row of rows) {
      if (!('category' in row) || !row.category || !matches(row.category)) continue
      const bucket = row.bucket ?? ('revisions' in entry ? entry.revisions[0].bucket : entry.bucket)
      if ((bucket === 'income') === income) row.category = next.name
    }
  }
}
