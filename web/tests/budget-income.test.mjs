import assert from 'node:assert/strict'
import test from 'node:test'
import { incomeChoices, chosenIncome } from '../src/utils/budgetIncome.ts'

function entry(id, value, category = 'payment', person = 'alex') {
  return {
    asset_id: id, name: 'Pay', person_id: person, category_id: category, value, active: true,
    previous: { year_month: '2026-03', value: 4000 },
  }
}

const snapshot = {
  month: '2026-04',
  categories: [
    { id: 'payment', type: 'cash-inflow', name: 'Salary', color: '#b465e1' },
    { id: 'other', type: 'cash-inflow', name: 'Grants', color: '#bb5677' },
    { id: 'asset', type: 'asset', name: 'Savings', color: '#f08422' },
  ],
  persons: [{ id: 'alex', name: 'Alex' }, { id: 'sam', name: 'Sam' }],
  entries: [
    entry('a', 243.89), entry('b', 0.11, 'payment', 'sam'), entry('zero', 0),
    entry('gap', null), entry('cash', 1000, 'asset'), entry('charge', -50.5),
    { ...entry('award', 10, 'other'), name: 'Award' }, entry('limit', 1e17),
  ],
}
const options = incomeChoices(snapshot)
const select = (...ids) => chosenIncome(options, new Set(ids))

test('collects income by asset ID, keeps recorded zero and never fills gaps with older amounts', () => {
  assert.deepEqual(options.filter(x => x.name === 'Pay').map(x => x.id), ['a', 'zero', 'charge', 'limit', 'b'])
  assert.deepEqual(select('zero'), { cents: 0, label: 'Pay', category: 'Salary' })
  assert.equal(select('gap'), null)
  assert.equal(select('cash'), null)
  assert.equal(select('a', 'gone'), null)
})

test('combines only selected payments in cents, suggesting a name or category only when shared', () => {
  assert.deepEqual(select('a', 'b', 'a'), { cents: 24400, label: 'Pay', category: 'Salary' })
  assert.deepEqual(select('a', 'award'), { cents: 25389, label: '', category: '' })
  assert.deepEqual(select('a', 'charge'), { cents: 19339, label: 'Pay', category: 'Salary' })
  assert.equal(select('charge'), null)
  assert.equal(select('limit'), null)
  assert.equal(select(), null)
})
