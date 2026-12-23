import assert from 'node:assert/strict'
import test from 'node:test'
import { paths, scenarios, snapshot, yearlyChanges } from '../src/design/projections/model.ts'

const months = Array.from({ length: 24 }, (_, i) => `${2024 + Math.floor((i + 1) / 12)}-${String((i + 1) % 12 + 1).padStart(2, '0')}`)
const straight = (start, step) => months.map((_, i) => start + step * (i + 1))

function category(id, name, rate, today, values, fields = {}) {
  return { id, name, type: 'asset', color: '#000000', projected_yearly_growth: rate, today, values, items: [{ id: id + '-item', name: name + ' item', today, values }], ...fields }
}

function household(...rows) {
  const categories = rows.map(({ today: _today, values: _values, items: _items, ...row }) => row)
  const items = rows.flatMap(row => row.items.map(item => ({ rate: row.projected_yearly_growth, included: true, ...item, category_id: row.id, category_type: row.type })))
  const historical = {
    months: ['2024-01'],
    series: rows.filter(row => row.today !== null).map(row => ({ category_id: row.id, category_name: row.name, color: row.color, values: [row.today] })),
    asset_series: items.map(item => ({ category_id: item.category_id, observation_status: [item.today === null ? 'missing' : 'observed'] })),
    asset_breakdown: items.map(item => ({ asset_id: item.id, value: item.today ?? 0, observation_status: item.today === null ? 'missing' : 'observed' })),
  }
  const projection = {
    asOf: '2024-01', months,
    series: rows.map(row => ({ category_id: row.id, category_name: row.name, color: row.color, values: row.values.map(value => value ?? 0), available: row.values.map(value => value !== null) })),
    asset_series: items.filter(item => item.values).map(item => ({ asset_id: item.id, category_id: item.category_id, values: item.values })),
    asset_metadata: items.map(item => ({ asset_id: item.id, category_id: item.category_id, annual_growth: item.rate, effective_include_in_current_wealth: item.included, effective_include_in_projections: true })),
  }
  const assets = items.map(({ id, name, category_id, expected_end = null }) => ({ id, name, category_id, expected_end }))
  return { data: { historical, projection }, categories, assets }
}

const cars = category('cars', 'Vehicles', -.1, 900, straight(900, -30))
const coins = category('coins', 'Digital coins', .25, 400, straight(400, 40))
const cash = category('cash', 'Cash', 0, 100, straight(100, 0))
const loans = category('loans', 'Loans', 0, -5000, straight(-5000, 100), { type: 'liability' })
const shares = category('shares', 'Shares', .07, null, straight(9000, 0))

test('categories keep the order of today when their values cross later', () => {
  const { data, ...lists } = household(shares, coins, loans, cash, cars)
  const plan = snapshot(data, lists, new Set())
  assert.deepEqual(plan.series.map(row => row.name), ['Vehicles', 'Digital coins', 'Cash', 'Loans', 'Shares'])
  assert.ok(plan.series[1].projected.at(-1) > plan.series[0].projected.at(-1))
})

test('each rate choice lists the multiplied rates of the categories in the projection', () => {
  const own = { ...cars, items: [{ ...cars.items[0], rate: -.5 }] }
  const { data, ...lists } = household(own, coins, cash, loans)
  const text = hidden => paths({ base: data, conservative: data, aggressive: data }, lists, new Set(hidden)).map(path => path.rates.replaceAll('\u00a0', ' '))
  assert.deepEqual(scenarios.map(scenario => scenario.name), ['0.5 × rates', '1 × rates', '1.5 × rates'])
  assert.deepEqual(text([]), ['Vehicles -5 %, Digital coins 12,5 %', 'Vehicles -10 %, Digital coins 25 %', 'Vehicles -15 %, Digital coins 37,5 %'])
  assert.deepEqual(text(['coins', 'cars']), ['', '', ''])
})

test('yearly changes open into items that add up to their category', () => {
  const mixed = category('funds', 'Funds', .07, 300, straight(300, 10), { items: [
    { id: 'small', name: 'Small fund', today: 100, values: months.map((_, i) => i < 3 ? 100 : null) },
    { id: 'large', name: 'Large fund', today: 200, values: straight(200, 10), rate: .02 },
  ] })
  const debt = { ...loans, items: [{ ...loans.items[0], expected_end: '2028-02' }] }
  const { data, ...lists } = household(mixed, debt)
  const plan = snapshot(data, lists, new Set())
  const [first, second] = [0, 12].map(start => yearlyChanges(plan, start))
  assert.deepEqual(first.map(row => [row.id, row.debt, row.before, row.after, row.delta]), [['loans', true, -5000, -3800, 1200], ['funds', false, 300, 420, 120]])
  assert.deepEqual(first[0].items.map(item => [item.label, item.before, item.after, item.delta, item.note]), [['Loans item', -5000, -3800, 1200, 'until Feb 2028']])
  assert.deepEqual(first[1].items.map(item => [item.id, item.before, item.after, item.delta]), [['large', 200, 320, 120], ['small', 100, null, -100]])
  assert.deepEqual(second[1].items.map(item => [item.id, item.before, item.after, item.delta]), [['large', 320, 440, 120]])
  assert.equal(first[1].items[0].note.replaceAll('\u00a0', ' '), '2 % per year')
})

test('what is closed today is not part of the projection', () => {
  const closed = category('old', 'Old loans', 0, 0, months.map(() => null), { type: 'liability' })
  const { data, ...lists } = household(cash, closed)
  assert.deepEqual(snapshot(data, lists, new Set()).series.map(row => row.name), ['Cash'])
})

test('a category that is not part of net worth today has no change in the first year', () => {
  const outside = { ...shares, items: [{ ...shares.items[0], included: false }] }
  const { data, ...lists } = household(outside)
  const plan = snapshot(data, lists, new Set())
  assert.deepEqual([0, 12].map(start => yearlyChanges(plan, start)[0].delta), [null, 0])
  assert.equal(yearlyChanges(plan, 0)[0].items[0].delta, null)
})
