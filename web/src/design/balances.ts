import type { BalanceMonth } from '../types'
import { shiftMonth } from '../utils/budget'
import { amountText } from '../utils/format'
import { itemColor } from '../utils/itemColor'
import { owed } from '../utils/debts'

export interface MonthlyRow {
  assetId: string
  assetName: string
  icon?: BalanceMonth['entries'][number]['icon']
  color?: string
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
  span?: BalanceMonth['entries'][number]['span']
}

export interface NetWorth {
  total: number
  change: number | null
}

export interface SaveSummary {
  created: number
  updated: number
  failed: number
}

export function shownAmount({ categoryType }: Pick<MonthlyRow, 'categoryType'>, value: number | null) {
  return categoryType === 'liability' ? owed(value) : value
}

export function balanceText(row: Pick<MonthlyRow, 'categoryType'>, value: number | null) {
  return amountText(shownAmount(row, value))
}

const nameOrder = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true })

export function monthlyRows(snapshot: BalanceMonth): MonthlyRow[] {
  const people = new Map(snapshot.persons.map(person => [person.id, person.name]))
  const categories = new Map(snapshot.categories.map(category => [category.id, category]))
  return snapshot.entries.map<MonthlyRow>(entry => {
    const category = categories.get(entry.category_id)
    const categoryType = category?.type ?? 'asset'
    return {
      assetId: entry.asset_id,
      assetName: entry.name,
      icon: entry.icon ?? category?.icon,
      color: itemColor(entry, category),
      iconColor: entry.icon_color,
      categoryId: entry.category_id,
      categoryName: category?.name ?? entry.category_id,
      categoryType,
      personId: entry.person_id,
      personName: people.get(entry.person_id) ?? entry.person_id,
      prevMonth: entry.previous?.year_month ?? null,
      prevValue: entry.previous?.value ?? null,
      existingValue: entry.value,
      inputValue: entry.value,
      inputText: balanceText({ categoryType }, entry.value),
      rowError: null,
      active: entry.active,
      span: entry.span,
    }
  }).sort((a, b) =>
    nameOrder.compare(a.assetName, b.assetName) ||
    nameOrder.compare(a.categoryName, b.categoryName) ||
    nameOrder.compare(a.personName, b.personName),
  )
}

export function isChanged(row: MonthlyRow) {
  return row.inputValue !== row.existingValue
}

export function hasBigChange(row: MonthlyRow): boolean {
  if (row.inputValue === null || row.prevValue === null) return false
  if (!Number.isFinite(row.inputValue) || !Number.isFinite(row.prevValue)) return false
  if (row.prevValue === 0) return false
  const ratio = Math.abs((row.inputValue - row.prevValue) / row.prevValue)
  return ratio > 0.10
}

export function canReuse(row: MonthlyRow, month: string) {
  return row.prevMonth === shiftMonth(month, -1) && row.inputValue === null && row.existingValue === null && row.prevValue !== null
}
