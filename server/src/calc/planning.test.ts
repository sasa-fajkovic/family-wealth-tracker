import { test } from 'node:test'
import assert from 'node:assert/strict'
import { simulate } from './planning.js'
import { defaultPlanning } from '../models/planning.js'
import type { MonthEntries } from '../models/budget.js'
import type { Database, DataPoint } from '../models/index.js'

const anchor = '2024-01'
const db: Database = {
  persons: [{ id: 'a', name: 'Owner A' }, { id: 'b', name: 'Owner B' }],
  categories: [
    { id: 'asset', name: 'Assets', type: 'asset', color: '#123456', projected_yearly_growth: 0 },
    { id: 'housing', name: 'Housing', type: 'expense', color: '#345678', projected_yearly_growth: 0 },
    { id: 'income', name: 'Income', type: 'cash-inflow', color: '#089981', projected_yearly_growth: 0 },
    { id: 'loan', name: 'Loans', type: 'liability', color: '#654321', projected_yearly_growth: 0 },
  ],
  assets: ['a', 'b'].map(id => ({ id: 'asset-' + id, person_id: id, category_id: 'asset', name: 'Balance ' + id, projected_yearly_growth: 0, created_at: '2021-01-01T00:00:00Z' })),
}
function point(id: string, value: number, month = anchor): DataPoint {
  return { id: id + month, asset_id: 'asset-' + id, year_month: month, value, created_at: '2024-01-01T00:00:00Z', updated_at: '2024-01-01T00:00:00Z' }
}
const points = [point('a', 1000), point('b', 500, '2023-12'), point('a', 1300, '2024-05')]
const rent = { id: 'rent', person_id: 'a', category_id: 'income', name: 'Rent', projected_yearly_growth: null, created_at: '2021-01-01T00:00:00Z' }
function received(month: string, value: number, asset_id = 'rent'): DataPoint {
  return { ...point('a', value, month), id: asset_id + month, asset_id }
}
function budget(months: Record<string, Partial<MonthEntries>>): Database['budget'] {
  return { version: 2, pockets: [], movements: [], months: Object.fromEntries(Object.entries(months).map(([month, entries]) =>
    [month, { costs: [], pockets: [], wealth: [], ...entries }])) }
}
function cost(amount_cents: number, id = 'power') {
  return { id, name: 'Power', category_id: 'housing', amount_cents }
}
const withRent: Database = { ...db, assets: [...db.assets, rent], budget: budget({ '2024-03': { costs: [cost(0)] }, '2024-04': { costs: [cost(0)] } }) }
const rents = [...points, received('2024-03', 210), received('2024-04', 120)]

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

test('linked rent follows its income source from the rent month and carries on from the last filled month', () => {
  const p = defaultPlanning(anchor)
  p.property = { ...p.property, enabled: true, owner_id: 'b', rent_asset_id: 'rent', rent_month: '2024-03', monthly_rent_cents: 99999 }
  p.cash_pct = 20
  p.investment_pct = 30
  const m = simulate(withRent, rents, p, 'b').months
  assert.ok(m[1].events.every(event => event.kind === undefined))
  assert.deepEqual(m.slice(0, 5).map(row => row.expected_flow_cents), [0, 21000, 12000, 12000, 12000])
  assert.deepEqual([m[1].cash_cents, m[1].investments_cents, m[1].unallocated_cents], [4200, 6300, 10500])
  assert.equal(m[1].net_worth_cents, 60500)
  p.property.enabled = false
  assert.equal(simulate(withRent, rents, p).months[1].expected_flow_cents, 0)
  p.property.rent_asset_id = null
  assert.equal(simulate(withRent, rents, p, 'b').months[1].expected_flow_cents, 0)
  assert.equal(simulate(withRent, rents, p, 'a').months[1].expected_flow_cents, 21000)
  p.budget_owners = [{ source: 'income:rent', owner_id: null }]
  assert.equal(simulate(withRent, rents, p, null).months[1].expected_flow_cents, 21000)
})

test('a filled month uses its own lines, later months repeat the last filled one and closed income stops', () => {
  const household: Database = { ...withRent, assets: [...db.assets, { ...rent, closed_at: '2024-05' }],
    budget: budget({ '2024-02': { costs: [cost(3000)] }, '2024-04': { costs: [cost(5000), cost(700, 'water')], pockets: [], wealth: [{ asset_id: 'asset-b', amount_cents: 9900 }] } }) }
  const incomes = [...points, received('2024-02', 100), received('2024-03', 999), received('2024-04', 200)]
  const p = defaultPlanning(anchor)
  assert.deepEqual(simulate(household, incomes, p).months.slice(0, 6).map(row => row.expected_flow_cents), [7000, 7000, 14300, 14300, -5700, -5700])
  p.excluded_budget_sources = ['cost:power']
  assert.equal(simulate(household, incomes, p).months[2].expected_flow_cents, 19300)
  p.budget_owners = [{ source: 'cost:water', owner_id: 'b' }]
  assert.equal(simulate(household, incomes, p, 'b').months[2].expected_flow_cents, -700)
  p.include_budget = false
  assert.ok(simulate(household, incomes, p).months.every(row => !row.expected_flow_cents))
})

test('repeating costs and income count in the months in which they are due and just once never carries on', () => {
  const plan = budget({ '2024-02': { costs: [cost(5000), { ...cost(700, 'once'), every: 0 }], pockets: [{ pocket_id: 'bills', amount_cents: 1000 }] } })!
  const household: Database = { ...withRent, budget: { ...plan, pockets: [{ id: 'bills', name: 'Bills' }], repeats: {
    costs: [{ ...cost(9000, 'insurance'), pocket_id: 'bills', every: 3, first: '2024-04' }], income: [{ asset_id: 'rent', every: 2, first: '2024-02', amount_cents: 20000 }],
  } } }
  const p = defaultPlanning(anchor)
  const flows = () => simulate(household, [...points, received('2024-02', 200)], p).months.slice(0, 6).map(row => row.expected_flow_cents)
  assert.deepEqual(flows(), [14300, -5000, 6000, -5000, 15000, -14000])
  p.excluded_budget_sources = ['cost:insurance']
  assert.deepEqual(flows(), [14300, -5000, 15000, -5000, 15000, -5000])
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

test('a debt payment lowers cash until the debt is paid, and the debt unless later balances are recorded', () => {
  const kinds = ['open', 'scheduled', 'excluded']
  const debts: Database = { ...db, budget: budget({ '2024-02': { wealth: [{ asset_id: 'debt-open', amount_cents: 20000 }, { asset_id: 'debt-scheduled', amount_cents: 10000 }] } }),
    assets: [...db.assets, ...kinds.map(id => ({ id: 'debt-' + id, person_id: 'a', category_id: 'loan', name: 'Debt ' + id,
      projected_yearly_growth: 0, created_at: '2021-01-01T00:00:00Z', ...(id === 'excluded' ? { include_in_projections: false } : {}) }))] }
  const debt = (id: string, value: number, month: string, updated_at = '2024-01-01T00:00:00Z'): DataPoint =>
    ({ id: id + month + updated_at, asset_id: 'debt-' + id, year_month: month, value, created_at: updated_at, updated_at })
  const recordedDebts = [...points, debt('open', -500, anchor), debt('scheduled', -400, anchor), debt('scheduled', -200, '2024-02'),
    debt('scheduled', -300, '2024-03'), debt('scheduled', 0, '2024-03', '2024-02-01T00:00:00Z'), debt('excluded', -50, anchor), debt('excluded', 0, '2024-02')]
  const p = defaultPlanning(anchor)
  p.cash_asset_ids = ['asset-a']
  const result = simulate(debts, recordedDebts, p)
  assert.equal(result.opening.recorded_debt_cents, -95000)
  assert.deepEqual(result.months.slice(0, 5).map(m => [m.recorded_debt_cents, m.cash_cents]),
    [[-55000, 70000], [-15000, 40000], [-5000, 30000], [-5000, 30000], [-5000, 30000]])
  assert.equal(result.ignored_future_points, 2)
  assert.equal(simulate(debts, recordedDebts, p, 'b').months[1].recorded_debt_cents, 0)
})

test('a debt left out of projections is paid down by the budget even with later balances recorded', () => {
  const loan = { ...rent, id: 'car', name: 'Car loan', category_id: 'loan', include_in_projections: false }
  const household: Database = { ...db, assets: [...db.assets, loan], budget: budget({ '2024-02': { wealth: [{ asset_id: 'car', amount_cents: 5000 }] } }) }
  const p = defaultPlanning(anchor)
  p.cash_asset_ids = ['asset-a']
  const { months } = simulate(household, [...points, received(anchor, -100, 'car'), received('2024-12', -80, 'car')], p)
  assert.deepEqual(months.slice(0, 3).map(m => [m.recorded_debt_cents, m.cash_cents]), [[-5000, 95000], [0, 90000], [0, 90000]])
})

test('a payment already booked in the review is left out and investment growth starts after new contributions', () => {
  const p = defaultPlanning(anchor)
  p.investment_pct = 100
  p.investment_growth_pct = 12
  const id = 'income:rent:2024-03'
  const projected: Database = { ...withRent, review: { categories: [], imports: [], sources: [], manual: [{
    id, occurrence_id: id, plan_month: '2024-03', label: 'Rent', category: 'Income', bucket: 'income', amount_cents: 21000, date: '2024-01-30',
  }] } }
  const m = simulate(projected, rents, p).months
  assert.deepEqual([m[1].expected_flow_cents, m[2].investments_cents], [0, 12000])
  assert.equal(m[3].investments_cents, Math.round(12000 * Math.pow(1.12, 1 / 12)) + 12000)
})

test('income points in future months are not counted as ignored balances', () => {
  assert.equal(simulate(withRent, rents, defaultPlanning(anchor)).ignored_future_points, 1)
})
