import type { Database, DataPoint } from '../models/index.js'
import type { Match } from '../models/review.js'
import { payments } from './budget.js'
import { readBudget } from './budgetData.js'

export interface PlannedRow {
  id: string
  month: string
  label: string
  category: string
  bucket: Match['bucket']
  amount_cents: number
  date: string | null
}
export type Plan = (month: string) => PlannedRow[]

export function plannedRows(db: Database, points: readonly DataPoint[]): Plan {
  const data = readBudget(db, points)
  const months = new Map<string, PlannedRow[]>()
  return month => {
    const saved = months.get(month)
    if (saved) return saved
    const rows = payments(data, month).map(({ id, kind, label, category, amount_cents, date }) => ({
      id, month, label, category, bucket: kind === 'income' ? 'income' as const : date ? 'fixed' as const : 'flexible' as const, amount_cents, date,
    }))
    months.set(month, rows)
    return rows
  }
}
