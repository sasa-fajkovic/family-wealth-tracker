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

export function categoryComparisons(summary: SummaryResponse) {
  const end = summary.months.length - 1
  const observations = new Map<string, Set<number>>()
  for (const row of summary.asset_series) {
    if (row.category_type === 'cash-inflow') continue
    const known = observations.get(row.category_id) ?? new Set<number>()
    row.observation_status.forEach((status, i) => {
      if (status !== 'missing') known.add(i)
    })
    observations.set(row.category_id, known)
  }
  const latest = new Map(summary.category_breakdown.map(row => [row.category_id, row.value]))
  const rows = summary.series.flatMap(({ values, ...category }) => {
    const known = observations.get(category.category_id)
    if (!known?.has(end) || category.category_type === 'cash-inflow') return []
    const first = values.findIndex((_, i) => known.has(i))
    const value = latest.get(category.category_id) ?? values[end]
    return [{
      ...category, value, magnitude: Math.abs(value),
      baseline: summary.months[first],
      change: first >= 0 && first < end ? value - values[first] : null,
      monthlyDelta: known.has(end - 1) ? value - values[end - 1] : null,
    }]
  })
  const total = rows.reduce((sum, row) => sum + row.magnitude, 0)
  return rows.map(row => ({ ...row, share: total ? row.magnitude / total : 0 }))
}

export type CategoryComparison = ReturnType<typeof categoryComparisons>[number]
export type MonthlyBalance = ReturnType<typeof monthlyBalances>[number]
