import type { BatchUpsertResult } from '../api/client'
import type { BalanceMonth } from '../types'
import { shiftMonth } from '../utils/budget'
import { amountText } from '../utils/format'

export interface MonthlyRow {
  assetId: string
  assetName: string
  icon?: BalanceMonth['entries'][number]['icon']
  iconColor?: string | null
  categoryId: string
  categoryName: string
  categoryType: 'asset' | 'liability'
  personId: string
  personName: string
  prevMonth: string | null
  prevValue: number | null
  existingValue: number | null
  inputValue: number | null
  inputText: string
  rowError: string | null
  active: boolean
  history: (number | null)[]
}

export interface NetWorth {
  total: number
  change: number | null
}

export interface SaveSummary {
  created: number
  updated: number
  skipped: number
  failed: number
  errors: BatchUpsertResult['errors']
}

const nameOrder = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true })

export function monthlyRows(snapshot: BalanceMonth): MonthlyRow[] {
  const people = new Map(snapshot.persons.map(person => [person.id, person.name]))
  const categories = new Map(snapshot.categories.map(category => [category.id, category]))
  return snapshot.entries.map<MonthlyRow>(entry => {
    const category = categories.get(entry.category_id)
    return {
      assetId: entry.asset_id,
      assetName: entry.name,
      icon: entry.icon ?? category?.icon,
      iconColor: entry.icon_color,
      categoryId: entry.category_id,
      categoryName: category?.name ?? entry.category_id,
      categoryType: category?.type ?? 'asset',
      personId: entry.person_id,
      personName: people.get(entry.person_id) ?? entry.person_id,
      prevMonth: entry.previous?.year_month ?? null,
      prevValue: entry.previous?.value ?? null,
      existingValue: entry.value,
      inputValue: entry.value,
      inputText: amountText(entry.value),
      rowError: null,
      active: entry.active,
      history: entry.history,
    }
  }).sort((a, b) =>
    nameOrder.compare(a.assetName, b.assetName) ||
    nameOrder.compare(a.categoryName, b.categoryName) ||
    nameOrder.compare(a.personName, b.personName),
  )
}

export function canReuse(row: MonthlyRow, month: string) {
  return row.prevMonth === shiftMonth(month, -1) && row.inputValue === null && row.existingValue === null && row.prevValue !== null
}
