import test from 'node:test'
import assert from 'node:assert/strict'
import { monthlyBalances } from '../src/utils/wealthComparisons.ts'
import { balanceGroups, groupHistory } from '../src/design/balanceGroups.ts'

function summary(months, accounts) {
  const asset_series = accounts.map(([id, name, type, values, fields = {}]) => ({
    asset_id: id, asset_name: name, person_id: 'alex', color: '#123456', ...fields,
    category_id: fields.category_id ?? id, category_name: name, category_type: type,
    observation_status: values.map(v => v === null ? 'missing' : 'observed'),
    values: values.map(v => v ?? 0),
  }))
  return {
    months, asset_series, series: asset_series,
    category_breakdown: asset_series.map(s => ({ ...s, value: s.values.at(-1) })),
    totals: months.map((_, i) => asset_series.reduce((sum, s) => sum + s.values[i], 0)),
  }
}

test('monthly balances keep gaps apart from zero', () => {
  const rows = monthlyBalances(summary(['2026-09', '2026-10', '2026-11', '2026-12', '2027-01'], [
    ['a', 'Account', 'asset', [null, 0, 100, 200, 200]],
    ['b', 'Loan', 'liability', [null, null, -40, -25, -10]],
  ]))
  assert.deepEqual(rows.map(r => r.net), [null, 0, 60, 175, 190])
  assert.deepEqual(rows.map(r => r.assets), [null, 0, 100, 200, 200])
  assert.deepEqual(rows.map(r => r.debts), [null, null, 40, 25, 10])
})

const months = ['2024-01', '2024-02', '2024-03', '2024-04', '2024-05']
const loans = () => summary(months, [
  ['old', 'Old loan', 'liability', [-20, 0, null, null, null], { category_id: 'loans', closed_at: '2024-02' }],
  ['new', 'New loan', 'liability', [null, null, null, -90, -80], { category_id: 'loans' }],
])

test('a closed debt counts as nothing owed until the next debt starts', () => {
  const rows = monthlyBalances(loans())
  assert.deepEqual(rows.map(r => r.debts), [20, 0, 0, 90, 80])
  assert.deepEqual(rows.map(r => r.net), [-20, 0, 0, -90, -80])
  assert.deepEqual(rows.map(r => r.assets), [null, null, null, null, null])
  assert.deepEqual(groupHistory(months, loans().asset_series), { months, values: [-20, 0, 0, -90, -80] })
})

test('only groups that hold nothing but debts are shown as debts', () => {
  const data = summary(months, [
    ['loan', 'Boat loan', 'liability', [-90, -80, -70, -60, -50], { asset_icon_color: '#abcdef' }],
    ['cash', 'Savings', 'asset', [10, 20, 30, 40, 50]],
  ])
  data.asset_breakdown = data.asset_series.map(row => ({ ...row, value: row.values.at(-1) }))
  const shown = grouping => balanceGroups(data, [{ id: 'alex', name: 'Alex' }], 'all', grouping, ['#000000']).map(group => [group.name, group.debt, group.color])
  assert.deepEqual(shown('category'), [['Boat loan', true, '#123456'], ['Savings', false, '#123456']])
  assert.deepEqual(shown('item'), [['Boat loan', true, '#abcdef'], ['Savings', false, '#123456']])
  assert.deepEqual(shown('person'), [['Alex', false, '#000000']])
})
