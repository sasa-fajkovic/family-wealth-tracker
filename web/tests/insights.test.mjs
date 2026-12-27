import assert from 'node:assert/strict'
import test from 'node:test'
import { costEntries, incomeEntries, monthsOf, moneyView } from '../src/design/insights/money.ts'

const people = [{ id: 'a', name: 'Alex' }, { id: 'b', name: 'Blair' }]
const months = ['2026-10', '2026-11', '2026-12', '2027-01']

function source(asset_id, person_id, values, category = 'Salary') {
  return {
    person_id, asset_id, asset_name: 'Job', category_id: category.toLowerCase(), category_name: category,
    values: values.map(n => n ?? 0), observation_status: values.map(n => n === null ? 'missing' : 'observed'),
  }
}
const income = incomeEntries({ months, asset_series: [
  source('first', 'a', [10.1, null, 0, null]),
  source('second', 'a', [0.2, null, -1.02, 50], 'Side'),
  source('third', 'b', [5, null, null, null]),
  source('never', 'b', [null, null, null, null]),
] }, people, [{ id: 'first', closed_at: '2026-11' }, { id: 'second', closed_at: '2026-12', show_until: '2026-12' }, { id: 'third', show_until: '2026-10' }], '2026-12')
const view = (entries, change = {}) => moneyView(entries, { months, end: 3, grouping: 'person', hidden: new Set(), ...change })
const rows = ({ rows }) => rows.map(({ id, total, state }) => [id, total, state])

test('income keeps cents, signed amounts and months without an entry apart, and averages only the months up to now', () => {
  const all = view(income)
  assert.deepEqual(all.values, [15.3, null, -1.02, 50])
  assert.deepEqual([all.total, all.average, all.latest, all.previous], [64.28, 7.14, -1.02, null])
  assert.deepEqual([all.recorded, all.expected], [2, 3])
  assert.deepEqual(rows(all), [['a', 59.28, 'on'], ['b', 5, 'on']])
  assert.deepEqual(monthsOf(income), { first: '2026-10', last: '2027-01' })
})

test('a crossed out person stays crossed out in every grouping', () => {
  const hidden = new Set(view(income).rows[0].entries)
  assert.deepEqual(rows(view(income, { hidden })), [['a', 59.28, 'off'], ['b', 5, 'on']])
  assert.equal(view(income, { hidden }).total, 5)
  assert.deepEqual(rows(view(income, { hidden, grouping: 'source' })), [['first', 10.1, 'off'], ['second', 49.18, 'off'], ['third', 5, 'on']])
  assert.deepEqual(rows(view(income, { hidden, grouping: 'category' })), [['salary', 5, 'part'], ['side', 49.18, 'off']])
  assert.equal(view(income, { hidden: new Set(['first', 'second', 'third']) }).nothing, true)
})

test('a source has ended once its last month has passed', () => {
  assert.deepEqual(income.map(({ id, ended }) => [id, ended]), [['first', true], ['second', false], ['third', true]])
})

test('one year counts only its own months, also the ones after this month', () => {
  const year = view(income, { months: months.slice(3), end: 0 })
  assert.deepEqual(year.values, [50])
  assert.deepEqual([year.total, year.average, year.latest], [50, 50, null])
  assert.deepEqual(rows(year), [['a', 50, 'on']])
})

test('costs add up by category and leave out what a pocket pays', () => {
  const line = (category_id, amount_cents, more) => ({ category_id, amount_cents, ...more })
  const costs = costEntries({
    '2026-10': { costs: [line('home', 60000), line('home', 30000), line('daily', 30050)] },
    '2026-12': { costs: [line('home', 95000), line('car', 40000, { pocket_id: 'car' })] },
  }, [{ id: 'home', name: 'Home' }, { id: 'daily', name: 'Day to day' }])
  const all = view(costs, { grouping: 'category' })
  assert.deepEqual(all.values, [1200.5, null, 950, null])
  assert.deepEqual(all.rows.map(({ name, total }) => [name, total]), [['Day to day', 300.5], ['Home', 1850]])
})
