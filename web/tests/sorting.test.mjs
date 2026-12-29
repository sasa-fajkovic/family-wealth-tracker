import assert from 'node:assert/strict'
import { test } from 'node:test'

globalThis.window = { localStorage: { getItem: () => 'hr' } }
const { byName, sortedHousehold, sortedMonth } = await import('../src/utils/sorting.ts')
const named = (...names) => names.map(name => ({ name }))
const names = rows => rows.map(({ name }) => name)

test('names follow the alphabet of the chosen language, whatever their case, with numbers by size', () => {
  assert.deepEqual(names(byName(named('Život', 'Zubar', 'šator', 'Stan', 'Čistač', 'crkva', 'Dom', 'Garaža 10', 'Garaža 2'))),
    ['crkva', 'Čistač', 'Dom', 'Garaža 2', 'Garaža 10', 'Stan', 'šator', 'Zubar', 'Život'])
})

test('every list of a budget month is sorted, equal incomes and costs by their owner, and the answer itself stays as it was', () => {
  const lists = { income: [{ name: 'Pay', owner: 'Sam' }, { name: 'Pay', owner: 'Alex' }, { name: 'Gifts', owner: 'Sam' }], costs: [{ name: 'Rent', owner: 'Sam' }, { name: 'Rent', owner: 'Alex' }, ...named('Rent', 'Food')], wealth: named('Loan', 'Funds') }
  const month = { month: '2030-01', ...lists, pockets: named('Trips', 'Car'), skipped: [...named('Swimming', 'Music'), { name: 'Music', owner: 'Alex' }], expected: lists }
  const sorted = sortedMonth(month)
  for (const lines of [sorted, sorted.expected]) {
    assert.deepEqual(lines.income.map(({ name, owner }) => [name, owner]), [['Gifts', 'Sam'], ['Pay', 'Alex'], ['Pay', 'Sam']])
    assert.deepEqual([names(lines.costs), names(lines.wealth)], [['Food', 'Rent', 'Rent', 'Rent'], ['Funds', 'Loan']])
    assert.deepEqual(lines.costs.map(({ owner }) => owner), [undefined, undefined, 'Alex', 'Sam'])
  }
  assert.deepEqual([sorted.month, names(sorted.pockets), names(sorted.skipped)], ['2030-01', ['Car', 'Trips'], ['Music', 'Music', 'Swimming']])
  assert.deepEqual(sorted.skipped.map(({ owner }) => owner), [undefined, 'Alex', undefined])
  assert.deepEqual(names(month.costs), ['Rent', 'Rent', 'Rent', 'Food'])
  assert.deepEqual(Object.keys(sortedMonth({ ...lists, pockets: [] })), ['income', 'costs', 'wealth', 'pockets'])
})

test('people, categories, items and the costs of a property are sorted', () => {
  const household = sortedHousehold({ persons: named('Sam', 'Alex'), categories: named('Stocks', 'Cash'), assets: named('Van', 'Flat'), property_expenses: [{ label: 'Water' }, { label: 'Heating' }], balances: [] })
  assert.deepEqual([household.persons, household.categories, household.assets].map(names), [['Alex', 'Sam'], ['Cash', 'Stocks'], ['Flat', 'Van']])
  assert.deepEqual(household.property_expenses.map(({ label }) => label), ['Heating', 'Water'])
})
