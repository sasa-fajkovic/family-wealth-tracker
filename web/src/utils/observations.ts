import type { SummaryResponse } from '../types'

export function recordedSummary(data: SummaryResponse): SummaryResponse {
  if (!data.current_month) return data
  const end = data.months.indexOf(data.current_month) + 1
  if (end === 0 || end === data.months.length) return data
  return {
    ...data,
    months: data.months.slice(0, end),
    totals: data.totals.slice(0, end),
    series: data.series.map(row => ({ ...row, values: row.values.slice(0, end) })),
    asset_series: data.asset_series.map(row => ({
      ...row,
      values: row.values.slice(0, end),
      observation_months: row.observation_months.slice(0, end),
      observation_status: row.observation_status.slice(0, end),
    })),
  }
}

export function hasObservation(data: SummaryResponse, index: number, id?: string, type?: SummaryResponse['series'][number]['category_type']): boolean {
  if (index < 0 || index >= data.months.length) return false
  return data.asset_series.some(series =>
    (!id || series.category_id === id) &&
    (!type || series.category_type === type) &&
    (series.observation_status?.[index] ?? 'observed') !== 'missing',
  )
}
