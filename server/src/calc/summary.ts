// server/src/calc/summary.ts
import type { ObservationStatus, PeriodChange, SummaryResponse } from '../../../contracts/insights.js'
export type { ObservationStatus, SummaryResponse } from '../../../contracts/insights.js'
import type { DataPoint, Asset, Category } from '../models/index.js'
import { indexObservations, type ObservationIndex } from './observations.js'
import { acceptsMonthlyEntry, isActiveItem } from '../shared/household.js'
import { isActiveInMonth, hasRecordedClosingZero } from './closure.js'

function addAmounts(left: number, right: number) {
  const cents = Math.round(left * 100) + Math.round(right * 100)
  if (!Number.isSafeInteger(cents)) throw new RangeError('Summary exceeds finite numeric range for cents')
  return cents / 100
}

export type FillMode = 'stock' | 'flow'

/**
 * Fills monthly values for each asset.
 *
 * - `stock` (default): Last Observation Carried Forward. Used for wealth
 *   (assets/liabilities) where a balance persists until updated.
 * - `flow`: zero-fill. Each month equals the data point for that month
 *   (or 0 if missing). Used for income/cash-inflow where a missing
 *   month means "no income that month", not "same as last month".
 *
 * Upsert: when multiple data points share the same asset_id + year_month,
 * the one with the latest updated_at instant wins.
 *
 * SUM-02: upsert semantics (latest updated_at wins)
 * SUM-03: stock mode — LOCF forward from first entry; 0 before first entry
 */
export function locfFill(
  months: string[],
  observations: ObservationIndex,
  asset: Asset,
  mode: FillMode = 'stock',
) {
  const values: number[] = []
  const observation_months: (string | null)[] = []
  const observation_status: ObservationStatus[] = []
  const history = observations.history(asset.id)
  let next = 0

  for (const month of months) {
    while (next < history.length && history[next].year_month <= month) next++
    const last = isActiveInMonth(asset, month) ? history[next - 1] : undefined
    const observed = last?.year_month === month
    const point = observed || mode === 'stock' ? last : undefined
    values.push(point?.value ?? 0)
    observation_months.push(point?.year_month ?? null)
    observation_status.push(observed ? 'observed' : point ? 'carried' : 'missing')
  }
  return { values, observation_months, observation_status }
}

/**
 * Aggregates filled monthly data into a SummaryResponse.
 *
 * Modes:
 *  - `stock` (default): wealth view. `current_total`, `gross_assets`,
 *    `total_liabilities`, and `category_breakdown.value` reflect the
 *    *latest* month — a stock balance.
 *  - `flow`: income view. The same fields reflect the *sum across the
 *    entire range* — the cumulative inflow over the period. `monthly_delta_abs`
 *    and period-delta percentages are not meaningful for flows and are zeroed.
 *
 * SUM-04: per-category series (all categories included, even if no assets)
 * SUM-05: per-month totals (sum across all categories)
 * SUM-06: stock — current_total = last element of totals[]; flow — current_total = sum of totals[]
 * SUM-07: period deltas start at the first known month in the selected window; availability flags distinguish missing comparisons and zero baselines.
 * SUM-08: category_breakdown with pct_of_total = 0 when currentTotal === 0
 */
export function aggregateSummary(
  assets: Asset[],
  categories: Category[],
  points: DataPoint[] | ObservationIndex,
  months: string[],
  mode: FillMode = 'stock',
  asOf = months.at(-1),
): SummaryResponse {
  const observations = indexObservations(points)
  const isFlow = mode === 'flow'
  const end = asOf === undefined ? -1 : months.indexOf(asOf)
  if (months.length && end < 0) throw new RangeError('Summary date must be in the requested range')

  function aggregateValues(values: number[]) {
    if (!isFlow) return values[end] ?? 0
    let total = 0
    for (let i = 0; i <= end; i++) total = addAmounts(total, values[i])
    return total
  }

  function monthlyChange(values: number[], known: (index: number) => boolean) {
    if (isFlow) return 0
    return end > 0 && known(end - 1) && known(end) ? addAmounts(values[end], -values[end - 1]) : null
  }

  function periodChange(values: number[], known: (index: number) => boolean): PeriodChange {
    let first = -1
    if (!isFlow) {
      for (let i = 0; i <= end; i++) {
        if (known(i)) { first = i; break }
      }
    }
    const available = first >= 0 && first < end && known(end)
    const percentageAvailable = available && values[first] !== 0
    const delta = available ? addAmounts(values[end], -values[first]) : 0
    return {
      period_start_month: first >= 0 ? months[first] : null,
      period_delta_available: available,
      period_delta_pct_available: percentageAvailable,
      period_delta_abs: delta,
      period_delta_pct: percentageAvailable ? delta / values[first] * 100 : 0,
    }
  }

  const series = categories.map(cat => ({
    ...(cat.icon && { category_icon: cat.icon }),
    category_id: cat.id, category_name: cat.name, color: cat.color, category_type: cat.type,
    values: Array<number>(months.length).fill(0),
  }))
  const categoryById = new Map(series.map(cat => [cat.category_id, cat]))
  const asset_series = assets.map(asset => {
    const cat = categoryById.get(asset.category_id)
    const data = locfFill(months, observations, asset, mode)
    if (cat) data.values.forEach((value, i) => { cat.values[i] = addAmounts(cat.values[i], value) })
    return {
      ...(asset.archived && { archived: true }),
      closed_at: asset.closed_at ?? null,
      observation_months: data.observation_months,
      observation_status: data.observation_status,
      asset_id: asset.id,
      asset_name: asset.name,
      ...(asset.icon && { asset_icon: asset.icon }),
      ...(asset.icon_color && { asset_icon_color: asset.icon_color }),
      ...(cat?.category_icon && { category_icon: cat.category_icon }),
      category_id: asset.category_id,
      category_name: cat?.category_name ?? asset.category_id,
      color: cat?.color ?? '#64748b',
      category_type: cat?.category_type ?? 'asset',
      person_id: asset.person_id,
      values: data.values,
    }
  })

  const totals = months.map((_, i) => series.reduce((sum, s) => addAmounts(sum, s.values[i]), 0))
  const currentTotal = aggregateValues(totals)
  const closedZeros = new Set(assets.filter(asset => hasRecordedClosingZero(asset, observations)).map(asset => asset.id))
  const known = (i: number) => asset_series.some(asset =>
    asset.observation_status[i] !== 'missing'
      || (asset.closed_at && months[i] > asset.closed_at && closedZeros.has(asset.asset_id)))

  const percentage = (value: number) => currentTotal === 0 ? 0 : value / currentTotal * 100
  const category_breakdown = series.map(({ values, ...category }) => {
    const value = aggregateValues(values)
    return { ...category, value, pct_of_total: percentage(value) }
  })
  const totalOf = (type: Category['type']) => category_breakdown
    .filter(category => category.category_type === type)
    .reduce((sum, category) => addAmounts(sum, category.value), 0)

  const coverage = { observed: 0, carried: 0, missing: 0, total: 0 }
  const asset_breakdown: SummaryResponse['asset_breakdown'] = []
  for (const s of asset_series) {
    const status = s.observation_status[end] ?? 'missing'
    if (!asOf || isActiveItem(s, asOf)) {
      coverage[status]++
      coverage.total++
    } else if (!isFlow || !s.observation_status.some((v, i) => i <= end && v === 'observed')) {
      continue
    }
    const value = aggregateValues(s.values)
    const recorded = (i: number) => s.observation_status[i] !== 'missing'
    asset_breakdown.push({
      ...(s.archived && { archived: true }),
      closed_at: s.closed_at,
      observation_month: s.observation_months[end] ?? null,
      observation_status: status,
      asset_id: s.asset_id,
      asset_name: s.asset_name,
      ...(s.asset_icon && { asset_icon: s.asset_icon }),
      ...(s.asset_icon_color && { asset_icon_color: s.asset_icon_color }),
      ...(s.category_icon && { category_icon: s.category_icon }),
      category_id: s.category_id,
      category_name: s.category_name,
      color: s.color,
      category_type: s.category_type,
      person_id: s.person_id,
      value,
      pct_of_total: percentage(value),
      monthly_delta_abs: monthlyChange(s.values, recorded),
      ...periodChange(s.values, recorded),
    })
  }
  const response = {
    coverage,
    months,
    series,
    totals,
    current_total: currentTotal,
    gross_assets: totalOf('asset'),
    total_liabilities: totalOf('liability'),
    monthly_delta_abs: monthlyChange(totals, known),
    ...periodChange(totals, known),
    category_breakdown,
    asset_series,
    asset_breakdown,
  }
  assertFiniteNumbers(response)
  return response
}

function assertFiniteNumbers(value: unknown): void {
  if (typeof value === 'number' && !Number.isFinite(value)) throw new RangeError('Summary exceeds finite numeric range')
  if (value !== null && typeof value === 'object') for (const child of Object.values(value)) assertFiniteNumbers(child)
}

export function observationCoverage(assets: Asset[], categories: Category[], points: DataPoint[] | ObservationIndex, month: string) {
  const observations = indexObservations(points)
  const flows = new Set(categories.filter(category => category.type === 'cash-inflow').map(category => category.id))
  const coverage = { observed: 0, carried: 0, missing: 0, total: 0 }
  for (const asset of assets) {
    if (flows.has(asset.category_id) || !acceptsMonthlyEntry(asset, month)) continue
    const last = observations.latest(asset.id, month)
    if (last?.year_month === month) coverage.observed++
    else if (last) coverage.carried++
    else coverage.missing++
    coverage.total++
  }
  return coverage
}
