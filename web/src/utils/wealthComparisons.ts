import type { SummaryResponse } from '../types'
import { owed, settled } from './debts.ts'

type Balance = Pick<SummaryResponse['asset_series'][number], 'closed_at' | 'observation_status'>

export function hasBalance(row: Balance, months: string[], index: number) {
  return row.observation_status[index] !== 'missing' || settled(row, months[index])
}

export function monthlyBalances(summary: SummaryResponse) {
  const balances = summary.months.map<{ asset: number | null; liability: number | null }>(() => ({ asset: null, liability: null }))
  for (const row of summary.asset_series) {
    const type = row.category_type
    if (type === 'cash-inflow' || type === 'expense') continue
    balances.forEach((month, i) => {
      if (hasBalance(row, summary.months, i)) month[type] = (month[type] ?? 0) + row.values[i]
    })
  }
  return summary.months.map((month, i) => {
    const { asset, liability } = balances[i]
    return { month, net: asset === null && liability === null ? null : summary.totals[i], assets: asset, debts: owed(liability) }
  })
}
