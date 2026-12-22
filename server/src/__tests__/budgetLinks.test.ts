import { after, beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { stringify } from 'yaml'
import type { BudgetMonth, BudgetOverview, BudgetRule, BudgetState } from '../../../contracts/budget.js'
import { requiredAccess } from '../auth/permissions.js'
import { defaultPlanning } from '../models/planning.js'
import { householdMonth } from '../calc/balanceMonth.js'
import { simulate } from '../calc/planning.js'
import { adjacentMonth } from '../calc/utils.js'
import { deriveMonthBounds } from '../util/monthBounds.js'

const root = await mkdtemp(join(tmpdir(), 'wealth-links-'))
const yaml = join(root, 'database.yaml')
const csv = join(root, 'datapoints.csv')
process.env.DATA_FILE = yaml
process.env.DATA_POINTS_FILE = csv
process.env.LOGS_DIR = join(root, 'logs')
const { readDbAndDataPoints } = await import('../storage/index.js')
const app = new Hono()
app.onError((e, c) => e instanceof HTTPException ? e.getResponse() : c.text(e.message, 500))
app.route('/budget', (await import('../routes/budget.js')).default)
app.route('/categories', (await import('../routes/categories.js')).default)
app.route('/assets', (await import('../routes/assets.js')).default)
app.route('/data-points', (await import('../routes/dataPoints.js')).default)
after(() => rm(root, { recursive: true, force: true }))

const owner = { id: 'jo', name: 'Jo' }
const common = { color: '#234567', projected_yearly_growth: 0 }
const job = { name: 'Salary', category_id: 'work', person_id: owner.id, projected_yearly_growth: null }
const loan = { ...job, name: 'Mortgage', category_id: 'loans' }
const month = '2027-01'
const salary = { month, amount_cents: 500000 }

beforeEach(async () => {
  await writeFile(yaml, stringify({
    persons: [owner, { id: 'alex', name: 'Alex' }], assets: [], categories: [
      { ...common, id: 'work', name: 'Work', type: 'cash-inflow' },
      { ...common, id: 'loans', name: 'Loans', type: 'liability' },
      { ...common, id: 'cash', name: 'Cash', type: 'asset' },
    ],
  }))
  await writeFile(csv, 'id,asset_id,year_month,value,notes,created_at,updated_at\n')
})

async function request(path: string, method: string, body: unknown, status = 200) {
  const res = await app.request(path, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  if (res.status !== status) assert.fail(`${method} ${path}: ${res.status} instead of ${status}: ${await res.text()}`)
  return res
}
const post = (path: string, body: unknown, status?: number) => request(path, 'POST', body, status)
const create = (asset = job, plan: typeof salary & { initial_value?: number } = salary) => post('/assets/with-budget', { asset, plan }, 201)
const readMonth = async (value = month) => (await (await app.request('/budget/months/' + value)).json()) as BudgetMonth
const state = async () => (await (await app.request('/budget')).json()) as BudgetState

test('a confirmed payment replaces only that month, including zero and corrections from Balances', async () => {
  await create()
  const original = await state()
  const row = (await readMonth()).occurrences[0]
  assert.equal(row.link?.kind, 'income')
  assert.equal(row.link.received_cents, null)
  assert.equal(row.link.owner, owner.name)
  const receipt = { revision: original.revision, rule_id: row.source_id, month, amount_cents: 515000, previous: null }
  await post('/budget/receipt', receipt)
  const paid = await readMonth()
  assert.equal(paid.unallocated_cents, 515000)
  assert.equal(paid.occurrences.length, 1)
  const link = paid.occurrences[0].link
  assert.equal(link?.kind, 'income')
  assert.equal(link.expected_cents, 500000)
  assert.equal(link.received_cents, 515000)
  const { db, dataPoints: receipts } = await readDbAndDataPoints()
  const before = householdMonth(db, receipts, '2026-12').balances[0]
  assert.deepEqual(before.plan, { status: 'upcoming', month })
  const card = householdMonth(db, receipts, month).balances[0]
  assert.equal(card.value, 5150)
  assert.deepEqual(card.plan, { status: 'scheduled', id: row.id, amount_cents: 500000 })
  const planning = defaultPlanning('2026-12')
  const simulation = simulate(db, receipts, planning)
  assert.equal(simulation.months[0].expected_flow_cents, 515000)
  assert.equal(simulation.ignored_future_points, 0)
  assert.equal(simulate(db, receipts, { ...planning, include_budget: false }).ignored_future_points, 1)
  assert.equal((await readMonth('2027-02')).totals.income_cents, 500000)
  assert.deepEqual(await state(), original)
  await post('/budget/receipt', receipt, 409)
  await post('/budget/receipt', { ...receipt, previous: link.receipt, amount_cents: 0 })
  assert.equal((await readMonth()).totals.income_cents, 0)
  await post('/data-points/batch', { items: [{ asset_id: 'salary', year_month: month, value: 5010.12, notes: 'Extra hours' }] })
  assert.equal((await readMonth()).totals.income_cents, 501012)
  await post('/budget/receipt', { ...receipt, previous: link.receipt }, 409)
  const fresh = (await readMonth()).occurrences[0].link
  assert.equal(fresh?.kind, 'income')
  await post('/budget/receipt', { ...receipt, previous: fresh.receipt })
  const { dataPoints } = await readDbAndDataPoints()
  assert.equal(dataPoints.length, 1)
  assert.equal(dataPoints[0].notes, 'Extra hours')
  assert.equal(dataPoints[0].value, 5150)
  const overview = await (await app.request('/budget/months/2027-02?include=overview')).json() as BudgetOverview
  assert.equal(overview.history.at(-2)?.unallocated_cents, 515000)
  assert.equal(overview.month.totals.income_cents, 500000)
  await request('/data-points/' + dataPoints[0].id, 'DELETE', undefined)
  assert.equal((await readMonth()).totals.income_cents, 500000)
})

test('corrections can include an income reversal without changing the next expectation', async () => {
  await create()
  const row = (await readMonth()).occurrences[0]
  await post('/budget/receipt', { revision: (await state()).revision, rule_id: row.source_id, month, amount_cents: -1234, previous: null })
  assert.equal((await readMonth()).unallocated_cents, -1234)
  assert.equal((await readMonth('2027-02')).totals.income_cents, 500000)
})

test('copy and clear operate on expectations, without moving or erasing recorded income', async () => {
  await create(job, { ...salary, initial_value: 5150 })
  const action = { kind: 'copy', from: month, month: '2027-02', carry: true, revision: (await state()).revision }
  const preview = await (await post('/budget/month-action', { ...action, mode: 'preview' })).json() as BudgetMonth
  assert.equal(preview.totals.income_cents, 500000)
  await post('/budget/month-action', { ...action, mode: 'apply' })
  assert.deepEqual(await readMonth(action.month), preview)
  assert.equal((await readMonth('2027-03')).totals.income_cents, 500000)
  await post('/budget/month-action', { kind: 'clear', month, mode: 'apply', revision: (await state()).revision })
  assert.equal((await readMonth()).occurrences.length, 0)
  assert.equal((await readDbAndDataPoints()).dataPoints[0].value, 5150)
})

test('debt payment and outstanding debt stay separate, including in an owner projection and after closing', async () => {
  await create()
  await create(loan, { month, amount_cents: 130000, initial_value: -200000 })
  const first = await readMonth()
  assert.equal(first.unallocated_cents, 370000)
  const debt = first.occurrences.find(o => o.bucket === 'fixed')!
  assert.equal(debt.link?.kind, 'debt')
  assert.equal(debt.link.balance_cents, -20000000)
  const { db, dataPoints } = await readDbAndDataPoints()
  const p = defaultPlanning(month)
  assert.equal(simulate(db, dataPoints, p, owner.id).months[0].expected_flow_cents, 370000)
  assert.equal(simulate(db, dataPoints, p, 'alex').months[0].expected_flow_cents, 0)
  assert.equal(dataPoints.length, 1)
  await post('/budget/receipt', { revision: (await state()).revision, rule_id: debt.source_id, month, amount_cents: 130000, previous: null }, 400)
  await post('/data-points', { asset_id: 'mortgage', year_month: '2027-03', value: 0 }, 201)
  await request('/assets/mortgage?budget_revision=' + (await state()).revision, 'PATCH', { closed_at: '2027-03' })
  assert.equal((await readMonth('2027-03')).totals.fixed_cents, 130000)
  assert.equal((await readMonth('2027-04')).totals.fixed_cents, 0)
  assert.equal((await readMonth()).totals.fixed_cents, 130000)
  const action = { kind: 'copy', from: month, month: '2027-04', carry: false, revision: (await state()).revision }
  await post('/budget/month-action', { ...action, mode: 'preview' }, 400)
  await post('/budget/month-action', { ...action, mode: 'apply' }, 400)
})

test('archive keeps the current month and history, prevents future copies and guards deletion', async () => {
  const now = deriveMonthBounds([]).currentMonth
  const past = adjacentMonth(now, -1)!
  const future = adjacentMonth(now, 1)!
  await create(job, { ...salary, month: past, initial_value: 4550 })
  await request('/assets/salary', 'PATCH', { name: 'New name' })
  assert.equal((await readMonth(past)).occurrences[0].link?.name, 'New name')
  const before = await state()
  await request('/assets/salary', 'PATCH', { archived: true }, 409)
  await request('/assets/salary?budget_revision=stale', 'PATCH', { archived: true }, 409)
  assert.deepEqual(await state(), before)
  await request('/assets/salary?budget_revision=' + before.revision, 'PATCH', { archived: true })
  assert.equal((await readMonth(now)).totals.income_cents, salary.amount_cents)
  assert.equal((await readMonth(past)).totals.income_cents, 455000)
  assert.equal((await readMonth(future)).occurrences.length, 0)
  const archived = await state()
  await post('/budget/month-action', { kind: 'copy', from: past, month: future, carry: true, revision: archived.revision, mode: 'apply' }, 400)
  await post('/budget/month-action', { kind: 'copy', from: past, month: future, carry: false, revision: archived.revision, mode: 'apply' }, 400)
  await request('/assets/salary?force=true', 'DELETE', undefined, 409)
  await request('/assets/salary?force=true&budget_revision=' + before.revision, 'DELETE', undefined, 409)
  await request('/assets/salary?force=true&expected_count=1&budget_revision=' + archived.revision, 'DELETE', undefined)
  assert.equal((await state()).budget.rules.length, 0)
  assert.equal((await readDbAndDataPoints()).dataPoints.length, 0)
})

test('invalid links and failed combined writes leave the household unchanged', async () => {
  await post('/assets/with-budget', { asset: loan, plan: { ...salary, initial_value: 30 } }, 400)
  await post('/assets/with-budget', { asset: { ...job, category_id: 'cash' }, plan: salary }, 400)
  const empty = await readDbAndDataPoints()
  assert.equal(empty.dataPoints.length, 0)
  assert.equal(empty.db.assets.length, 0)
  assert.equal(empty.db.budget, undefined)
  await create()
  const current = await state()
  const rule = current.budget.rules[0]
  const attempt = (rules: BudgetRule[]) => request('/budget', 'PUT', { ...current, budget: { ...current.budget, rules } }, 400)
  await attempt([rule, { ...rule, id: 'twice' }])
  await attempt([{ ...rule, asset_id: 'missing' }])
  await attempt([{ ...rule, revisions: [{ ...rule.revisions[0], bucket: 'fixed' }] }])
  await attempt([{ ...rule, exceptions: [{ month, timing: { month: '2027-02' } }] }])
  await attempt([{ ...rule, exceptions: [{ month, bucket: 'fixed' }] }])
  await request('/assets/salary', 'PATCH', { category_id: 'loans' }, 400)
  assert.deepEqual(await state(), current)
})

test('unsafe household amounts cannot break linked budget totals', async () => {
  await post('/assets/with-budget', { asset: loan, plan: { ...salary, initial_value: -1e20 } }, 400)
  await post('/assets/with-budget', { asset: job, plan: { ...salary, initial_value: 1e20 } }, 400)
  await create()
  await create(loan, { month, amount_cents: 50000 })
  const before = await readDbAndDataPoints()
  const plan = await state()
  const rule = plan.budget.rules.find(rule => rule.asset_id === 'salary')!
  await post('/budget/receipt', { revision: plan.revision, rule_id: rule.id, month, amount_cents: 9007199254740000, previous: null }, 400)
  assert.deepEqual(await readDbAndDataPoints(), before)
})

test('coupled writes require the permissions of each resource', () => {
  assert.deepEqual(requiredAccess('POST', '/api/v1/assets/with-budget'), ['setup', 'budget', 'balances'])
  assert.deepEqual(requiredAccess('POST', '/api/v1/budget/receipt'), ['balances'])
  assert.deepEqual(requiredAccess('PATCH', '/api/v1/assets/a', new URLSearchParams('budget_revision=x')), ['setup', 'budget'])
  assert.deepEqual(requiredAccess('DELETE', '/api/v1/assets/a', new URLSearchParams('force=true&budget_revision=x')), ['setup', 'balances', 'budget'])
})

test('links by property ID survive renames and monthly expense overrides, preventing dangling references', async () => {
  await post('/categories', { ...common, name: 'Homes', type: 'asset', item_role: 'property' }, 201)
  const home = { ...job, name: 'Lakeside', category_id: 'homes' }
  await post('/assets', home, 201)
  const mortgage = { ...loan, name: home.name, property_id: 'lakeside' }
  await post('/assets', mortgage, 201)
  await post('/assets', mortgage, 409)
  await post('/assets', { ...job, name: 'Rent', property_id: 'lakeside' }, 201)
  await post('/assets', { ...job, property_id: 'rent' }, 400)
  await request('/assets/lakeside', 'PATCH', { name: 'Lake view' })
  const current = await state()
  const rule: BudgetRule = {
    id: 'repairs', frequency: 'monthly', exceptions: [{ month: '2027-02', property_id: null }],
    revisions: [{ effective_from: month, property_id: 'lakeside', label: 'Repairs', amount_cents: 500, category: 'Housing', bucket: 'fixed' }],
  }
  await request('/budget', 'PUT', { ...current, budget: { ...current.budget, rules: [rule] } })
  const { db, dataPoints } = await readDbAndDataPoints()
  assert.equal(db.assets.filter(a => a.property_id === 'lakeside').length, 2)
  assert.equal(new Set(db.assets.map(a => a.id)).size, 3)
  assert.equal(householdMonth(db, dataPoints, month).property_expenses?.[0].amount_cents, 500)
  assert.equal(householdMonth(db, dataPoints, '2027-02').property_expenses, undefined)
  assert.equal((await readMonth('2027-03')).occurrences[0].property_id, 'lakeside')
  await request('/assets/lakeside?force=true', 'DELETE', undefined, 400)
  await request('/categories/homes', 'PATCH', { item_role: 'name' }, 400)
})
