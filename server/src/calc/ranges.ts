import type { RangeKey } from '../../../contracts/insights.js'
import { adjacentMonth } from './utils.js'

const lengths = { '6m': 6, '1y': 12, '2y': 24, '3y': 36, '5y': 60, '10y': 120 }

export function rangeStart(range: RangeKey, earliestMonth: string, currentMonth: string) {
  if (range === 'max') return earliestMonth < currentMonth ? earliestMonth : currentMonth
  if (range === 'ytd') return currentMonth.slice(0, 4) + '-01'
  return adjacentMonth(currentMonth, 1 - lengths[range]) ?? '0000-01'
}
