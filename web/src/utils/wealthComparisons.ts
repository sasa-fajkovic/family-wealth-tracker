import type { SummaryResponse } from '../types'
import { isActiveInMonth } from './household.ts'

type Balance = Pick<SummaryResponse['asset_series'][number], 'closed_at' | 'observation_status'>

export function hasBalance(row: Balance, months: string[], index: number) {
  return row.observation_status[index] !== 'missing' || !isActiveInMonth(row, months[index])
}
