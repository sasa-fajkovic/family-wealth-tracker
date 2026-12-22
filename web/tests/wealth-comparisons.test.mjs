import test from 'node:test'
import assert from 'node:assert/strict'
import { monthlyBalances } from '../src/utils/wealthComparisons.ts'

function summary(months, accounts) {
  const asset_series = accounts.map(([id, name, type, values]) => ({
    category_id: id, category_name: name, category_type: type,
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
  assert.deepEqual(rows.map(r => r.debts), [null, null, -40, -25, -10])
})
