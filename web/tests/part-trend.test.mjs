import assert from 'node:assert/strict'
import test from 'node:test'
import { incomeByMonth, partTrend, plannedByMonth, pocketsByMonth } from '../src/design/partTrend.ts'

const amounts = new Map(Array.from({ length: 30 }, (_, i) => [`${2022 + Math.floor(i / 12)}-${String(i % 12 + 1).padStart(2, '0')}`, 1000 * (i + 1)]))

test('income counts only recorded months', () => {
  const months = ['2024-01', '2024-02', '2024-03']
  const income = incomeByMonth({ months, asset_series: [
    { values: [10.1, 10.1, 20], observation_status: ['observed', 'carried', 'observed'] },
    { values: [0, 5, 0.2], observation_status: ['missing', 'observed', 'observed'] },
  ] })
  assert.deepEqual([...income], [['2024-01', 1010], ['2024-03', 2020], ['2024-02', 500]])
})

test('costs leave out what a pocket pays', () => {
  const months = { '2024-02': {
    costs: [{ amount_cents: 300 }, { amount_cents: 50, pocket_id: 'trips' }, { amount_cents: 200 }],
    pockets: [{ amount_cents: 70 }], wealth: [],
  } }
  assert.deepEqual([...plannedByMonth(months, 'costs')], [['2024-02', 500]])
  assert.deepEqual([...plannedByMonth(months, 'pockets')], [['2024-02', 70]])
  assert.deepEqual([...plannedByMonth(months, 'wealth')], [['2024-02', 0]])
})

test('pockets add up from the first to the last month in which one changed', () => {
  const months = ['2024-01', '2024-02', '2024-03', '2024-04', '2024-05']
  const row = (category_id, values, observed) => ({ category_id, values, observation_status: months.map(month => observed.includes(month) ? 'observed' : 'carried') })
  const summary = { months, asset_series: [
    row('budget:pockets', [0, 10.5, 10.5, 40, 40], ['2024-02', '2024-04']),
    row('budget:pockets', [0, 0, 5, 5, 5], ['2024-03']),
    row('cars', [900, 900, 900, 900, 900], months),
  ] }
  assert.deepEqual([...pocketsByMonth(summary)], [['2024-02', 1050], ['2024-03', 1550], ['2024-04', 4500]])
  assert.equal(pocketsByMonth({ months, asset_series: summary.asset_series.slice(2) }).size, 0)
})

test('a trend ends with the last recorded month and averages as many months as asked for up to today', () => {
  const trend = partTrend(amounts, '2024-02', 3, '2024-04')
  assert.deepEqual(trend.months, ['2024-01', '2024-02', '2024-03', '2024-04', '2024-05', '2024-06'])
  assert.deepEqual(trend.values, [250, 260, 270, 280, 290, 300])
  assert.equal(trend.today, 3)
  assert.equal(trend.marked, 1)
  assert.equal(trend.average, 270)
})

test('an older month gets the months before it', () => {
  const trend = partTrend(amounts, '2022-08', 3, '2024-04')
  assert.deepEqual(trend.months, ['2022-05', '2022-06', '2022-07', '2022-08'])
  assert.equal(trend.today, 3)
  assert.equal(trend.marked, 3)
  assert.equal(trend.average, 70)
})

test('all shows every month, also those without an amount', () => {
  const trend = partTrend(new Map([['2024-01', 100], ['2024-03', 300]]), '2023-01', Infinity, '2024-04')
  assert.deepEqual(trend.values, [1, null, 3])
  assert.equal(trend.today, 2)
  assert.equal(trend.marked, undefined)
  assert.equal(trend.average, 2)
})

test('nothing recorded gives no trend', () => {
  assert.equal(partTrend(new Map(), '2024-01', 12, '2024-04'), undefined)
})
