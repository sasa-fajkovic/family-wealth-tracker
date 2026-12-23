import assert from 'node:assert/strict'
import test from 'node:test'
import { balanceChanges } from '../src/design/balanceChanges.ts'

const months = ['2026-10', '2026-11', '2026-12', '2027-01']
function row(id, group, values, fields = {}) {
  return {
    asset_id: id, asset_name: id, category_id: group, category_name: group,
    category_type: 'asset',
    values: values.map(n => n ?? 0),
    observation_months: months,
    observation_status: values.map(n => n === null ? 'missing' : 'observed'),
    ...fields,
  }
}

test('changes include additions, closures and less debt without treating income as wealth', () => {
  const data = { months, asset_series: [
    row('a', 'Bank', [0, 40, 100, 1000]),
    row('b', 'Bank', [null, null, 50, 500]),
    row('income', 'Salary', [200, 300, 400, 500], { category_type: 'cash-inflow' }),
    row('c', 'Loan', [-400, -350, -200, -100], { category_type: 'liability' }),
    row('d', 'Car', [300, 0, null, null], { closed_at: '2026-11' }),
  ] }
  const changes = balanceChanges(data, 0, 2)
  assert.deepEqual(changes.map(r => [r.id, r.delta]), [['Car', -300], ['Loan', 200], ['Bank', 150]])
  assert.equal(changes[0].items[0].after, 0)
  assert.deepEqual(changes.map(r => r.items[0].debt), [false, true, false])
  assert.equal(changes[0].items[0].closed, '2026-11')
  assert.deepEqual(changes[2].items.map(r => r.before), [0, null])
  assert.equal(changes.reduce((total, g) => total + g.delta, 0), 50)
  assert.deepEqual(balanceChanges(data, 1, 2).map(r => r.delta), [150, 110])
  for (const [from, to] of [[-1, 1], [1, 1], [2, 1], [0, 4]]) assert.deepEqual(balanceChanges(data, from, to), [])
})

test('offsetting changes remain visible by item and carried values keep their original month', () => {
  const data = { months, asset_series: [
    row('a', 'Bank', [0, 30, 30, 30], {
      observation_status: ['observed', 'observed', 'carried', 'carried'],
      observation_months: [months[0], months[1], months[1], months[1]],
    }),
    row('b', 'Bank', [30, 0, 0, 0]),
    row('c', 'Other', [0.1 + 0.2, 0.3, 0.3, 0.3]),
  ] }
  const changes = balanceChanges(data, 0, 2)
  assert.equal(changes.length, 1)
  assert.equal(changes[0].delta, 0)
  assert.deepEqual(changes[0].items.map(r => r.delta), [30, -30])
  assert.equal(changes[0].items[0].carriedFrom, '2026-11')
  assert.deepEqual(balanceChanges(data, 1, 2), [])
})
