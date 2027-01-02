import { locale } from '../i18n.ts'
import type { BudgetMonth } from '../types/budget'
import type { HouseholdMonth } from '../types'

export const { compare: compareNames } = new Intl.Collator(locale, { numeric: true })

export function sortedBy<T>(rows: T[], ...texts: ((row: T) => string)[]) {
  return [...rows].sort((a, b) => texts.reduce((order, text) => order || compareNames(text(a), text(b)), 0))
}

export const byName = <T extends { name: string }>(rows: T[]) => sortedBy(rows, ({ name }) => name)
export const byLabel = <T extends { label: string }>(rows: T[]) => sortedBy(rows, ({ label }) => label)

const sortedCosts = <T extends { name: string; owner?: string }>(rows: T[]) => sortedBy(rows, ({ name }) => name, ({ owner }) => owner ?? '')

function sortedLines<T extends Partial<Pick<BudgetMonth, 'income' | 'costs' | 'wealth'>>>(lines: T): T {
  const { income, costs, wealth } = lines
  return {
    ...lines, ...income && { income: sortedBy(income, ({ name }) => name, ({ owner }) => owner) }, ...costs && { costs: sortedCosts(costs) }, ...wealth && { wealth: byName(wealth) },
  }
}

export function sortedMonth(month: BudgetMonth): BudgetMonth {
  return {
    ...sortedLines(month), pockets: byName(month.pockets),
    ...month.skipped && { skipped: sortedCosts(month.skipped) },
    ...month.open_costs && { open_costs: sortedCosts(month.open_costs) },
    ...month.expected && { expected: sortedLines(month.expected) },
    ...month.closed && { closed: sortedLines(month.closed) },
  }
}

export function sortedHousehold(household: HouseholdMonth): HouseholdMonth {
  const { persons, categories, assets, property_expenses } = household
  return {
    ...household, persons: byName(persons), categories: byName(categories), assets: byName(assets),
    ...property_expenses && { property_expenses: byLabel(property_expenses) },
  }
}
