import { test } from 'node:test'
import assert from 'node:assert/strict'
import { summarize } from '../routes/summary.js'
import type { Database, DataPoint } from '../models/index.js'
import { pocketWealth } from './pocketWealth.js'

const time = '2024-01-01T00:00:00Z'
const db: Database = {
  persons: [{ id: 'a', name: 'Owner A' }],
  categories: [
    { id: 'home', name: 'Home', type: 'asset', color: '#123456', projected_yearly_growth: 0 },
    { id: 'food', name: 'Food', type: 'expense', color: '#345678', projected_yearly_growth: 0 },
  ],
  assets: [{ id: 'flat', name: 'Flat', category_id: 'home', person_id: 'a', projected_yearly_growth: null, created_at: time }],
  budget: {
    version: 2,
    pockets: [{ id: 'trip', name: 'Trip', icon: 'plane', icon_color: '#224466', open_from: '2024-02' }, { id: 'car', name: 'Car', open_from: '2024-02' }, { id: 'empty', name: 'Empty', open_from: '2024-01', closed_at: '2024-03' }],
    months: {
      '2024-02': { costs: [], pockets: [{ pocket_id: 'trip', amount_cents: 10050 }, { pocket_id: 'empty', amount_cents: 0 }], wealth: [] },
      '2024-04': { costs: [{ id: 'hotel', name: 'Hotel', category_id: 'food', amount_cents: 4000, pocket_id: 'trip' }], pockets: [{ pocket_id: 'trip', amount_cents: 1000 }], wealth: [] },
    },
    movements: [{ id: 'm', date: '2024-03-09', from: { kind: 'pocket', id: 'trip' }, to: { kind: 'pocket', id: 'car' }, amount_cents: 2050, note: '' }],
  },
}
const points: DataPoint[] = [{ id: 'p', asset_id: 'flat', year_month: '2024-01', value: 1000, created_at: time, updated_at: time }]
const summary = (options = {}) => summarize(db, points, { range: 'max', asOf: '2024-05', ...options })

test('each pocket is an asset from the month it opens to the month it closes', () => {
  const { assets, dataPoints } = pocketWealth(db)
  assert.deepEqual(assets.map(({ id, name, icon, icon_color, closed_at }) => [id, name, icon, icon_color, closed_at]),
    [['pocket:trip', 'Trip', 'plane', '#224466', undefined], ['pocket:car', 'Car', undefined, undefined, undefined], ['pocket:empty', 'Empty', undefined, undefined, '2024-03']])
  assert.deepEqual(dataPoints.map(({ asset_id, year_month, value }) => [asset_id, year_month, value]), [
    ['pocket:trip', '2024-02', 100.5], ['pocket:trip', '2024-03', 80], ['pocket:trip', '2024-04', 50],
    ['pocket:car', '2024-02', 0], ['pocket:car', '2024-03', 20.5], ['pocket:empty', '2024-01', 0], ['pocket:empty', '2024-03', 0],
  ])
})

test('net worth counts the money in pockets', () => {
  const { months, totals, current_total, gross_assets, category_breakdown, monthly_coverage } = summary()
  assert.deepEqual(months, ['2024-01', '2024-02', '2024-03', '2024-04', '2024-05'])
  assert.deepEqual(totals, [1000, 1100.5, 1100.5, 1070.5, 1070.5])
  assert.deepEqual([current_total, gross_assets], [1070.5, 1070.5])
  assert.deepEqual(category_breakdown.map(({ category_id, value }) => [category_id, value]), [['home', 1000], ['budget:pockets', 70.5]])
  assert.equal(monthly_coverage.total, 1)
})

test('a shared pocket counts for the household, a pocket of a person also for that person', () => {
  assert.deepEqual([summary({ person: 'a' }).current_total, summary({ person: 'a' }).series.length], [1000, 1])
  const budget = { ...db.budget!, pockets: db.budget!.pockets.map(pocket => pocket.id === 'trip' ? { ...pocket, person_id: 'a' } : pocket) }
  const totals = (options = {}) => {
    const { current_total, asset_series } = summarize({ ...db, budget }, points, { range: 'max', asOf: '2024-05', ...options })
    return [current_total, asset_series.map(row => [row.asset_id, row.person_id])]
  }
  assert.deepEqual(totals({ person: 'a' }), [1050, [['flat', 'a'], ['pocket:trip', 'a']]])
  assert.deepEqual(totals({ person: 'b' }), [0, []])
  assert.deepEqual(totals(), [1070.5, [['flat', 'a'], ['pocket:trip', 'a'], ['pocket:car', ''], ['pocket:empty', '']]])
  assert.deepEqual(summary({ tracking: true }).asset_series, [])
})

test('a pocket opened before any money does not lengthen the history', () => {
  const budget = { ...db.budget!, pockets: [...db.budget!.pockets, { id: 'early', name: 'Early', open_from: '2020-01' }] }
  const { months, asset_series } = summarize({ ...db, budget }, points, { range: 'max', asOf: '2024-05' })
  assert.deepEqual([months[0], asset_series.at(-1)?.values], ['2024-01', [0, 0, 0, 0, 0]])
  const year = summarize({ ...db, budget }, points, { range: '1y', asOf: '2024-05' })
  assert.deepEqual([year.months[0], year.period_start_month, year.period_delta_abs], ['2023-06', '2024-01', 70.5])
})

test('a household without pockets has no pocket category', () => {
  const { budget: _, ...plain } = db
  assert.deepEqual(summarize(plain, points, { range: 'max' }).series.map(row => row.category_id), ['home'])
})
