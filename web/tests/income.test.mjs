import assert from 'node:assert/strict'
import test from 'node:test'
import { incomeHistory } from '../src/utils/income.ts'

const people = [{ id: 'a', name: 'Alex' }, { id: 'b', name: 'Blair' }]
const snapshot = {
  months: ['2026-10', '2026-11', '2026-12', '2027-01', '2027-02'],
  current_month: '2026-12',
  asset_series: [
    source('b', 'a', [10.1, null, 0, null, 50]),
    source('c', 'a', [0.2, null, -1.02, null, null]),
    source('d', 'a', [null, null, null, 500, null]),
    source('a', 'b', [0, null, null, null, null]),
    source('e', 'b', [null, null, null, null, null]),
  ],
}

function source(asset_id, person_id, values) {
  return {
    person_id, asset_id, asset_name: 'Same source name', category_id: 'category-' + asset_id,
    values: values.map(n => n ?? 0),
    observation_status: values.map(n => n === null ? 'missing' : 'observed'),
  }
}

test('income groups use identifiers and preserve signed entries and missing months', () => {
  const view = incomeHistory(snapshot, people, null, new Set(['a']))
  assert.deepEqual(view.chart.totals, [10.3, null, -1.02, 500, 50])
  assert.deepEqual(view.rows.map(row => [row.id, row.name, row.total]), [['a', 'Alex', 9.28], ['b', 'Blair', 0]])
  assert.equal(view.recorded, 2)
  assert.equal(view.missing, 1)
  assert.equal(view.future, 2)
  assert.equal(view.average, 4.64)
  assert.equal(view.latest, -1.02)
  assert.equal(view.previous, null)
})

test('source filters affect the chart and totals without dropping disabled sources', () => {
  const view = incomeHistory(snapshot, people, 'a', new Set(['c', 'd']))
  assert.deepEqual(view.chart.totals, [10.1, null, 0, null, 50])
  assert.deepEqual(view.rows.map(row => [row.id, row.share, row.disabled]), [
    ['b', 100, false], ['c', null, true], ['d', null, true],
  ])
  assert.equal(view.recorded, 2)
  assert.equal(view.future, 1)
  assert.equal(view.rows.at(-1).total, null)
  assert.equal(view.latest, 0)
  assert.equal(view.average, 5.05)
})

test('a blank selection, future-only and a recorded zero are distinct', () => {
  const none = incomeHistory(snapshot, people, 'a', new Set(['b', 'c', 'd']))
  assert.equal(none.noneSelected, true)
  assert.equal(none.total, null)
  assert.equal(none.future, 0)
  const future = incomeHistory(snapshot, people, 'a', new Set(['b', 'c']))
  assert.equal(future.noneSelected, false)
  assert.equal(future.average, null)
  assert.equal(future.future, 1)
  const zero = incomeHistory(snapshot, people, 'b', new Set())
  assert.equal(zero.rows.length, 1)
  assert.equal(zero.total, 0)
  assert.equal(zero.average, 0)
  assert.equal(zero.rows[0].share, null)
})

test('salary continues across employers and filters independently of person and freelancing', () => {
  const salary = { category_id: 'salary', category_name: 'Salary' }
  const data = { ...snapshot, asset_series: [
    { ...source('first', 'a', [300, 100, null, null, null]), ...salary, asset_name: 'First job' },
    { ...source('next', 'a', [null, 250, 400, null, null]), ...salary, asset_name: 'Next job' },
    { ...source('other', 'b', [100, 100, 100, null, null]), ...salary },
    { ...source('client', 'a', [null, 50, null, null, null]), category_id: 'side', category_name: 'Freelancing' },
  ] }
  const view = incomeHistory(data, people, 'a', new Set(['side']), undefined, 'type')
  assert.deepEqual(view.chart.totals, [300, 350, 400, null, null])
  assert.equal(view.average, 350)
  assert.equal(view.rows[0].name, 'Salary')
  assert.equal(view.rows[1].disabled, true)
  assert.equal(incomeHistory(data, people, null, new Set(), undefined, 'type').total, 1400)
  assert.equal(incomeHistory(data, people, 'a', new Set(), undefined, 'source').rows.length, 3)
})

test('the period starts with the first recorded month and still reaches today without any', () => {
  const months = ['2026-09', ...snapshot.months]
  const later = { ...snapshot, months, asset_series: snapshot.asset_series.map(row => ({ ...row, values: [0, ...row.values], observation_status: ['missing', ...row.observation_status] })) }
  const view = incomeHistory(later, people, null, new Set())
  assert.deepEqual(view.chart.months, snapshot.months)
  assert.deepEqual([view.end, view.recorded, view.missing], [3, 2, 1])
  assert.deepEqual(incomeHistory(later, people, 'a', new Set(['b', 'c'])).chart.months, snapshot.months)
  const planned = incomeHistory({ ...later, asset_series: later.asset_series.slice(2, 3) }, people, null, new Set())
  assert.deepEqual([planned.chart.months[0], planned.end, planned.latest], ['2026-12', 1, null])
})
