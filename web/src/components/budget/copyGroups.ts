import { tr } from '../../i18n'
import type { BudgetIcon, BudgetMonth, BudgetSection, BudgetState } from '../../types/budget'
import { planRows, plannedAmount } from '../../utils/budgetPlan'
import { categoryIcon, monthGroups } from '../../utils/budgetCategories'
import { weeklySchedule } from '../../utils/budget'

interface CopyItem {
  id: string
  name: string
  amount: number
  icon?: BudgetIcon
  weekly?: number
  once?: boolean
}

export interface CopyGroup {
  id: string
  name: string
  icon?: BudgetIcon
  section: BudgetSection | 'pocket'
  items: CopyItem[]
}

export function copyGroups(state: BudgetState, source: BudgetMonth, month: string) {
  const { rows, weeklyCounts } = planRows(source)
  const groups: CopyGroup[] = []
  const rules = new Map(state.budget.rules.map(r => [r.id, r]))
  for (const section of ['income', 'costs'] as const) {
    for (const [name, entries] of monthGroups(state.budget, { ...source, occurrences: rows }, section)) {
      if (!entries.length) continue
      const items = entries.map(row => {
        const first = weeklyCounts.has(row.id) && rules.get(row.source_id)?.first_date
        const weekly = first ? weeklySchedule(first, month)?.days.length : undefined
        return { id: row.id, name: row.label, icon: row.icon, amount: plannedAmount(row), weekly, once: row.source === 'one-off' }
      })
      groups.push({ id: section + ':' + name, name, section, icon: categoryIcon(state.budget, section, name), items })
    }
  }
  if (source.pockets.length) {
    const items = source.pockets.map(p => ({ id: 'pocket:' + p.id, name: p.name, amount: p.target_cents }))
    groups.push({ id: 'pockets', name: tr('pockets'), section: 'pocket', items })
  }
  return groups
}
