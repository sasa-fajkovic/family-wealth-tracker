import type { SummaryResponse } from '../types'

export function monthlyBalances(summary: SummaryResponse) {
  const balances = summary.months.map<{ asset: number | null; liability: number | null }>(() => ({ asset: null, liability: null }))
  for (const row of summary.asset_series) {
    const type = row.category_type
    if (type === 'cash-inflow' || type === 'expense') continue
    row.observation_status.forEach((status, i) => {
      if (status !== 'missing') balances[i][type] = (balances[i][type] ?? 0) + row.values[i]
    })
  }
  return summary.months.map((month, i) => {
    const { asset, liability } = balances[i]
    return { month, net: asset === null && liability === null ? null : summary.totals[i], assets: asset, debts: liability }
  })
}
