import type { SummaryResponse } from '../types'
import { hasBalance } from '../utils/wealthComparisons.ts'

type History = SummaryResponse['asset_series'][number]
type Change = { id: string; label: string; delta: number; debt: boolean }
export interface ItemChange extends Change {
  before: number | null
  after: number | null
  carriedFrom?: string
  closed?: string
}

interface CategoryChange extends Change {
  color: string
  items: ItemChange[]
}

function magnitude(a: Change, b: Change) {
  return Math.abs(b.delta) - Math.abs(a.delta) || a.label.localeCompare(b.label)
}

export function balanceChanges(data: SummaryResponse, start: number, end: number) {
  if (start < 0 || start >= end || end >= data.months.length) return []
  const amountAt = (row: History, index: number) => hasBalance(row, data.months, index) ? row.values[index] : null
  const categories = new Map<string, CategoryChange>()
  for (const row of data.asset_series) {
    if (row.category_type === 'cash-inflow') continue
    const before = amountAt(row, start)
    const after = amountAt(row, end)
    const delta = (after ?? 0) - (before ?? 0)
    if (Math.abs(delta) < .005) continue
    const id = row.category_id
    const debt = row.category_type === 'liability'
    let group = categories.get(id)
    if (!group) {
      group = { id, label: row.category_name, color: row.color, delta: 0, debt, items: [] }
      categories.set(id, group)
    }
    group.delta += delta
    group.items.push({
      id: row.asset_id,
      label: row.asset_name,
      delta, before, after, debt,
      closed: row.closed_at && row.closed_at <= data.months[end] ? row.closed_at : undefined,
      carriedFrom: row.observation_status[end] === 'carried' ? row.observation_months[end] ?? undefined : undefined,
    })
  }
  for (const group of categories.values()) {
    if (Math.abs(group.delta) < .005) group.delta = 0
    group.items.sort(magnitude)
  }
  return [...categories.values()].sort(magnitude)
}
