import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { ObservationIndex } from './observations.js'
import { locfFill, aggregateSummary } from './summary.js'
import type { DataPoint, Asset, Category } from '../models/index.js'

// ── Fixture helpers ──────────────────────────────────────────────────────────

function makeAsset(id: string, categoryId = 'cat1'): Asset {
  return {
    id,
    name: id,
    category_id: categoryId,
    projected_yearly_growth: null,
    person_id: 'test-person',
    created_at: '2024-01-01T00:00:00.000Z',
  }
}

function makeDP(
  assetId: string,
  yearMonth: string,
  value: number,
  updatedAt: string
): DataPoint {
  return {
    id: `dp-${assetId}-${yearMonth}`,
    asset_id: assetId,
    year_month: yearMonth,
    value,
    created_at: '2024-01-01T00:00:00.000Z',
    updated_at: updatedAt,
  }
}

// ── locfFill ─────────────────────────────────────────────────────────────────

describe('locfFill', () => {
  test('months before first data point are 0 — no backward carry', () => {
    const asset = makeAsset('a1')
    const dp = makeDP('a1', '2024-03', 1000, '2024-03-01T00:00:00.000Z')
    const months = ['2024-01', '2024-02', '2024-03', '2024-04']
    const a1 = locfFill(months, new ObservationIndex([dp]), asset).values
    assert.equal(a1[0], 0, 'before first dp: must be 0')
    assert.equal(a1[1], 0, 'before first dp: must be 0')
    assert.equal(a1[2], 1000, 'dp month: exact value')
    assert.equal(a1[3], 1000, 'after dp: carry forward')
  })

  test('upsert: latest updated_at wins for same asset+month', () => {
    const asset = makeAsset('a1')
    const early = makeDP('a1', '2024-03', 500, '2024-03-01T00:00:00.000Z')
    const late = makeDP('a1', '2024-03', 9999, '2024-03-15T00:00:00.000Z')
    const result = locfFill(['2024-03'], new ObservationIndex([early, late]), asset)
    assert.equal(result.values[0], 9999, 'later updated_at must win')
  })

  test('upsert: order in array does not matter — only updated_at', () => {
    const asset = makeAsset('a1')
    const late = makeDP('a1', '2024-03', 9999, '2024-03-15T00:00:00.000Z')
    const early = makeDP('a1', '2024-03', 500, '2024-03-01T00:00:00.000Z')
    // late comes first in array — still must win
    const result = locfFill(['2024-03'], new ObservationIndex([late, early]), asset)
    assert.equal(result.values[0], 9999)
  })

  test('no data points returns all zeros', () => {
    const asset = makeAsset('a1')
    const months = ['2024-01', '2024-02', '2024-03']
    const a1 = locfFill(months, new ObservationIndex([]), asset).values
    assert.equal(a1[0], 0)
    assert.equal(a1[1], 0)
    assert.equal(a1[2], 0)
  })

  test('multiple assets tracked independently', () => {
    const a1 = makeAsset('a1')
    const a2 = makeAsset('a2')
    const dp1 = makeDP('a1', '2024-02', 1000, '2024-02-01T00:00:00.000Z')
    const dp2 = makeDP('a2', '2024-03', 2000, '2024-03-01T00:00:00.000Z')
    const months = ['2024-01', '2024-02', '2024-03']
    const observations = new ObservationIndex([dp1, dp2])
    const first = locfFill(months, observations, a1).values
    const second = locfFill(months, observations, a2).values
    assert.equal(first[0], 0)
    assert.equal(first[1], 1000)
    assert.equal(first[2], 1000)  // LOCF carry
    assert.equal(second[0], 0)
    assert.equal(second[1], 0)
    assert.equal(second[2], 2000)
  })
})

// ── aggregateSummary ──────────────────────────────────────────────────────────

function makeCategory(id: string, name: string, color = '#000000'): Category {
  return { id, name, projected_yearly_growth: 0.07, color, type: 'asset' }
}

describe('aggregateSummary', () => {
  const months3 = ['2024-01', '2024-02', '2024-03']

  test('divide-by-zero guard: firstTotal === 0 → period_delta_pct is 0 not NaN', () => {
    // All zero data → firstTotal === 0
    const cat = makeCategory('cat1', 'Stocks')
    const asset = makeAsset('a1', 'cat1')
    const result = aggregateSummary([asset], [cat], [], months3)
    assert.equal(result.period_delta_pct, 0, 'period_delta_pct must be 0 when firstTotal === 0')
    assert.ok(!isNaN(result.period_delta_pct), 'period_delta_pct must not be NaN')
    assert.ok(isFinite(result.period_delta_pct), 'period_delta_pct must be finite')
  })

  test('divide-by-zero guard: currentTotal === 0 → all pct_of_total are 0', () => {
    const cat1 = makeCategory('cat1', 'Stocks')
    const cat2 = makeCategory('cat2', 'Bonds')
    const result = aggregateSummary([], [cat1, cat2], [], months3)
    assert.equal(result.current_total, 0)
    for (const b of result.category_breakdown) {
      assert.equal(b.pct_of_total, 0, `pct_of_total must be 0 for ${b.category_id} when currentTotal === 0`)
      assert.ok(!isNaN(b.pct_of_total), 'pct_of_total must not be NaN')
    }
  })

  test('series[] length equals categories count — all categories included even with no assets', () => {
    const cat1 = makeCategory('cat1', 'Stocks')
    const cat2 = makeCategory('cat2', 'Bonds')
    const cat3 = makeCategory('cat3', 'Real Estate')
    // Only cat1 has an asset
    const asset = makeAsset('a1', 'cat1')
    const dp = makeDP('a1', '2024-02', 5000, '2024-02-01T00:00:00.000Z')
    const result = aggregateSummary([asset], [cat1, cat2, cat3], [dp], months3)
    assert.equal(result.series.length, 3, 'must have one series per category')
    const catIds = result.series.map(s => s.category_id)
    assert.ok(catIds.includes('cat1'))
    assert.ok(catIds.includes('cat2'))
    assert.ok(catIds.includes('cat3'))
  })

  test('values[] length in each series equals months[] length', () => {
    const months6 = ['2024-01', '2024-02', '2024-03', '2024-04', '2024-05', '2024-06']
    const cat = makeCategory('cat1', 'Stocks')
    const asset = makeAsset('a1', 'cat1')
    const result = aggregateSummary([asset], [cat], [], months6)
    assert.equal(result.series[0].values.length, 6, 'values[] must have one entry per month')
    assert.equal(result.months.length, 6)
  })

  test('totals[] is per-month sum across all series', () => {
    const cat1 = makeCategory('cat1', 'Stocks')
    const cat2 = makeCategory('cat2', 'Bonds')
    const a1 = makeAsset('a1', 'cat1')
    const a2 = makeAsset('a2', 'cat2')
    // a1: 1000 from Jan, a2: 500 from Jan
    const dp1 = makeDP('a1', '2024-01', 1000, '2024-01-01T00:00:00.000Z')
    const dp2 = makeDP('a2', '2024-01', 500, '2024-01-01T00:00:00.000Z')
    const dp3 = makeDP('a1', '2024-02', 1200, '2024-02-01T00:00:00.000Z')
    const result = aggregateSummary([a1, a2], [cat1, cat2], [dp1, dp2, dp3], months3)
    // totals[0]: 1000 + 500 = 1500
    assert.equal(result.totals[0], 1500, 'Jan total must be 1500')
    // totals[1]: 1200 (a1 updated) + 500 (a2 carry) = 1700
    assert.equal(result.totals[1], 1700, 'Feb total must be 1700')
    // totals[2]: 1200 (carry) + 500 (carry) = 1700
    assert.equal(result.totals[2], 1700, 'Mar total must be 1700 (LOCF carry)')
    assert.equal(result.totals.length, 3)
  })

  test('current_total equals last element of totals[]', () => {
    const cat = makeCategory('cat1', 'Stocks')
    const asset = makeAsset('a1', 'cat1')
    const dp = makeDP('a1', '2024-03', 9999, '2024-03-01T00:00:00.000Z')
    const result = aggregateSummary([asset], [cat], [dp], months3)
    assert.equal(result.current_total, result.totals[result.totals.length - 1])
    assert.equal(result.current_total, 9999)
  })

  test('period_delta_abs and period_delta_pct computed correctly', () => {
    const cat = makeCategory('cat1', 'Stocks')
    const asset = makeAsset('a1', 'cat1')
    // first month = 1000, last month = 1500
    const dp1 = makeDP('a1', '2024-01', 1000, '2024-01-01T00:00:00.000Z')
    const dp2 = makeDP('a1', '2024-03', 1500, '2024-03-01T00:00:00.000Z')
    const result = aggregateSummary([asset], [cat], [dp1, dp2], months3)
    assert.equal(result.period_delta_abs, 500, 'delta_abs = 1500 - 1000')
    assert.equal(result.period_delta_pct, 50, 'delta_pct = 50% gain')
  })

  test('asset detail series and breakdown expose drilldown values', () => {
    const cat = makeCategory('cat1', 'Stocks', '#123456')
    const a1 = makeAsset('a1', 'cat1')
    const a2 = makeAsset('a2', 'cat1')
    const dps = [
      makeDP('a1', '2024-01', 1000, '2024-01-01T00:00:00.000Z'),
      makeDP('a1', '2024-03', 1400, '2024-03-01T00:00:00.000Z'),
      makeDP('a2', '2024-02', 500, '2024-02-01T00:00:00.000Z'),
      makeDP('a2', '2024-03', 700, '2024-03-01T00:00:00.000Z'),
    ]
    const result = aggregateSummary([a1, a2], [cat], dps, months3)

    assert.equal(result.asset_series.length, 2)
    assert.deepEqual(result.asset_series.find(s => s.asset_id === 'a1')?.values, [1000, 1000, 1400])
    assert.deepEqual(result.asset_series.find(s => s.asset_id === 'a2')?.values, [0, 500, 700])

    const a1Breakdown = result.asset_breakdown.find(row => row.asset_id === 'a1')
    assert.equal(a1Breakdown?.asset_name, 'a1')
    assert.equal(a1Breakdown?.category_name, 'Stocks')
    assert.equal(a1Breakdown?.category_type, 'asset')
    assert.equal(a1Breakdown?.person_id, 'test-person')
    assert.equal(a1Breakdown?.value, 1400)
    assert.equal(a1Breakdown?.monthly_delta_abs, 400)
    assert.equal(a1Breakdown?.period_delta_abs, 400)
  })
})

// ── flow mode (cash-inflow semantics) ────────────────────────────────────────

describe('flow mode', () => {
  const months3 = ['2024-01', '2024-02', '2024-03']

  test('locfFill flow: missing months are 0 — no carry forward', () => {
    const asset = makeAsset('a1')
    const dp = makeDP('a1', '2024-01', 500, '2024-01-01T00:00:00.000Z')
    const a1 = locfFill(months3, new ObservationIndex([dp]), asset, 'flow').values
    assert.equal(a1[0], 500, 'dp month: exact value')
    assert.equal(a1[1], 0, 'no dp: must be 0 (flow zero-fill)')
    assert.equal(a1[2], 0, 'no dp: must be 0 (flow zero-fill)')
  })

  test('aggregateSummary flow: current_total equals sum of totals', () => {
    const cat = makeCategory('cat1', 'Salary')
    const asset = makeAsset('a1', 'cat1')
    const dps = [
      makeDP('a1', '2024-01', 1000, '2024-01-01T00:00:00.000Z'),
      makeDP('a1', '2024-02', 2000, '2024-02-01T00:00:00.000Z'),
      makeDP('a1', '2024-03', 1500, '2024-03-01T00:00:00.000Z'),
    ]
    const result = aggregateSummary([asset], [cat], dps, months3, 'flow')
    assert.equal(result.current_total, 4500, 'current_total = sum across range, not last')
    assert.equal(result.totals[0] + result.totals[1] + result.totals[2], 4500)
  })

  test('aggregateSummary flow: breakdown values are sums across range', () => {
    const cat = makeCategory('cat1', 'Salary')
    const a1 = makeAsset('a1', 'cat1')
    const a2 = makeAsset('a2', 'cat1')
    const dps = [
      makeDP('a1', '2024-01', 1000, '2024-01-01T00:00:00.000Z'),
      makeDP('a1', '2024-03', 1500, '2024-03-01T00:00:00.000Z'),
      makeDP('a2', '2024-02', 800, '2024-02-01T00:00:00.000Z'),
    ]
    const result = aggregateSummary([a1, a2], [cat], dps, months3, 'flow')
    const a1Row = result.asset_breakdown.find(r => r.asset_id === 'a1')
    const a2Row = result.asset_breakdown.find(r => r.asset_id === 'a2')
    assert.equal(a1Row?.value, 2500, 'a1 sum: 1000 + 0 + 1500')
    assert.equal(a2Row?.value, 800, 'a2 sum: 0 + 800 + 0')
    assert.equal(result.category_breakdown[0].value, 3300, 'cat sum: 2500 + 800')
  })

  test('aggregateSummary flow: monthly_delta and period_delta are zeroed', () => {
    const cat = makeCategory('cat1', 'Salary')
    const asset = makeAsset('a1', 'cat1')
    const dps = [
      makeDP('a1', '2024-01', 1000, '2024-01-01T00:00:00.000Z'),
      makeDP('a1', '2024-03', 5000, '2024-03-01T00:00:00.000Z'),
    ]
    const result = aggregateSummary([asset], [cat], dps, months3, 'flow')
    assert.equal(result.monthly_delta_abs, 0, 'flow: delta semantics not meaningful')
    assert.equal(result.period_delta_abs, 0, 'flow: delta semantics not meaningful')
    assert.equal(result.period_delta_pct, 0, 'flow: delta semantics not meaningful')
  })

  test('flow: stale data point does not bleed into future months', () => {
    // Former freelance income: last entered 2019-12, range is 2024
    const asset = makeAsset('former-client', 'cat1')
    const oldDP = makeDP('former-client', '2019-12', 400, '2019-12-01T00:00:00.000Z')
    const months2024 = ['2024-01', '2024-02', '2024-03']
    const formerClient = locfFill(months2024, new ObservationIndex([oldDP]), asset, 'flow').values
    assert.equal(formerClient[0], 0)
    assert.equal(formerClient[1], 0)
    assert.equal(formerClient[2], 0)
  })
})

describe('observation provenance', () => {
  test('distinguishes explicit zero, carry and missing observations', () => {
    const months = ['2024-01', '2024-02', '2024-03']
    const assets = [makeAsset('a1'), makeAsset('a2')]
    const points = [makeDP('a1', '2024-02', 0, '2024-02-01T00:00:00Z')]
    const result = aggregateSummary(assets, [makeCategory('cat1', 'Stock')], points, months, 'stock')
    assert.deepEqual(result.asset_series[0].observation_status, ['missing', 'observed', 'carried'])
    assert.deepEqual(result.asset_series[0].observation_months, [null, '2024-02', '2024-02'])
    assert.deepEqual(result.coverage, { observed: 0, carried: 1, missing: 1, total: 2 })
    assert.equal(result.asset_breakdown[0].observation_month, '2024-02')
  })

  test('flow metadata retains explicit zero and negative observations without counting missing months', () => {
    const months = ['2024-01', '2024-02', '2024-03']
    const assets = [makeAsset('a1')]
    const points = [makeDP('a1', '2024-01', 0, '2024-01-01T00:00:00Z'), makeDP('a1', '2024-03', -20, '2024-03-01T00:00:00Z')]
    const result = aggregateSummary(assets, [makeCategory('cat1', 'Income')], points, months, 'flow')
    assert.deepEqual(result.asset_series[0].values, [0, 0, -20])
    assert.deepEqual(result.asset_series[0].observation_status, ['observed', 'missing', 'observed'])
    assert.deepEqual(result.asset_series[0].observation_months, ['2024-01', null, '2024-03'])
    assert.equal(result.current_total, -20)
  })

  test('compares updated timestamps by instant rather than timezone text', () => {
    const assets = [makeAsset('a1')]
    const points = [makeDP('a1', '2024-01', 10, '2024-01-02T01:00:00+02:00'), makeDP('a1', '2024-01', 20, '2024-01-01T23:30:00Z')]
    assert.equal(locfFill(['2024-01'], new ObservationIndex(points), assets[0]).values[0], 20)
  })

  test('offsetting cents have zero net worth and no percentage denominator', () => {
    const assets = [makeAsset('a'), makeAsset('b'), makeAsset('c', 'debt')]
    const categories: Category[] = [makeCategory('cat1', 'Cash'), { ...makeCategory('debt', 'Mortgage'), type: 'liability' }]
    const points = assets.map(({ id }, index) => makeDP(id, '2026-01', [0.1, 0.2, -0.3][index], '2026-01-01T00:00:00Z'))
    const summary = aggregateSummary(assets, categories, points, ['2026-01', '2026-02'])
    assert.equal(summary.gross_assets, 0.3)
    assert.equal(summary.current_total, 0)
    assert.equal(summary.period_delta_pct_available, false)
    assert.ok(summary.asset_breakdown.every(row => row.pct_of_total === 0))
  })

  test('adds monthly income in cents without carrying missing months', () => {
    const points = [0.1, 0.2].map((amount, index) => makeDP('a', '2026-0' + (index + 1), amount, '2026-01-01T00:00:00Z'))
    const summary = aggregateSummary([makeAsset('a')], [{ ...makeCategory('cat1', 'Pay'), type: 'cash-inflow' }], points,
      ['2026-01', '2026-02', '2026-03'], 'flow')
    assert.deepEqual(summary.totals, [0.1, 0.2, 0])
    assert.equal(summary.current_total, 0.3)
    assert.equal(summary.asset_breakdown[0].value, 0.3)
  })

  test('rejects aggregate numeric overflow instead of emitting JSON null', () => {
    const assets = [makeAsset('a1'), makeAsset('a2')]
    const points = assets.map(asset => makeDP(asset.id, '2024-01', 1e308, '2024-01-01T00:00:00Z'))
    assert.throws(() => aggregateSummary(assets, [makeCategory('cat1', 'Stock')], points, ['2024-01']), /finite numeric range/)
  })
})

describe('period baselines', () => {
  const months = ['2024-01', '2024-02', '2024-03']
  const assets = [makeAsset('a1')]
  const categories = [makeCategory('cat1', 'Stock')]
  const summarize = (points: DataPoint[], mode: 'stock' | 'flow' = 'stock') => aggregateSummary(
    assets, categories, points, months, mode,
  )

  test('skips leading missing months instead of treating their zero fill as the baseline', () => {
    const result = summarize([
      makeDP('a1', '2024-02', 100, '2024-02-01T00:00:00Z'),
      makeDP('a1', '2024-03', 150, '2024-03-01T00:00:00Z'),
    ])
    assert.deepEqual(result.totals, [0, 100, 150])
    assert.equal(result.period_start_month, '2024-02')
    assert.equal(result.period_delta_abs, 50)
    assert.equal(result.period_delta_pct, 50)
    assert.equal(result.period_delta_available, true)
    assert.equal(result.period_delta_pct_available, true)
    assert.equal(result.asset_breakdown[0].period_start_month, '2024-02')
    assert.equal(result.asset_breakdown[0].period_delta_abs, 50)
  })

  test('all missing observations have no available baseline or comparison', () => {
    const result = summarize([])
    assert.equal(result.period_start_month, null)
    assert.equal(result.period_delta_available, false)
    assert.equal(result.period_delta_pct_available, false)
    assert.equal(result.period_delta_abs, 0)
    assert.equal(result.period_delta_pct, 0)
  })

  test('an observation only at the final endpoint is not a period comparison', () => {
    const result = summarize([makeDP('a1', '2024-03', 150, '2024-03-01T00:00:00Z')])
    assert.equal(result.period_start_month, '2024-03')
    assert.equal(result.period_delta_available, false)
    assert.equal(result.period_delta_pct_available, false)
    assert.equal(result.asset_breakdown[0].period_delta_available, false)
  })

  test('the monthly change is unknown while the month before is', () => {
    const points = [makeDP('a1', '2024-03', 150, '2024-03-01T00:00:00Z')]
    for (const range of [months, ['2024-03']]) {
      const result = aggregateSummary(assets, categories, points, range)
      assert.equal(result.monthly_delta_abs, null)
      assert.equal(result.asset_breakdown[0].monthly_delta_abs, null)
    }
  })

  test('an explicitly observed zero baseline permits absolute change but no percentage', () => {
    const result = summarize([
      makeDP('a1', '2024-02', 0, '2024-02-01T00:00:00Z'),
      makeDP('a1', '2024-03', 150, '2024-03-01T00:00:00Z'),
    ])
    assert.equal(result.period_start_month, '2024-02')
    assert.equal(result.period_delta_available, true)
    assert.equal(result.period_delta_abs, 150)
    assert.equal(result.period_delta_pct_available, false)
    assert.equal(result.period_delta_pct, 0)
    assert.equal(result.asset_breakdown[0].period_delta_pct_available, false)
  })

  test('a stale observation before the range remains a valid LOCF baseline at the window start', () => {
    const result = summarize([makeDP('a1', '2023-12', 100, '2023-12-01T00:00:00Z')])
    assert.equal(result.period_start_month, '2024-01')
    assert.equal(result.period_delta_available, true)
    assert.equal(result.period_delta_pct_available, true)
    assert.equal(result.period_delta_abs, 0)
    assert.equal(result.period_delta_pct, 0)
  })

  test('future observations never provide a baseline for an earlier historical window', () => {
    const result = summarize([makeDP('a1', '2024-04', 100, '2024-04-01T00:00:00Z')])
    assert.equal(result.period_start_month, null)
    assert.equal(result.period_delta_available, false)
  })

  test('flow deltas remain unavailable even when multiple observed months exist', () => {
    const result = summarize([
      makeDP('a1', '2024-01', 100, '2024-01-01T00:00:00Z'),
      makeDP('a1', '2024-03', 150, '2024-03-01T00:00:00Z'),
    ], 'flow')
    assert.equal(result.current_total, 250)
    assert.equal(result.period_start_month, null)
    assert.equal(result.period_delta_available, false)
    assert.equal(result.period_delta_pct_available, false)
    assert.equal(result.period_delta_abs, 0)
    assert.equal(result.period_delta_pct, 0)
  })

  test('each asset uses its own first known month while the total uses the first known total', () => {
    const pair = [makeAsset('a1'), makeAsset('a2')]
    const points = [
      makeDP('a1', '2024-02', 100, '2024-02-01T00:00:00Z'),
      makeDP('a1', '2024-03', 150, '2024-03-01T00:00:00Z'),
      makeDP('a2', '2024-03', 50, '2024-03-01T00:00:00Z'),
    ]
    const result = aggregateSummary(pair, categories, points, months, 'stock')
    assert.equal(result.period_start_month, '2024-02')
    assert.equal(result.period_delta_abs, 100)
    assert.equal(result.period_delta_pct, 100)
    assert.equal(result.asset_breakdown[0].period_delta_abs, 50)
    assert.equal(result.asset_breakdown[1].period_start_month, '2024-03')
    assert.equal(result.asset_breakdown[1].period_delta_available, false)
  })
})

describe('planned timeline', () => {
  const months = ['2024-01', '2024-03', '2024-04', '2024-05']
  const assets = [makeAsset('a'), { ...makeAsset('b'), closed_at: '2024-04' }, makeAsset('later')]
  const points = [
    makeDP('a', '2024-05', 900, '2024-01-01T00:00:00Z'),
    makeDP('b', '2024-04', 0, '2024-01-01T00:00:00Z'),
    makeDP('a', '2024-02', 20, '2024-01-01T00:00:00Z'),
    makeDP('a', '2023-12', 10, '2024-01-01T00:00:00Z'),
    makeDP('b', '2024-03', 100, '2024-01-01T00:00:00Z'),
    makeDP('later', '2024-05', 15, '2024-01-01T00:00:00Z'),
  ]
  const observations = new ObservationIndex(points)
  for (const mode of ['stock', 'flow'] as const) {
    test(`${mode} extends only timelines beyond the selected month`, () => {
      const categories = [{ ...makeCategory('cat1', 'Savings'), type: mode === 'flow' ? 'cash-inflow' as const : 'asset' as const }]
      const recorded = aggregateSummary(assets, categories, observations, months.slice(0, 2), mode)
      const extended = aggregateSummary(assets, categories, observations, months, mode, '2024-03')
      assert.deepEqual(extended.totals, mode === 'flow' ? [0, 100, 0, 915] : [10, 120, 20, 915])
      assert.deepEqual(extended.asset_series[0].observation_months, mode === 'flow'
        ? [null, null, null, '2024-05'] : ['2023-12', '2024-02', '2024-02', '2024-05'])
      assert.deepEqual(extended.asset_series[1].observation_status, ['missing', 'observed', 'observed', 'missing'])
      const { series, totals, asset_series } = recorded
      assert.deepEqual({ ...extended, months: recorded.months, series, totals, asset_series }, recorded)
      assert.deepEqual(extended.coverage, mode === 'flow'
        ? { observed: 1, carried: 0, missing: 2, total: 3 }
        : { observed: 1, carried: 1, missing: 1, total: 3 })
    })
  }
  test('rejects a headline month outside the supplied timeline', () => {
    assert.throws(() => aggregateSummary([], [], observations, months, 'stock', '2023-10'), RangeError)
  })
})
