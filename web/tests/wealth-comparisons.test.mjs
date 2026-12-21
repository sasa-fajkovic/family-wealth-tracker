import test from 'node:test'
import assert from 'node:assert/strict'
import { categoryComparisons, monthlyBalances } from '../src/utils/wealthComparisons.ts'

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

test('category names and ids survive a rename, duplicate names and arbitrary languages', () => {
  const data = summary(['2026-10', '2026-11', '2026-12'], [
    ['one', 'Home', 'asset', [300, 450, 450]],
    ['two', 'Home', 'liability', [null, -250, -150]],
    ['other', 'Sparbuch', 'asset', [0, null, 300]],
    ['a', 'Salary', 'cash-inflow', [300, 300, 300]],
    ['b', 'Old home', 'asset', [30, 0, null]],
  ])
  const rows = categoryComparisons(data)
  assert.deepEqual(rows.map(r => [r.category_id, r.category_name, r.value, r.share, r.change, r.monthlyDelta]), [
    ['one', 'Home', 450, 0.5, 150, 0],
    ['two', 'Home', -150, 1 / 6, 100, 100],
    ['other', 'Sparbuch', 300, 1 / 3, 300, null],
  ])
  assert.equal(rows[1].baseline, '2026-11')
})

test('balance changes need two known months and match income by month, including zero and gaps', () => {
  const wealth = summary(['2026-09', '2026-10', '2026-11', '2026-12', '2027-01'], [
    ['a', 'Account', 'asset', [null, 0, 100, 200, 200]],
    ['b', 'Loan', 'liability', [null, null, -40, -25, -10]],
  ])
  const income = summary(['2026-10', '2026-11', '2026-12'], [
    ['s', 'Salary', 'cash-inflow', [0, null, 180]],
    ['r', 'Rent', 'cash-inflow', [null, null, 20]],
  ])
  const rows = monthlyBalances(wealth, income)
  assert.deepEqual(rows.map(r => r.net), [null, 0, 60, 175, 190])
  assert.deepEqual(rows.map(r => r.debts), [null, null, -40, -25, -10])
  assert.deepEqual(rows.map(r => r.change), [null, null, 60, 115, 15])
  assert.deepEqual(rows.map(r => r.income), [null, 0, null, 200, null])
  assert.ok(monthlyBalances(wealth, null).every(r => r.income === null))
})
