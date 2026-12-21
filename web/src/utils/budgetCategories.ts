import { categoryIcon, categoryIconKey } from '../../../server/src/shared/budgetIcons'
import type { BudgetBucket, BudgetCategory, BudgetIcon, BudgetMonth, BudgetOccurrence, BudgetSection, BudgetState } from '../types/budget'
import { activeRevision, ruleInEffect, setBudgetRevision } from './budget'

type Plan = BudgetState['budget']
export type CategoryAction = { section: BudgetSection } & (
  { kind: 'add' } | { kind: 'rename' | 'remove'; name: string; empty: boolean }
)

const lists = { costs: 'cost_categories', income: 'income_categories' } as const

export { categoryIcon }

export function setCategoryIcon(plan: Plan, section: BudgetSection, name: string, icon?: BudgetIcon) {
  const key = categoryIconKey(section, name)
  const icons = (plan.category_icons ?? []).filter(entry => categoryIconKey(entry.section, entry.name) !== key)
  if (icon) icons.push({ section, name: name.trim(), icon })
  if (icons.length) plan.category_icons = icons
  else delete plan.category_icons
}

export function sectionFor(bucket: BudgetBucket) {
  return bucket === 'income' ? 'income' : 'costs'
}

export function monthGroups(plan: Plan, data: BudgetMonth, section: BudgetSection) {
  const groups = new Map<string, BudgetOccurrence[]>()
  for (const entry of plan[lists[section]] ?? []) {
    if (entry.effective_from <= data.month && (!entry.end_from || entry.end_from > data.month)) groups.set(entry.name, [])
  }
  for (const row of data.occurrences) {
    if (sectionFor(row.bucket) !== section) continue
    const rows = groups.get(row.category) ?? []
    rows.push(row)
    groups.set(row.category, rows)
  }
  return [...groups].sort(([a], [b]) => a.localeCompare(b))
}

export function budgetCategories(plan: Plan, from: string, section?: BudgetSection) {
  const names = new Set<string>()
  const include = (category: string, bucket: BudgetBucket) => {
    if (!section || sectionFor(bucket) === section) names.add(category)
  }
  for (const side of section ? [section] : ['income', 'costs'] as const) {
    for (const entry of plan[lists[side]] ?? []) {
      if (!entry.end_from || entry.end_from > from) names.add(entry.name)
    }
  }
  for (const rule of plan.rules) {
    if (!rule.end_from || rule.end_from > from) {
      rule.revisions.forEach((revision, i) => {
        if (rule.end_from && revision.effective_from >= rule.end_from) return
        const next = rule.revisions[i + 1]
        if (!next || next.effective_from > from) include(revision.category, revision.bucket)
      })
    }
    for (const edit of rule.exceptions) {
      if ('skip' in edit || (!edit.active && !ruleInEffect(rule, edit.month)) || (edit.timing?.month ?? edit.month) < from) continue
      const base = activeRevision(rule, edit.month)!
      include(edit.category ?? base.category, edit.bucket ?? base.bucket)
    }
  }
  for (const item of plan.one_offs) {
    if (item.timing.month >= from) include(item.category, item.bucket)
  }
  return [...names].sort((a, b) => a.localeCompare(b))
}

function addPeriod(entries: BudgetCategory[], period: BudgetCategory) {
  const rest = entries.filter(entry => {
    if (entry.name.toLowerCase() !== period.name.toLowerCase() ||
      (entry.end_from && entry.end_from <= period.effective_from) ||
      (period.end_from && period.end_from <= entry.effective_from)) return true
    if (entry.effective_from < period.effective_from) period.effective_from = entry.effective_from
    if (!entry.end_from) delete period.end_from
    else if (period.end_from && period.end_from < entry.end_from) period.end_from = entry.end_from
    return false
  })
  return [...rest, period]
}

export function updateCategory(state: BudgetState, action: CategoryAction, from: string, destination: string, icon?: BudgetIcon) {
  const next = structuredClone(state)
  const plan = next.budget
  const { section } = action
  if (action.kind !== 'rename' || action.name !== destination) {
    changeCategory(state, plan, action, from, destination)
  }
  if (action.kind === 'rename' || (action.kind === 'add' && icon)) setCategoryIcon(plan, section, destination, icon)
  if (action.kind !== 'add' && categoryIcon(plan, section, action.name) &&
    !budgetCategories(plan, '', section).some(name => name.toLowerCase() === action.name.toLowerCase())) {
    setCategoryIcon(plan, section, action.name)
  }
  return next
}

function changeCategory(state: BudgetState, plan: Plan, action: CategoryAction, from: string, destination: string) {
  const key = lists[action.section]
  const entries = plan[key] ?? []
  if (action.kind === 'add') {
    plan[key] = addPeriod(entries, { name: destination, effective_from: from })
    return
  }

  const retained: BudgetCategory[] = []
  const renamed: BudgetCategory[] = []
  for (const entry of entries) {
    if (entry.name !== action.name || (entry.end_from && entry.end_from <= from)) {
      retained.push(entry)
      continue
    }
    if (entry.effective_from < from) retained.push({ ...entry, end_from: from })
    if (action.kind === 'rename') {
      renamed.push({ ...entry, name: destination, effective_from: entry.effective_from < from ? from : entry.effective_from })
    }
  }
  if (entries.length) plan[key] = renamed.reduce(addPeriod, retained)
  if (!destination) return

  const matches = (category: string, bucket: BudgetBucket) => {
    return category === action.name && sectionFor(bucket) === action.section
  }
  for (const [i, rule] of plan.rules.entries()) {
    const original = state.budget.rules[i]
    const base = activeRevision(original, from)
    if (base && base.effective_from < from && (!rule.end_from || rule.end_from > from) && matches(base.category, base.bucket)) {
      setBudgetRevision(rule, { ...base, effective_from: from, category: destination })
    }
    for (const revision of rule.revisions) {
      if (revision.effective_from >= from && matches(revision.category, revision.bucket)) revision.category = destination
    }
    for (const edit of rule.exceptions) {
      if ('skip' in edit) continue
      const before = activeRevision(original, edit.month)!
      const after = activeRevision(rule, edit.month)!
      const category = edit.category ?? before.category
      const move = (edit.timing?.month ?? edit.month) >= from && matches(category, edit.bucket ?? before.bucket)
      const desired = move ? destination : category
      if (desired !== (edit.category ?? after.category)) edit.category = desired
    }
  }
  for (const item of plan.one_offs) {
    if (item.timing.month >= from && matches(item.category, item.bucket)) item.category = destination
  }
}
