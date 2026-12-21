import { test } from 'node:test'
import assert from 'node:assert/strict'
import { simulate } from './planning.js'
import { defaultPlanning } from '../models/planning.js'
import type { Database, DataPoint } from '../models/index.js'

const anchor = '2024-01'
const db: Database = {
  persons: [{ id: 'a', name: 'Owner A' }, { id: 'b', name: 'Owner B' }],
  categories: [{ id: 'asset', name: 'Assets', type: 'asset', color: '#123456', projected_yearly_growth: 0 }],
  assets: ['a', 'b'].map(id => ({ id: 'asset-' + id, person_id: id, category_id: 'asset', name: 'Balance ' + id, projected_yearly_growth: 0, created_at: '2021-01-01T00:00:00Z' })),
}
function point(id: string, value: number, month = anchor): DataPoint {
  return { id: id + month, asset_id: 'asset-' + id, year_month: month, value, created_at: '2024-01-01T00:00:00Z', updated_at: '2024-01-01T00:00:00Z' }
}
const points = [point('a', 1000), point('b', 500, '2023-12'), point('a', 1300, '2024-05')]
const terms = { label: 'Rent', category: 'Housing', bucket: 'income' as const, amount_cents: 10000 }
const withRent: Database = { ...db, budget: { rules: [{ id: 'rent', frequency: 'monthly', revisions: [
  { effective_from: '2024-01', ...terms }, { ...terms, effective_from: '2024-04', amount_cents: 12000 },
], exceptions: [{ month: '2024-02', timing: { month: '2024-03' } }, { month: '2024-03', amount_cents: 11000 }] }], one_offs: [] } }

test('opening uses recorded and carried owner stocks, excludes future anchors, and transfers conserve household wealth', () => {
  const p = defaultPlanning(anchor)
  p.cash_asset_ids = ['asset-a']
  p.transfers = [{ id: 'fund', month: '2024-02', from_owner: 'a', to_owner: 'b', amount_cents: 10000, destination: 'investments' }]
  const family = simulate(db, points, p)
  const a = simulate(db, points, p, 'a')
  const b = simulate(db, points, p, 'b')
  assert.equal(family.opening.net_worth_cents, 150000)
  assert.equal(family.ignored_future_points, 1)
  assert.equal(b.recorded[0].observation_month, '2023-12')
  assert.deepEqual([a.months[0].net_worth_cents, b.months[0].net_worth_cents, family.months[0].net_worth_cents], [90000, 60000, 150000])
  assert.equal(b.months[0].investments_cents, 10000)
  assert.equal(family.months[3].net_worth_cents, 150000)
})

test('property deposit, disbursement, price, valuation and rent follow their individual dates', () => {
  const p = defaultPlanning(anchor)
  p.cash_asset_ids = ['asset-a']
  p.cash_pct = 100
  p.property = { ...p.property, enabled: true, owner_id: 'a', deposit_month: '2024-02', deposit_cents: 2000, closing_month: '2024-04',
    price_cents: 20000, value_cents: 19000, loan_month: '2024-03', loan_cents: 15000, rent_month: '2024-05', monthly_rent_cents: 900 }
  let m = simulate(db, points, p).months
  assert.deepEqual([m[0].cash_cents, m[0].deposit_cents, m[0].net_worth_cents], [98000, 2000, 150000])
  assert.deepEqual([m[1].cash_cents, m[1].loan_cents, m[1].net_worth_cents], [113000, -15000, 150000])
  assert.deepEqual([m[2].cash_cents, m[2].deposit_cents, m[2].property_cents, m[2].net_worth_cents], [95000, 0, 19000, 149000])
  assert.equal(m[3].net_worth_cents, 149900)
  assert.equal(m[3].events[0].kind, 'scenarioExpectedRent')
  p.property.closing_month = '2024-07'
  m = simulate(db, points, p).months
  assert.deepEqual([m[3].property_cents, m[3].loan_cents, m[3].deposit_cents, m[3].net_worth_cents], [0, -15000, 2000, 150900])
  p.property.enabled = false
  assert.ok(simulate(db, points, p).months.every(r => r.net_worth_cents === 150000))
})

test('linked rent follows effective budget terms, one-off edits and moved months exactly once', () => {
  const p = defaultPlanning(anchor)
  p.property = { ...p.property, enabled: true, owner_id: 'b', rent_rule_id: 'rent', rent_month: '2024-03', monthly_rent_cents: 99999 }
  p.cash_pct = 20
  p.investment_pct = 30
  const m = simulate(withRent, points, p, 'b').months
  assert.ok(m[1].events.every(event => event.kind === undefined))
  assert.deepEqual([m[0].expected_flow_cents, m[1].expected_flow_cents, m[2].expected_flow_cents], [0, 21000, 12000])
  assert.deepEqual([m[1].cash_cents, m[1].investments_cents, m[1].unallocated_cents], [4200, 6300, 10500])
  assert.equal(m[1].net_worth_cents, 60500)
  p.property.enabled = false
  assert.equal(simulate(withRent, points, p).months[1].expected_flow_cents, 0)
  p.property.rent_rule_id = null
  assert.equal(simulate(withRent, points, p, 'b').months[1].expected_flow_cents, 0)
  assert.equal(simulate(withRent, points, p, null).months[1].expected_flow_cents, 21000)
})

test('VSOP is contingent, negative cash stays visible, interest and principal reconcile without amplifying debt', () => {
  const p = defaultPlanning(anchor)
  p.vsop = { enabled: false, owner_id: 'a', month: '2024-02', payout_cents: 5000 }
  p.property = { ...p.property, enabled: true, closing_month: '2024-02', price_cents: 25000, value_cents: 25000,
    loan_month: '2024-02', loan_cents: 10000, loan_interest_pct: 12, monthly_principal_cents: 1000 }
  const snapshots = JSON.stringify([points, db])
  const m = simulate(db, points, p).months
  assert.deepEqual([m[0].cash_cents, m[1].cash_cents, m[1].loan_cents, m[1].net_worth_cents], [-15000, -16100, -9000, 149900])
  p.vsop.enabled = true
  const unassigned = simulate(db, points, p).months[0]
  assert.deepEqual([unassigned.net_worth_cents, unassigned.unallocated_cents], [150000, 5000])
  p.cash_pct = 100
  assert.equal(simulate(db, points, p).months[0].net_worth_cents, 155000)
  assert.equal(JSON.stringify([points, db]), snapshots)
})

test('recorded debt follows later balances, so a budgeted repayment lowers cash and debt together', () => {
  const debts: Database = { ...db, budget: { rules: [{ id: 'repay', frequency: 'monthly', revisions: [
    { label: 'Repayment', category: 'Housing', bucket: 'fixed', amount_cents: 20000, effective_from: '2024-02' },
  ], end_from: '2024-04', exceptions: [] }], one_offs: [] },
  categories: [...db.categories, { id: 'loan', name: 'Loans', type: 'liability', color: '#654321', projected_yearly_growth: 0 }],
  assets: [...db.assets, ...['scheduled', 'flat', 'excluded'].map(id => ({ id: 'debt-' + id, person_id: 'a', category_id: 'loan', name: 'Debt ' + id,
    projected_yearly_growth: 0, created_at: '2021-01-01T00:00:00Z', ...(id === 'excluded' ? { include_in_projections: false } : {}) }))] }
  const debt = (id: string, value: number, month: string, updated_at = '2024-01-01T00:00:00Z'): DataPoint =>
    ({ id: id + month + updated_at, asset_id: 'debt-' + id, year_month: month, value, created_at: updated_at, updated_at })
  const recordedDebts = [...points, debt('scheduled', -400, anchor), debt('scheduled', -200, '2024-02'), debt('scheduled', -300, '2024-03'),
    debt('scheduled', 0, '2024-03', '2024-02-01T00:00:00Z'), debt('flat', -100, anchor), debt('excluded', -50, anchor), debt('excluded', 0, '2024-02')]
  const p = defaultPlanning(anchor)
  p.cash_asset_ids = ['asset-a']
  const result = simulate(debts, recordedDebts, p)
  assert.equal(result.opening.recorded_debt_cents, -55000)
  assert.deepEqual(result.months.slice(0, 4).map(m => [m.recorded_debt_cents, m.cash_cents, m.net_worth_cents]),
    [[-35000, 80000, 95000], [-15000, 60000, 95000], [-15000, 60000, 95000], [-15000, 60000, 95000]])
  assert.equal(result.ignored_future_points, 2)
  assert.equal(simulate(debts, recordedDebts, p, 'b').months[1].recorded_debt_cents, 0)
})

test('paid-ahead occurrence is omitted and positive investment growth starts after new contributions', () => {
  const p = defaultPlanning(anchor)
  p.investment_pct = 100
  p.investment_growth_pct = 12
  const projected: Database = { ...withRent, review: { categories: [], imports: [], sources: [], manual: [{
    id: 'rule:rent:2024-02', occurrence_id: 'rule:rent:2024-02', plan_month: '2024-03', label: 'Rent', category: 'Housing',
    bucket: 'income', amount_cents: 10000, date: '2024-01-30',
  }] } }
  const m = simulate(projected, points, p).months
  assert.deepEqual([m[1].expected_flow_cents, m[1].investments_cents], [11000, 11000])
  assert.equal(m[2].investments_cents, Math.round(11000 * Math.pow(1.12, 1 / 12)) + 12000)
})
test('weekly income uses the same source through exceptions, skips and gaps', () => {
  const plan = defaultPlanning(anchor)
  plan.cash_pct = 100
  plan.budget_owners.push({ source: 'rule:weekly', owner_id: 'a' })
  const budget = {
    rules: [{
      id: 'weekly', first_date: '2024-02-01', frequency: 'weekly' as const,
      revisions: [{ effective_from: '2024-02', bucket: 'income' as const, label: 'Weekly', category: 'Work', amount_cents: 500 }],
      exceptions: [{ month: '2024-03', amount_cents: 100 }, { month: '2024-04', skip: true as const }],
      pauses: [{ from: '2024-05', until: '2024-06' }],
    }],
    one_offs: [],
  }
  const owner = simulate({ ...db, budget }, [], plan, 'a')
  const pool = simulate({ ...db, budget }, [], plan, null)
  assert.deepEqual(owner.months.slice(0, 5).map(m => m.expected_flow_cents), [2500, 400, 0, 0, 2000])
  assert.equal(owner.months[4].cash_cents, 4900)
  assert.ok(pool.months.every(m => !m.events.length && !m.expected_flow_cents))
})
