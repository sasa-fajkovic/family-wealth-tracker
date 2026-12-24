import assert from 'node:assert/strict'
import test from 'node:test'
import { filtered, firstMonth, forecastTimeline, itemsAt, lineOf, recordedTimeline, rowsAt, sinceMonth } from '../src/design/wealth/timeline.ts'
import { monthLabels, wideChart, yearLabels, yearSpans } from '../src/design/wealth/wide.ts'

const months = ['2029-11', '2029-12', '2030-01']
const series = (asset_id, person_id, category_id, values, more = {}) => ({
  asset_id, person_id, category_id, asset_name: asset_id, person_name: person_id, category_name: category_id, category_type: 'asset', color: '#11845b',
  values, observation_months: values.map((value, i) => value === null ? null : months[i]), observation_status: values.map(value => value === null ? 'missing' : 'actual'), ...more,
})
const summary = {
  months, current_month: '2030-01', totals: [100, 700, 950], series: [], year_marker_indices: [],
  asset_series: [
    series('jar', 'alex', 'cash', [100, 200, 250]),
    series('fund', 'sam', 'funds', [null, 800, 900]),
    series('van-loan', 'sam', 'loans', [null, -300, -200], { category_type: 'liability' }),
    series('wages', 'alex', 'income', [50, 50, 50], { category_type: 'cash-inflow' }),
  ],
}

test('the recorded line adds assets, takes away debts and leaves income out', () => {
  const timeline = recordedTimeline(summary)
  assert.equal(timeline.today, 2)
  assert.deepEqual(lineOf(timeline), { debt: false, joined: true, values: [100, 700, 950] })
  assert.deepEqual(rowsAt(timeline, 2, 1).map(({ id, value, change, debt }) => ({ id, value, change, debt })), [
    { id: 'funds', value: 900, change: 100, debt: false },
    { id: 'cash', value: 250, change: 50, debt: false },
    { id: 'loans', value: 200, change: -100, debt: true },
  ])
  assert.deepEqual(rowsAt(timeline, 2).map(({ share }) => share && Math.round(share * 100)), [78, 22, null])
  assert.equal(rowsAt(timeline, 2, 0)[0].change, 900)
})

test('one person or one category narrows the same line, and debts alone read as owed', () => {
  const timeline = recordedTimeline(summary)
  assert.deepEqual(lineOf(filtered(timeline, { person: 'alex' })).values, [100, 200, 250])
  const loans = lineOf(filtered(timeline, { category: 'loans' }))
  assert.deepEqual([loans.debt, loans.values], [true, [null, 300, 200]])
  assert.equal(firstMonth(loans.values), 1)
  assert.deepEqual(itemsAt(filtered(timeline, { person: 'sam' }).holdings, 1).map(({ id }) => id), ['fund', 'van-loan'])
})

test('a later start keeps the months of every series together', () => {
  const later = sinceMonth(summary, 1)
  assert.deepEqual([later.months, later.totals, later.asset_series[1].values], [['2029-12', '2030-01'], [700, 950], [800, 900]])
  assert.deepEqual(later.asset_series[0].observation_months, ['2029-12', '2030-01'])
})

test('the forecast continues the recorded line for every item', () => {
  const projection = {
    asOf: '2030-01', months: ['2030-02', '2030-03'], totals: [1000, 1100], series: [],
    asset_series: [{ asset_id: 'jar', values: [260, 270] }, { asset_id: 'fund', values: [910, 920] }, { asset_id: 'van-loan', values: [-100, 0] }],
    asset_metadata: ['jar', 'fund', 'van-loan'].map(asset_id => ({ asset_id, annual_growth: .05, effective_include_in_current_wealth: true, effective_include_in_projections: asset_id !== 'jar' })),
  }
  const facts = { closed_at: null, expected_end: null, projected_yearly_growth: null, include_in_current_wealth: null, include_in_projections: null }
  const timeline = forecastTimeline({ historical: summary, projection }, {
    assets: [['jar', 'cash', 'alex'], ['fund', 'funds', 'sam'], ['van-loan', 'loans', 'sam'], ['idle', 'cash', 'sam']].map(([id, category_id, person_id]) => ({ id, name: id, category_id, person_id, ...facts })),
    categories: [['cash', 'asset'], ['funds', 'asset'], ['loans', 'liability']].map(([id, type]) => ({ id, name: id, type, color: '#11845b' })),
  })
  assert.deepEqual(timeline.months, [...months, '2030-02', '2030-03'])
  assert.deepEqual(timeline.holdings.map(({ id }) => id), ['jar', 'fund', 'van-loan'])
  assert.deepEqual(lineOf(timeline).values, [100, 700, 950, 1070, 1190])
  assert.equal(lineOf(timeline).joined, false)
  assert.equal(lineOf(filtered(timeline, { person: 'sam' })).joined, true)
  assert.deepEqual(rowsAt(timeline, 4, timeline.today).find(({ id }) => id === 'loans').change, -200)
})

const long = Array.from({ length: 48 }, (_, i) => `${2027 + Math.floor(i / 12)}-${String(i % 12 + 1).padStart(2, '0')}`)
const draw = (values, more) => wideChart({ months: long, values, today: 23, width: 1000, height: 300, edge: 50, ...more })

test('the wide line is solid until today, dashed after it and reaches both edges', () => {
  const chart = draw(long.map((_, i) => 1000 + i * 10))
  assert.deepEqual(chart.parts.map(({ next }) => next), [false, true])
  assert.match(chart.parts[0].line, /^M0,/)
  assert.match(chart.parts[1].line, / 1000,[\d.]+$/)
  assert.ok(chart.parts[1].line.startsWith(`M${chart.points[23].x},`))
  const apart = draw(long.map(() => 1000), { joined: false })
  assert.ok(apart.parts[1].line.startsWith(`M${apart.points[24].x},`))
  assert.ok(chart.points.every((point, i) => !i || point.y < chart.points[i - 1].y))
})

test('missing months split the line and nothing recorded draws nothing', () => {
  assert.equal(draw(long.map(() => null)), null)
  assert.equal(draw(long.map((_, i) => i > 9 && i < 13 ? null : 500), { today: 47 }).parts.length, 2)
})

test('years keep their months, always name the chosen one and thin out on small screens', () => {
  assert.deepEqual(yearSpans(long.slice(6, 20)), [{ year: '2027', from: 0, to: 5 }, { year: '2028', from: 6, to: 13 }])
  const chart = draw(long.map(() => 1000))
  assert.deepEqual(yearLabels(chart, long).map(({ label }) => label), ['2027', '2028', '2029', '2030'])
  const small = draw(long.map(() => 1000), { width: 130, edge: 10 })
  const names = yearLabels(small, long, '2029').map(({ label }) => label)
  assert.ok(names.includes("'29") && names.length < 4)
})

test('a year with one month still gets its own button without covering the next', () => {
  const some = long.slice(11, 37)
  const chart = wideChart({ months: some, values: some.map(() => 5), today: 25, width: 120, height: 200, edge: 20 })
  const labels = yearLabels(chart, some, '2030')
  assert.deepEqual(labels.map(({ year }) => year), ['2027', '2028', '2029', '2030'])
  assert.ok(labels.every(({ x }, i) => !i || x - labels[i - 1].x >= 24.9))
  assert.deepEqual(yearLabels(wideChart({ months: some, values: some.map(() => 5), today: 25, width: 900, height: 200, edge: 20 }), some).map(({ year }) => year), ['2028', '2029'])
})

test('month names count back from today', () => {
  const chart = wideChart({ months: long.slice(0, 25), values: long.slice(0, 25).map(() => 5), today: 24, width: 1000, height: 300, edge: 50 })
  assert.deepEqual(monthLabels(chart, 24).map(({ month }) => month), ['2027-01', '2027-07', '2028-01', '2028-07', '2029-01'])
})
