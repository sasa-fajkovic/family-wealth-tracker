import { after, beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Hono } from 'hono'
import { parse, stringify } from 'yaml'
import type { RestorePreview, RestoreResult } from '../../../contracts/backup.js'
import type { BudgetMonth, BudgetOverview, BudgetState, MonthEdit, Movement, MovementInput, Pocket, PocketHistory } from '../../../contracts/budget.js'
import type { BalanceMonth } from '../../../contracts/household.js'
import type { SummaryResponse } from '../../../contracts/insights.js'
import type { Asset, Database, DataPoint } from '../models/index.js'

const root = await mkdtemp(join(tmpdir(), 'wealth-budget-'))
const yaml = join(root, 'database.yaml')
const csv = join(root, 'datapoints.csv')
process.env.DATA_FILE = yaml
process.env.DATA_POINTS_FILE = csv
process.env.LOGS_DIR = join(root, 'logs')
const { encodeDataPoints } = await import('../storage/csv.js')
const { api, handleError } = await import('../api.js')
const { currentMonth } = await import('../calc/utils.js')
const app = new Hono()
app.onError(handleError)
app.route('/', api)
after(() => rm(root, { recursive: true, force: true }))

const time = '2024-01-01T00:00:00Z'
const NOW = currentMonth()
function item(id: string, category_id: string, name: string, extra: Partial<Asset> = {}): Asset {
  return { id, name, category_id, person_id: 'alex', projected_yearly_growth: null, created_at: time, ...extra }
}
const willow: Database = {
  persons: [{ id: 'alex', name: 'Alex' }, { id: 'sam', name: 'Sam' }],
  categories: [
    { id: 'salary', name: 'Salary', type: 'cash-inflow', color: '#089981', projected_yearly_growth: 0 },
    { id: 'home', name: 'Home', type: 'expense', color: '#387adc', projected_yearly_growth: 0 },
    { id: 'food', name: 'Food', type: 'expense', color: '#be8119', projected_yearly_growth: 0 },
    { id: 'funds', name: 'Funds', type: 'asset', color: '#825bce', projected_yearly_growth: 0 },
    { id: 'homes', name: 'Homes', type: 'asset', item_role: 'property', color: '#7583df', projected_yearly_growth: 0 },
    { id: 'loans', name: 'Loans', type: 'liability', color: '#dc5d57', projected_yearly_growth: 0 },
  ],
  assets: [
    item('lantern', 'salary', 'Lantern Works'), item('studio', 'salary', 'Willow Studio', { person_id: 'sam' }), item('shop', 'salary', 'Old Shop', { closed_at: '2024-03' }),
    item('fund', 'funds', 'World Fund'), item('cottage', 'homes', 'Cottage'), item('loan', 'loans', 'Home Loan', { person_id: 'sam' }),
  ],
}
function point(asset_id: string, year_month: string, value: number): DataPoint {
  return { id: `${asset_id}-${year_month}`, asset_id, year_month, value, notes: 'typed', created_at: time, updated_at: time }
}
const points = [point('lantern', '2024-01', 3000), point('studio', '2024-01', 1000), point('shop', '2024-01', 50), point('fund', '2024-01', 9000), point('loan', '2024-01', -5000)]

async function reset(db: Database = willow, recorded = points) {
  await writeFile(yaml, stringify(db))
  await writeFile(csv, encodeDataPoints(recorded))
}
beforeEach(() => reset())

const files = async () => [await readFile(yaml, 'utf8'), await readFile(csv, 'utf8')]
const get = (path: string) => app.request('/api/v1' + path)
function send(method: string, path: string, body?: unknown) {
  return app.request('/api/v1' + path, { method, headers: { 'content-type': 'application/json' }, ...(body !== undefined && { body: JSON.stringify(body) }) })
}
async function ok<T>(pending: Response | Promise<Response>, status = 200) {
  const res = await pending
  const text = await res.text()
  assert.equal(res.status, status, text)
  return JSON.parse(text) as T
}
async function refused(pending: Response | Promise<Response>, status: number, message: RegExp) {
  const before = await files()
  const res = await pending
  const text = await res.text()
  assert.equal(res.status, status, text)
  assert.match((JSON.parse(text) as { error: string }).error, message)
  assert.deepEqual(await files(), before)
}
const month = (key: string) => ok<BudgetMonth>(get('/budget/months/' + key))
const state = () => ok<BudgetState>(get('/budget'))
const patch = (key: string, edit: MonthEdit) => send('PATCH', '/budget/months/' + key, edit)
const edited = (key: string, edit: MonthEdit) => ok<BudgetMonth>(patch(key, edit))
const copy = async (key: string, from: string, revision?: string) => send('POST', `/budget/months/${key}/copy`, { from, revision: revision ?? (await state()).revision })
const addMove = (move: MovementInput) => send('POST', '/budget/movements', move)
const readPoints = async () => (await ok<DataPoint[]>(get('/data-points')))

const january: MonthEdit = {
  costs: [{ id: 'rent', name: 'Rent', category_id: 'home', amount_cents: 120000, day: 31, icon: 'house', property_id: 'cottage' }, { id: 'groceries', name: 'Groceries', category: 'food', amount_cents: 60000 }],
  wealth: [{ asset_id: 'loan', amount_cents: 50000, day: 5 }, { asset_id: 'fund', amount_cents: 20000 }],
  income: [{ asset_id: 'lantern', amount_cents: 300000, day: 25 }],
}
async function withPocket(name: string, starting?: number) {
  return ok<Pocket>(send('POST', '/budget/pockets', { name, open_from: '2023-12', ...(starting && { starting: { date: '2024-01-01', amount_cents: starting } }) }), 201)
}

test('an empty household has an empty budget and unknown months are refused', async () => {
  await reset({ ...willow, assets: [] }, [])
  assert.deepEqual((await state()).budget, { version: 2, months: {}, pockets: [], movements: [] })
  const empty = await month('2024-05')
  assert.deepEqual([empty.filled, empty.copy_from, empty.filled_months, empty.totals.left_cents, empty.ledger], [false, undefined, [], 0, []])
  assert.equal((await get('/budget/months/2024-13')).status, 400)
  assert.equal((await send('PUT', '/budget', { budget: {} })).status, 404)
  for (const path of ['/budget/month-action', '/budget/receipt', '/assets/with-budget', '/expenses']) assert.equal((await send('POST', path, {})).status, 404, path)
})

test('one edit changes both files at once and answers with the new month', async () => {
  const result = await edited('2024-01', { ...january, income: [{ asset_id: 'lantern', amount_cents: 310050, day: 25 }] })
  assert.deepEqual(result, await month('2024-01'))
  assert.deepEqual([result.totals.income_cents, result.totals.costs_cents, result.totals.wealth_cents, result.totals.left_cents], [310050 + 100000 + 5000, 180000, 70000, 165050])
  const recorded = (await readPoints()).find(p => p.id === 'lantern-2024-01')
  assert.deepEqual([recorded?.value, recorded?.notes, recorded?.created_at], [3100.5, 'typed', time])
  assert.notEqual(recorded?.updated_at, time)
  const saved = parse((await files())[0]) as Database
  assert.deepEqual(saved.budget?.months['2024-01'].costs[1], { id: 'groceries', name: 'Groceries', category_id: 'food', amount_cents: 60000 })
  assert.deepEqual(saved.budget?.months['2024-01'].income_days, { lantern: 25 })
})

test('an edit touches only the named lines and fields', async () => {
  await edited('2024-01', january)
  const before = await month('2024-01')
  const after = await edited('2024-01', { costs: [{ id: 'rent', amount_cents: 125000 }], wealth: [{ asset_id: 'loan', day: 7 }] })
  assert.deepEqual(after.costs[0], { ...before.costs[0], amount_cents: 125000 })
  assert.deepEqual(after.costs[1], before.costs[1])
  assert.deepEqual([after.wealth[0].amount_cents, after.wealth[0].day, after.wealth[1]], [50000, 7, before.wealth[1]])
  assert.deepEqual(after.income, before.income)

  const cleared = await edited('2024-01', { costs: [{ id: 'rent', day: null, icon: null, property_id: null, name: 'Flat', category_id: 'food' }], wealth: [{ asset_id: 'loan', day: null }], income: [{ asset_id: 'lantern', amount_cents: 300000, day: null }] })
  const { day, date, icon, property_id, name, category, amount_cents } = cleared.costs[0]
  assert.deepEqual([day, date, icon, property_id, name, category, amount_cents], [undefined, null, undefined, undefined, 'Flat', 'Food', 125000])
  assert.deepEqual([cleared.wealth[0].day, cleared.income[0].day], [undefined, undefined])
  assert.equal((await edited('2024-01', { income: [{ asset_id: 'lantern', amount_cents: 0 }] })).income[0].amount_cents, 0)
})

test('every kind of line takes a note, which is trimmed, kept, changed and cleared', async () => {
  await withPocket('Holiday')
  const lines = (note?: string | null): MonthEdit => ({
    costs: [{ id: 'rent', note }], pockets: [{ pocket_id: 'holiday', note }], wealth: [{ asset_id: 'loan', note }], income: [{ asset_id: 'lantern', note }],
  })
  const notes = ({ income, costs, pockets, wealth }: BudgetMonth) => [income[0], costs[0], pockets[0], wealth[0]].map(row => row.note)
  const long = 'word '.repeat(500).trim()
  await edited('2024-01', { ...january, pockets: [{ pocket_id: 'holiday', amount_cents: 100, day: 12 }] })
  assert.deepEqual(notes(await edited('2024-01', lines('  Paid late \n'))), Array(4).fill('Paid late'))
  const plain = await edited('2024-01', { costs: [{ id: 'rent', amount_cents: 1, name: 'Flat' }], pockets: [{ pocket_id: 'holiday', amount_cents: 200 }], wealth: [{ asset_id: 'loan', day: 9 }], income: [{ asset_id: 'lantern', amount_cents: 5 }] })
  assert.deepEqual(notes(plain), Array(4).fill('Paid late'))
  assert.deepEqual([plain.pockets[0].amount_cents, plain.pockets[0].day, plain.pockets[0].date], [200, 12, '2024-01-12'])
  assert.deepEqual(notes(await edited('2024-01', lines(long))), Array(4).fill(long))
  assert.deepEqual(notes(await edited('2024-01', lines('  '))), Array(4).fill(undefined))
  await edited('2024-01', lines('Again'))
  assert.deepEqual(notes(await edited('2024-01', lines(null))), Array(4).fill(undefined))
  assert.ok(!(await files())[0].includes('note'))

  const undated = await edited('2024-01', { pockets: [{ pocket_id: 'holiday', day: null }] })
  assert.deepEqual([undated.pockets[0].amount_cents, undated.pockets[0].day, undated.pockets[0].date], [200, undefined, null])
  assert.equal((await state()).budget.months['2024-01'].income_notes, undefined)
})

test('a removed line takes its note with it', async () => {
  await withPocket('Holiday')
  await edited('2024-01', {
    costs: [{ ...january.costs![0], note: 'n' }], pockets: [{ pocket_id: 'holiday', amount_cents: 100, note: 'n' }], wealth: [{ asset_id: 'loan', amount_cents: 1, note: 'n' }],
    income: [{ asset_id: 'lantern', amount_cents: 300000, note: 'n' }, { asset_id: 'studio', amount_cents: 100000, note: 'kept' }],
  })
  await edited('2024-01', { costs: [{ id: 'rent', amount_cents: null }], pockets: [{ pocket_id: 'holiday', amount_cents: null }], wealth: [{ asset_id: 'loan', amount_cents: null }], income: [{ asset_id: 'lantern', amount_cents: null }] })
  assert.deepEqual((await state()).budget.months, { '2024-01': { costs: [], pockets: [], wealth: [], income_notes: { studio: 'kept' } } })
  const back = await edited('2024-01', { ...january, pockets: [{ pocket_id: 'holiday', amount_cents: 100 }] })
  assert.ok(![...back.costs, ...back.pockets, ...back.wealth, back.income[0]].some(row => row.note))
  await ok(send('POST', '/budget/months/2024-01/clear', { revision: back.revision }))
  assert.deepEqual((await state()).budget.months, {})
})

test('null removes a line, its recorded income and finally the month', async () => {
  await withPocket('Holiday')
  await edited('2024-01', { ...january, pockets: [{ pocket_id: 'holiday', amount_cents: 100 }] })
  const less = await edited('2024-01', { costs: [{ id: 'rent', amount_cents: null }, { id: 'gone', amount_cents: null }], income: [{ asset_id: 'lantern', amount_cents: null }] })
  assert.deepEqual([less.costs.map(row => row.id), less.income.map(row => row.asset_id)], [['groceries'], ['studio', 'shop']])
  assert.ok(!(await readPoints()).some(p => p.id === 'lantern-2024-01'))
  assert.equal((await state()).budget.months['2024-01'].income_days, undefined)
  const empty = await edited('2024-01', { costs: [{ id: 'groceries', amount_cents: null }], pockets: [{ pocket_id: 'holiday', amount_cents: null }], wealth: [{ asset_id: 'loan', amount_cents: null }, { asset_id: 'fund', amount_cents: null }] })
  assert.equal(empty.filled, false)
  assert.deepEqual((await state()).budget.months, {})
})

test('a new cost gets an id and only uses categories that exist', async () => {
  const result = await edited('2024-02', { costs: [
    { name: 'Snacks', category: ' food ', amount_cents: 2000 }, { name: 'Bakery', category: 'FOOD', amount_cents: 1000 }, { id: 'power', name: 'Power', category_id: 'home', amount_cents: 4000 },
  ] })
  assert.deepEqual(result.costs.map(row => [row.name, row.category_id, row.category]), [['Snacks', 'food', 'Food'], ['Bakery', 'food', 'Food'], ['Power', 'home', 'Home']])
  assert.equal(new Set(result.costs.map(row => row.id)).size, 3)
  for (const category of ['Pets', 'Salary']) {
    await refused(patch('2024-02', { costs: [{ name: 'Vet', category, amount_cents: 3000 }] }), 400, new RegExp(`There is no cost category "${category}"`))
  }
  for (const cost of [{ amount_cents: 100 }, { name: 'X', amount_cents: 100 }, { name: 'X', category_id: 'home' }, { id: 'unknown', amount_cents: 5 }]) {
    await refused(patch('2024-02', { costs: [cost] }), 400, /Enter a name, a category and an amount/)
  }
  await refused(patch('2024-02', { costs: [{ name: 'X', category_id: 'salary', amount_cents: 1 }] }), 400, /expense category/)
  await refused(patch('2024-02', { costs: [{ name: 'X', category_id: 'home', amount_cents: 1, property_id: 'lantern' }] }), 400, /Only an asset can have linked/)
})

test('a stale revision is refused, also when only income changed', async () => {
  const { revision } = await edited('2024-01', january)
  assert.equal((await edited('2024-01', { revision, costs: [{ id: 'rent', amount_cents: 1 }] })).costs[0].amount_cents, 1)
  await refused(patch('2024-01', { revision, costs: [{ id: 'rent', amount_cents: 2 }] }), 409, /Budget changed/)
  const current = await month('2024-01')
  await ok(send('PATCH', '/data-points/studio-2024-01', { year_month: '2024-01', value: 1200 }))
  for (const pending of [patch('2024-01', { revision: current.revision, costs: [] }), copy('2024-02', '2024-01', current.revision), send('POST', '/budget/months/2024-01/clear', { revision: current.revision })]) {
    await refused(pending, 409, /Budget changed/)
  }
  assert.equal((await patch('2024-01', { revision: 'nope' })).status, 400)
  const race = await Promise.all([1, 2, 3].map(async n => (await patch('2024-01', { costs: [{ id: 'line-' + n, name: 'Line ' + n, category_id: 'home', amount_cents: n }] })).status))
  assert.deepEqual(race, [200, 200, 200])
  assert.equal((await month('2024-01')).costs.length, 5)
})

test('invalid edits leave both files unchanged', async () => {
  await withPocket('Holiday')
  await edited('2024-01', january)
  const cost = { costs: [{ id: 'rent', amount_cents: 5 }] }
  await refused(patch('2024-01', { ...cost, income: [{ asset_id: 'fund', amount_cents: 1 }] }), 400, /income source/)
  await refused(patch('2024-01', { ...cost, wealth: [{ asset_id: 'lantern', amount_cents: 1 }] }), 400, /asset or a debt/)
  await refused(patch('2024-01', { ...cost, wealth: [{ asset_id: 'cottage', day: 3 }] }), 400, /Enter an amount/)
  await refused(patch('2024-01', { ...cost, pockets: [{ pocket_id: 'gone', amount_cents: 1 }] }), 400, /Choose a pocket/)
  await refused(patch('2024-01', { ...cost, pockets: [{ pocket: 'holiday', note: 'Beach' }] }), 400, /Enter an amount for this pocket/)
  await refused(patch('2024-01', { ...cost, pockets: [{ pocket: 'Holidays', amount_cents: 1 }] }), 400, /There is no pocket "Holidays"/)
  await refused(patch('2024-01', { costs: [{ id: 'rent', pocket: 'Holidays' }] }), 400, /There is no pocket "Holidays"/)
  await refused(patch('2024-04', { income: [{ asset_id: 'shop', amount_cents: 100 }] }), 400, /"Old Shop" was closed in 2024-03/)
  await refused(patch('2024-01', { ...cost, income: [{ asset_id: 'lantern', amount_cents: 2 ** 52 }] }), 400, /exact cents/)
  for (const body of [{ costs: [{ id: 'rent', amount_cents: -1 }] }, { costs: [{ id: 'rent', amount_cents: 1.5 }] }, { costs: [{ id: 'rent', day: 32 }] }, { costs: [{ id: 'rent', note: 5 }] }, { pockets: [{ pocket: 'Holiday', amount_cents: 1, day: 0 }] }, { rules: [] }]) {
    assert.equal((await send('PATCH', '/budget/months/2024-01', body)).status, 400)
  }
  await reset(willow, [...points, { ...point('lantern', '2024-01', 5), id: 'twice' }])
  await refused(patch('2024-01', { income: [{ asset_id: 'lantern', amount_cents: 1 }] }), 400, /Two amounts exist/)
})

test('copying a month brings costs, pockets, wealth and only missing income', async () => {
  await withPocket('Holiday')
  await withPocket('Old')
  await edited('2024-01', { ...january, pockets: [{ pocket_id: 'holiday', amount_cents: 700 }] })
  await ok(addMove({ date: '2024-01-09', from: { kind: 'existing' }, to: { kind: 'pocket', id: 'holiday' }, amount_cents: 5 }), 201)
  await edited('2024-02', { costs: [{ id: 'old', name: 'Old', category_id: 'home', amount_cents: 1 }], income: [{ asset_id: 'studio', amount_cents: 0 }] })
  const result = await ok<BudgetMonth>(copy('2024-02', '2024-01'))
  assert.equal(result.copied_from, '2024-01')
  assert.deepEqual(result.costs.map(row => [row.id, row.amount_cents, row.date, row.previous_cents]), [['rent', 120000, '2024-02-29', 120000], ['groceries', 60000, null, 60000]])
  assert.deepEqual(result.income.map(row => [row.asset_id, row.amount_cents, row.date]), [['lantern', 300000, '2024-02-25'], ['studio', 0, null], ['shop', 5000, null]])
  assert.deepEqual(result.wealth.map(row => [row.asset_id, row.amount_cents]), [['loan', 50000], ['fund', 20000]])
  assert.deepEqual(result.pockets.map(row => [row.id, row.amount_cents, row.balance_cents]), [['holiday', 700, 1405], ['old', 0, 0]])
  assert.equal(result.ledger.filter(line => line.source === 'move').length, 0)
  assert.deepEqual([result.totals.moved_in_cents, (await state()).budget.movements.length], [0, 1])
  const saved = await readFile(yaml, 'utf8')
  assert.ok(!/[&*]a\d/.test(saved))

  await edited('2024-02', { costs: [{ id: 'rent', amount_cents: 130000 }] })
  assert.equal((await month('2024-01')).costs[0].amount_cents, 120000)
  assert.equal((await ok<BudgetMonth>(copy('2024-01', '2024-02'))).costs[0].amount_cents, 130000)
  assert.equal((await ok<BudgetMonth>(copy('2023-12', '2024-02'))).income.find(row => row.asset_id === 'studio')?.amount_cents, 0)
})

test('copying skips closed and archived items, hidden items and closed pockets', async () => {
  await withPocket('Holiday')
  await edited('2024-01', { ...january, pockets: [{ pocket_id: 'holiday', amount_cents: 700 }] })
  await ok(addMove({ date: '2024-01-20', from: { kind: 'pocket', id: 'holiday' }, to: { kind: 'available' }, amount_cents: 700 }), 201)
  await ok(send('PATCH', '/budget/pockets/holiday', { closed_at: '2024-02' }))
  await ok(send('PATCH', '/assets/lantern', { archived: true }))
  await ok(send('POST', '/data-points/batch', { items: [{ asset_id: 'loan', year_month: '2024-03', value: 0 }] }))
  await ok(send('PATCH', '/assets/loan', { closed_at: '2024-03' }))
  await ok(send('PATCH', '/assets/studio', { show_until: '2024-04' }))
  const april = await ok<BudgetMonth>(copy('2024-04', '2024-01'))
  assert.deepEqual([april.income.map(row => row.asset_id), april.wealth.map(row => row.asset_id), april.pockets], [['studio'], ['fund'], []])
  assert.equal((await state()).budget.months['2024-04'].income_days, undefined)
  assert.deepEqual((await ok<BudgetMonth>(copy('2024-05', '2024-01'))).income, [])
  const march = await ok<BudgetMonth>(copy('2024-03', '2024-01'))
  assert.deepEqual([march.income.map(row => row.asset_id), march.wealth.map(row => row.asset_id)], [['studio', 'shop'], ['loan', 'fund']])
  await refused(copy('2024-03', '2024-03'), 400, /another month/)
  await refused(copy('2024-03', '2023-01'), 400, /no entries to copy/)
})

test('clearing a month keeps income and moves', async () => {
  await withPocket('Holiday')
  await edited('2024-01', { ...january, pockets: [{ pocket_id: 'holiday', amount_cents: 700 }] })
  await ok(addMove({ date: '2024-01-20', from: { kind: 'existing' }, to: { kind: 'pocket', id: 'holiday' }, amount_cents: 300 }), 201)
  const before = (await files())[1]
  const result = await ok<BudgetMonth>(send('POST', '/budget/months/2024-01/clear', { revision: (await state()).revision }))
  assert.deepEqual([result.filled, result.costs, result.wealth, result.totals.income_cents, result.income[0].day], [false, [], [], 405000, undefined])
  assert.deepEqual(result.pockets.map(row => row.balance_cents), [300])
  assert.equal((await files())[1], before)
  assert.equal((await send('POST', '/budget/months/2024-01/clear', {})).status, 400)
})

test('moves are added, replaced and deleted', async () => {
  await withPocket('Holiday', 5000)
  const move = await ok<Movement>(addMove({ date: '2024-02-10', from: { kind: 'pocket', id: 'holiday' }, to: { kind: 'spent', category_id: 'food' }, amount_cents: 2000, note: ' Picnic ' }), 201)
  assert.equal(move.note, 'Picnic')
  assert.deepEqual([(await month('2024-02')).pockets[0].balance_cents, (await month('2024-02')).totals.spent_cents], [3000, 2000])
  const replaced = await ok<Movement>(send('PUT', '/budget/movements/' + move.id, { date: '2024-03-01', from: { kind: 'available' }, to: { kind: 'wealth', id: 'fund' }, amount_cents: 10 }))
  const { booked_at, ...rest } = replaced
  assert.ok(Date.now() - Date.parse(booked_at!) < 60_000)
  assert.deepEqual(rest, { id: move.id, date: '2024-03-01', from: { kind: 'available' }, to: { kind: 'wealth', id: 'fund' }, amount_cents: 10, note: '' })
  assert.deepEqual([(await month('2024-02')).pockets[0].balance_cents, (await month('2024-03')).totals.moved_out_cents], [5000, 10])
  const invested = await ok<Movement>(send('PUT', '/budget/movements/' + move.id, { date: '2024-03-01', from: { kind: 'pocket', id: 'holiday' }, to: { kind: 'wealth' }, amount_cents: 40, note: 'Shares' }))
  assert.deepEqual([invested.to, 'booked_at' in invested], [{ kind: 'wealth' }, false])
  const march = await month('2024-03')
  assert.deepEqual([march.totals.spent_cents, march.pockets[0].balance_cents, march.ledger[0].to, march.ledger[0].note], [0, 4960, { kind: 'wealth' }, 'Shares'])
  assert.equal((await send('DELETE', '/budget/movements/' + move.id)).status, 204)
  assert.equal((await state()).budget.movements.length, 1)
  await refused(send('DELETE', '/budget/movements/' + move.id), 404, /Move not found/)
  await refused(send('PUT', '/budget/movements/' + move.id, { ...rest, id: undefined }), 404, /Move not found/)
  const base = { date: '2024-02-10', amount_cents: 1 }
  await refused(addMove({ ...base, from: { kind: 'pocket', id: 'holiday' }, to: { kind: 'pocket', id: 'holiday' } }), 400, /two different places/)
  await refused(addMove({ ...base, from: { kind: 'wealth', id: 'fund' }, to: { kind: 'wealth' } }), 400, /two different places/)
  await refused(addMove({ ...base, from: { kind: 'pocket', id: 'gone' }, to: { kind: 'available' } }), 400, /pocket does not exist/)
  await refused(addMove({ ...base, from: { kind: 'wealth', id: 'lantern' }, to: { kind: 'available' } }), 400, /asset or a debt/)
  await refused(addMove({ ...base, from: { kind: 'existing' }, to: { kind: 'spent', category_id: 'funds' } }), 400, /expense category/)
  for (const bad of [{ ...base, amount_cents: 0 }, { ...base, date: '2024-02-30' }, { ...base, from: { kind: 'spent' } }, { ...base, from: { kind: 'wealth' } }, { ...base, to: { kind: 'pocket' } }]) {
    assert.equal((await send('POST', '/budget/movements', { from: { kind: 'existing' }, to: { kind: 'available' }, ...bad })).status, 400)
  }
})

test('buying and selling change the value of the item, never what was typed in', async () => {
  await withPocket('Investing', 500000)
  await writeFile(csv, encodeDataPoints([...points, point('fund', '2024-04', 9500)]))
  const value = async (month: string) => (await ok<BalanceMonth>(get('/data-points/months/' + month))).entries.find(row => row.asset_id === 'fund')!.value
  const worth = async () => (await ok<SummaryResponse>(get('/summary?range=max&as_of=2024-05'))).totals.slice(1)
  const [before, typed] = [await worth(), (await files())[1]]
  const buy: MovementInput = { date: '2024-02-10', from: { kind: 'pocket', id: 'investing' }, to: { kind: 'wealth', id: 'fund' }, amount_cents: 280050 }
  const move = await ok<Movement>(addMove(buy), 201)
  assert.deepEqual([await value('2024-01'), await value('2024-02'), await value('2024-03'), await value('2024-04')], [9000, 11800.5, null, 12300.5])
  assert.deepEqual(await worth(), before)
  assert.equal((await month('2024-02')).ledger.find(line => line.id === move.id)?.booked, true)
  assert.equal((await month('2024-02')).pockets[0].balance_cents, 219950)

  const edited = await ok<Movement>(send('PUT', '/budget/movements/' + move.id, { ...buy, amount_cents: 100000 }))
  assert.deepEqual([edited.booked_at, await value('2024-02'), await value('2024-04')], [move.booked_at, 10000, 10500])
  await ok(addMove({ ...buy, from: buy.to as MovementInput['from'], to: buy.from as MovementInput['to'], amount_cents: 30000 }), 201)
  assert.deepEqual([await value('2024-02'), await value('2024-04'), await worth()], [9700, 10200, before])
  assert.equal((await files())[1], typed)

  await ok(send('POST', '/data-points/batch', { items: [{ asset_id: 'fund', year_month: '2024-02', value: 9900 }] }))
  assert.deepEqual([await value('2024-02'), await value('2024-04')], [9900, 10200])
  const april = (await ok<DataPoint[]>(get('/data-points?asset_id=fund&year_month=2024-04')))[0]
  await ok(send('PATCH', '/data-points/' + april.id, { notes: 'checked' }))
  assert.equal((parse((await files())[0]) as Database).budget!.movements.length, 3)
  assert.deepEqual([await value('2024-04'), (await files())[1].includes('10200')], [10200, true])
  assert.equal((await send('DELETE', '/budget/movements/' + move.id)).status, 204)
  assert.deepEqual([await value('2024-02'), await value('2024-04')], [9900, 10200])
})

test('an item that moves have emptied can be closed and stays at zero', async () => {
  await withPocket('Investing', 100)
  const sell: MovementInput = { date: '2024-02-10', from: { kind: 'wealth', id: 'fund' }, to: { kind: 'pocket', id: 'investing' }, amount_cents: 900000 }
  await ok(addMove(sell), 201)
  await ok(send('PATCH', '/assets/fund', { closed_at: '2024-02' }))
  await ok(addMove({ ...sell, date: '2024-01-20', amount_cents: 5000 }), 201)
  const values = (await ok<DataPoint[]>(get('/data-points?asset_id=fund&order=asc'))).map(({ year_month, value, derived }) => [year_month, value, derived])
  assert.deepEqual(values, [['2024-01', 8950, undefined], ['2024-02', 0, undefined]])
})

test('a balance that only changes its month keeps the value that was shown', async () => {
  await withPocket('Investing', 500000)
  await ok(addMove({ date: '2024-01-10', from: { kind: 'pocket', id: 'investing' }, to: { kind: 'wealth', id: 'fund' }, amount_cents: 10000 }), 201)
  const [january] = await ok<DataPoint[]>(get('/data-points?asset_id=fund'))
  const moved = await ok<DataPoint>(send('PATCH', '/data-points/' + january.id, { year_month: '2024-02' }))
  assert.deepEqual([january.value, moved.value], [9100, 9100])
})

test('a move saved before this counted leaves the value alone, also after a change', async () => {
  const old: Movement = { id: 'old', date: '2024-02-10', from: { kind: 'wealth', id: 'fund' }, to: { kind: 'available' }, amount_cents: 5000, note: '' }
  await reset({ ...willow, budget: { version: 2, months: {}, pockets: [], movements: [old] } })
  const recorded = async () => (await ok<DataPoint[]>(get('/data-points?asset_id=fund'))).map(({ year_month, value }) => [year_month, value])
  const { id, ...input } = old
  const changed = await ok<Movement>(send('PUT', '/budget/movements/' + id, { ...input, amount_cents: 7000 }))
  assert.deepEqual([changed, await recorded(), (await month('2024-02')).ledger[0].booked], [{ ...old, amount_cents: 7000 }, [['2024-01', 9000]], undefined])
})

test('pockets have unique names, optional starting money and guarded endings', async () => {
  const holiday = await ok<Pocket>(send('POST', '/budget/pockets', { name: 'Holiday', icon: 'beach', icon_color: '#be8119', starting: { date: '2024-01-05', amount_cents: 900 } }), 201)
  assert.deepEqual(holiday, { id: 'holiday', name: 'Holiday', icon: 'beach', icon_color: '#be8119', open_from: '2024-01' })
  await refused(send('POST', '/budget/pockets', { name: 'HOLIDAY' }), 409, /already exists/)
  const car = await ok<Pocket>(send('POST', '/budget/pockets', { name: 'Car' }), 201)
  assert.equal(car.open_from, currentMonth())
  await refused(send('PATCH', '/budget/pockets/car', { name: 'holiday' }), 409, /already exists/)
  const described = async (body: object) => (await ok<Pocket>(send('PATCH', '/budget/pockets/car', body))).description
  assert.deepEqual([await described({ description: ' Tyres and\nrepairs ' }), await described({ name: 'Car' })], ['Tyres and\nrepairs', 'Tyres and\nrepairs'])
  assert.deepEqual([(await month(currentMonth())).pockets.find(row => row.id === 'car')?.description, (await ok<PocketHistory>(get('/budget/pockets/car/history'))).pocket.description], ['Tyres and\nrepairs', 'Tyres and\nrepairs'])
  for (const description of ['', null]) {
    await described({ description: 'Tyres' })
    assert.deepEqual(await ok(send('PATCH', '/budget/pockets/car', { description })), car)
  }
  const boat = await ok<Pocket>(send('POST', '/budget/pockets', { name: 'Boat', description: 'New sails' }), 201)
  assert.equal(boat.description, 'New sails')
  assert.ok(!('description' in await ok<Pocket>(send('POST', '/budget/pockets', { name: 'Bike', description: ' ' }), 201)))
  assert.deepEqual(await ok(send('PATCH', '/budget/pockets/holiday', { icon: null, name: 'Trips' })), { id: 'holiday', name: 'Trips', icon_color: '#be8119', open_from: '2024-01' })
  for (const body of [{ kept_in: 'Envelope' }, { archived: true }, { open_from: null }, { closed_at: '2024' }]) assert.equal((await send('PATCH', '/budget/pockets/holiday', body)).status, 400)

  await refused(send('DELETE', '/budget/pockets/holiday'), 409, /Close this pocket instead\. It has budget history\./)
  assert.equal((await send('DELETE', '/budget/pockets/car')).status, 204)
  for (const [method, path] of [['DELETE', ''], ['PATCH', ''], ['GET', '/history']]) {
    await refused(send(method, '/budget/pockets/car' + path, method === 'PATCH' ? {} : undefined), 404, /Pocket not found/)
  }
})

test('a pocket is closed in a month in which it ends at 0 and nothing follows', async () => {
  await ok(send('POST', '/budget/pockets', { name: 'Trips', starting: { date: '2024-01-05', amount_cents: 900 } }), 201)
  const close = (closed_at: string | null) => send('PATCH', '/budget/pockets/trips', { closed_at })
  const out = { from: { kind: 'pocket', id: 'trips' }, to: { kind: 'available' }, amount_cents: 900 } as const
  await refused(close('2024-03'), 400, /The pocket "Trips" has 9\.00 EUR at the end of 2024-03\. It must be 0 to close\. Move the money or keep the pocket open\./)
  await edited('2025-01', { pockets: [{ pocket_id: 'trips', amount_cents: 100 }] })
  await ok(addMove({ date: '2024-02-01', ...out }), 201)
  await refused(close('2024-03'), 400, /This pocket has an amount, a move or a cost in 2025-01\. Close it in that month or later, or remove that entry first\./)
  await edited('2025-01', { pockets: [{ pocket_id: 'trips', amount_cents: 0 }] })
  await refused(close('2024-01'), 400, /in 2024-02\. Close it in that month or later/)
  await refused(close('2023-12'), 400, /"Closed at" cannot be before "Open from"\./)

  assert.deepEqual(await ok(close('2024-03')), { id: 'trips', name: 'Trips', open_from: '2024-01', closed_at: '2024-03' })
  assert.deepEqual((await state()).budget.months, {})
  const shown = async () => Promise.all(['2023-12', '2024-01', '2024-03', '2024-04'].map(async key => (await month(key)).pockets.length))
  assert.deepEqual(await shown(), [0, 1, 1, 0])
  await refused(addMove({ date: '2024-04-01', ...out }), 400, /The pocket "Trips" was closed in 2024-03\. Open it again first\./)
  await refused(patch('2024-05', { pockets: [{ pocket_id: 'trips', amount_cents: 1 }] }), 400, /was closed in 2024-03/)
  assert.deepEqual(await ok(get('/budget/pockets')), [{ id: 'trips', name: 'Trips', open_from: '2024-01', closed_at: '2024-03' }])
  assert.deepEqual((await ok<PocketHistory>(get('/budget/pockets/trips/history'))).lines.map(line => [line.date, line.delta_cents, line.balance_cents]), [['2024-02-01', -900, 0], ['2024-01-05', 900, 900]])
  assert.deepEqual(await ok(close(null)), { id: 'trips', name: 'Trips', open_from: '2024-01' })
  assert.deepEqual(await shown(), [0, 1, 1, 1])
})

test('a pocket can open earlier at any time, but not after its first money', async () => {
  await ok(send('POST', '/budget/pockets', { name: 'Trips', open_from: '2024-03' }), 201)
  await edited('2024-04', { pockets: [{ pocket_id: 'trips', amount_cents: 900 }] })
  await refused(patch('2024-02', { pockets: [{ pocket_id: 'trips', amount_cents: 5 }] }), 400, /The pocket "Trips" is open from 2024-03\. Set "Open from" to 2024-02 or earlier first\./)
  await refused(send('PATCH', '/budget/pockets/trips', { open_from: '2024-05' }), 400, /This pocket has money in 2024-04\. Set "Open from" to that month or earlier\./)
  for (const open_from of ['2024-04', '2024-02']) assert.equal((await ok<Pocket>(send('PATCH', '/budget/pockets/trips', { open_from }))).open_from, open_from)
  await edited('2024-02', { pockets: [{ pocket_id: 'trips', amount_cents: 5 }] })
  assert.deepEqual((await month('2024-03')).pockets.map(row => [row.opening_cents, row.in_cents, row.out_cents, row.balance_cents]), [[5, 0, 0, 5]])
  await refused(send('POST', '/budget/pockets', { name: 'Boat', open_from: '2024-06', starting: { date: '2024-05-05', amount_cents: 900 } }), 400, /The pocket "Boat" is open from 2024-06/)
})

test('items used in the budget cannot be deleted, income sources take their days with them', async () => {
  await edited('2024-01', { income: january.income, wealth: [{ asset_id: 'loan', amount_cents: 0 }] })
  await ok(addMove({ date: '2024-02-01', from: { kind: 'wealth', id: 'fund' }, to: { kind: 'available' }, amount_cents: 5 }), 201)
  for (const id of ['loan', 'fund']) await refused(send('DELETE', `/assets/${id}?force=true`), 409, /This item is used in your budget\. Close it instead of deleting it\./)
  assert.equal((await send('DELETE', '/assets/lantern')).status, 409)
  assert.equal((await send('DELETE', '/assets/lantern?force=true&expected_count=1')).status, 204)
  assert.deepEqual((await state()).budget.months['2024-01'], { costs: [], pockets: [], wealth: [{ asset_id: 'loan', amount_cents: 0 }] })
  await edited('2024-01', { wealth: [{ asset_id: 'loan', amount_cents: null }] })
  assert.equal((await send('DELETE', '/assets/loan?force=true')).status, 204)
  assert.deepEqual((await readPoints()).map(p => p.asset_id).sort(), ['fund', 'fund', 'shop', 'studio'])
  await edited('2024-06', { income: [{ asset_id: 'studio', amount_cents: 5 }] })
  await refused(send('PATCH', '/assets/studio', { closed_at: '2024-05' }), 400, /amount in 2024-06/)
})

test('replacing or renaming a cost category follows every month and move', async () => {
  await edited('2024-01', january)
  await ok(copy('2024-02', '2024-01'))
  await ok(addMove({ date: '2024-02-02', from: { kind: 'existing' }, to: { kind: 'spent', category_id: 'food' }, amount_cents: 5, note: 'Market' }), 201)
  await ok(send('PATCH', '/categories/food', { name: 'Groceries' }))
  assert.equal((await month('2024-02')).costs[1].category, 'Groceries')
  const before = await files()
  const blocked = await send('DELETE', '/categories/food')
  assert.deepEqual([blocked.status, ((await blocked.json()) as { assets: { name: string }[] }).assets.map(row => row.name)], [409, ['Groceries', 'Market']])
  await refused(send('DELETE', '/categories/food?reassign_to=funds'), 400, /Invalid reassign_to/)
  await refused(send('PATCH', '/categories/food', { type: 'asset' }), 400, /Move the items out/)
  assert.deepEqual(await files(), before)
  assert.equal((await send('DELETE', '/categories/food?reassign_to=home&expected_count=2')).status, 204)
  const { budget } = await state()
  assert.deepEqual(Object.values(budget.months).map(entries => entries.costs.map(line => line.category_id)), [['home', 'home'], ['home', 'home']])
  assert.deepEqual(budget.movements[0].to, { kind: 'spent', category_id: 'home' })
  assert.equal((await send('DELETE', '/categories/homes?reassign_to=funds&expected_count=1')).status, 204)
})

test('a cost belongs to one person or to the whole household, in every month on its own', async () => {
  const lesson = { name: 'Lessons', category_id: 'home', amount_cents: 4000 }
  await edited('2024-01', { costs: [{ ...lesson, id: 'one', person_id: 'alex', property_id: 'cottage' }, { ...lesson, id: 'two', person_id: 'sam' }, { ...lesson, id: 'all' }] })
  const owners = (rows: { name: string; owner?: string }[]) => rows.map(row => [row.name, row.owner])
  const names = [['Lessons', 'Alex'], ['Lessons', 'Sam'], ['Lessons', undefined]]
  const january = await month('2024-01')
  assert.deepEqual(owners(january.costs), names)
  assert.deepEqual(january.ledger.filter(line => line.to.kind === 'cost').map(({ to }) => [to.label, to.owner]), names)
  assert.ok(!('owner' in january.costs[2]) && !('person_id' in january.costs[2]))
  assert.deepEqual(owners((await ok<BudgetMonth>(copy('2024-02', '2024-01'))).costs), names)
  const household = await ok<{ property_expenses: { person_id?: string }[] }>(get('/data-points/months/2024-01?include=household'))
  assert.deepEqual(household.property_expenses.map(row => row.person_id), ['alex'])

  const past = await edited('2024-01', { costs: [{ id: 'one', person_id: null }, { id: 'all', person_id: 'sam' }] })
  assert.deepEqual(owners(past.costs), [['Lessons', undefined], ['Lessons', 'Sam'], ['Lessons', 'Sam']])
  assert.deepEqual(owners((await month('2024-02')).costs), names)
  await refused(patch('2024-01', { costs: [{ id: 'one', person_id: 'nobody' }] }), 400, /This person does not exist/)
})

test('a person with costs is only deleted when someone else takes them over', async () => {
  await edited('2024-01', { costs: [{ id: 'club', name: 'Club', category_id: 'home', amount_cents: 4000, person_id: 'sam' }] })
  await ok(copy('2024-02', '2024-01'))
  const items = (await ok<{ id: string; person_id: string }[]>(get('/assets'))).filter(item => item.person_id === 'sam')
  for (const item of items) await ok(send('PATCH', '/assets/' + item.id, { person_id: 'alex' }))
  await refused(send('DELETE', '/persons/sam'), 409, /Move the linked items to another person/)
  const blocked = await send('DELETE', '/persons/sam')
  assert.deepEqual(((await blocked.json()) as { assets: unknown[] }).assets, [{ id: 'club', name: 'Club' }])
  assert.equal((await send('DELETE', '/persons/sam?reassign_to=alex&expected_count=1')).status, 204)
  assert.deepEqual(Object.values((await state()).budget.months).map(entries => entries.costs[0].person_id), ['alex', 'alex'])
})

test('a pocket belongs to one person or to the whole household', async () => {
  const holiday = await ok<Pocket>(send('POST', '/budget/pockets', { name: 'Holiday', person_id: 'sam', open_from: '2024-01' }), 201)
  assert.deepEqual(holiday, { id: 'holiday', name: 'Holiday', person_id: 'sam', open_from: '2024-01' })
  await withPocket('Car')
  await edited('2024-01', { pockets: [{ pocket_id: 'holiday', amount_cents: 4000 }, { pocket_id: 'car', amount_cents: 1000 }] })
  const owners = async () => (await month('2024-01')).pockets.map(row => [row.id, row.person_id, row.owner])
  const history = async () => (await ok<PocketHistory>(get('/budget/pockets/holiday/history'))).pocket
  assert.deepEqual(await owners(), [['holiday', 'sam', 'Sam'], ['car', undefined, undefined]])
  assert.deepEqual(await history(), { ...holiday, owner: 'Sam' })

  assert.equal((await ok<Pocket>(send('PATCH', '/budget/pockets/holiday', { name: 'Trips' }))).person_id, 'sam')
  assert.deepEqual(await ok(send('PATCH', '/budget/pockets/holiday', { person_id: null })), { id: 'holiday', name: 'Trips', open_from: '2024-01' })
  await ok(send('PATCH', '/budget/pockets/car', { person_id: 'alex' }))
  assert.deepEqual(await owners(), [['holiday', undefined, undefined], ['car', 'alex', 'Alex']])
  assert.deepEqual(await history(), { id: 'holiday', name: 'Trips', open_from: '2024-01' })
  await refused(send('PATCH', '/budget/pockets/car', { person_id: 'nobody' }), 400, /This person does not exist/)
  await refused(send('POST', '/budget/pockets', { name: 'Garden', person_id: 'nobody' }), 400, /This person does not exist/)
})

test('a person with a pocket is only deleted when someone else takes it over', async () => {
  await ok(send('POST', '/persons', { name: 'Robin' }), 201)
  await ok(send('POST', '/budget/pockets', { name: 'Holiday', person_id: 'robin' }), 201)
  await ok(send('PATCH', '/budget/pockets/holiday', { closed_at: currentMonth() }))
  const blocked = await send('DELETE', '/persons/robin')
  assert.equal(blocked.status, 409)
  assert.deepEqual(((await blocked.json()) as { assets: { id: string }[] }).assets.map(item => item.id), ['holiday'])
  await refused(send('DELETE', '/persons/robin?reassign_to=alex&expected_count=2'), 409, /Move the linked items to another person/)
  assert.equal((await send('DELETE', '/persons/robin?reassign_to=alex&expected_count=1')).status, 204)
  assert.deepEqual((await state()).budget.pockets, [{ id: 'holiday', name: 'Holiday', person_id: 'alex', open_from: currentMonth(), closed_at: currentMonth() }])
})

test('the overview shows the month, the property only its own costs', async () => {
  await edited('2024-01', january)
  const household = await ok<{ property_expenses: { label: string; property_id: string }[] }>(get('/data-points/months/2024-01?include=household'))
  assert.deepEqual(household.property_expenses.map(row => [row.label, row.property_id]), [['Rent', 'cottage']])
  const overview = await ok<BudgetOverview>(get('/budget/overview?month=2024-01'))
  assert.deepEqual(overview.month, await month('2024-01'))
  assert.equal(overview.history.length, 12)
  assert.equal((await get('/budget/overview')).status, 400)
})

test('planned income in later months never moves the wealth views', async () => {
  const wealth = [point('fund', NOW, 9000), point('loan', NOW, -5000), point('lantern', NOW, 3000)]
  await reset(willow, wealth)
  const paths = ['/summary?range=1y', '/summary?range=max', '/summary?range=ytd&person_id=alex', '/summary?range=max&planned=true', '/projections', '/data-points/months/' + NOW, `/data-points/months/${NOW}?include=household`]
  const read = async () => Promise.all(paths.map(async path => {
    const res = await get(path)
    return [path, res.status, await res.text()]
  }))
  const before = await read()
  assert.deepEqual(before.map(([, status]) => status), paths.map(() => 200))
  const later = Array.from({ length: 24 }, (_, i) => point('lantern', `${Number(NOW.slice(0, 4)) + 1 + Math.floor(i / 12)}-${String(i % 12 + 1).padStart(2, '0')}`, 4000))
  await reset(willow, [...wealth, ...later])
  assert.deepEqual(await read(), before)
  const income = await ok<{ months: string[]; current_month: string }>(get('/summary?range=max&tracking=true'))
  assert.deepEqual([income.months.at(-1), income.current_month], [NOW, NOW])
})

const restore = (body: string, revision?: string, preview = false) => app.request('/api/v1/import/household' + (preview ? '?preview=true' : ''), {
  method: 'POST', body, headers: { 'content-type': 'application/json', ...(revision && { 'If-Match': `"${revision}"` }) },
})
const previewFile = (body: string) => ok<RestorePreview>(restore(body, undefined, true))
const archives = async () => (await readdir(root)).filter(name => name.endsWith('_household.json'))

test('a household file round trips months, pockets and moves with a verified private restore point', async () => {
  await withPocket('Holiday', 2000)
  await edited('2024-01', { ...january, pockets: [{ pocket_id: 'holiday', amount_cents: 500, day: 3, note: 'For June' }] })
  await edited('2024-01', { costs: [{ id: 'rent', note: 'New lease' }], income: [{ asset_id: 'lantern', amount_cents: 300000, note: 'With bonus' }] })
  const download = await get('/export/household')
  assert.match(download.headers.get('content-disposition') ?? '', /household-\d{4}-\d{2}-\d{2}\.json/)
  assert.match(download.headers.get('cache-control') ?? '', /no-store/)
  const body = await download.text()
  assert.deepEqual(Object.keys(JSON.parse(body)).sort(), ['created_at', 'data_points', 'database', 'format', 'version'])
  assert.equal((await previewFile(body)).identical, true)
  const saved = await month('2024-01')

  await reset(willow, points.map(p => p.asset_id === 'fund' ? { ...p, value: 0 } : p))
  const before = await files()
  const count = (await archives()).length
  const preview = await previewFile(body)
  assert.deepEqual([preview.current.budget_items, preview.incoming.budget_items, preview.incoming.pockets, preview.incoming.movements], [0, 5, 1, 1])
  assert.deepEqual([preview.changes.budget_items.added, preview.changes.pockets.added, preview.changes.movements.added], [7, 1, 1])
  assert.deepEqual([preview.incoming.first_month, preview.identical, preview.other_changes], ['2024-01', false, []])
  assert.deepEqual([await files(), (await archives()).length], [before, count])
  const { backup } = await ok<RestoreResult>(restore(body, preview.revision))
  assert.equal((await stat(join(root, backup))).mode & 0o077, 0)
  assert.deepEqual(await month('2024-01'), saved)
  const original = await readFile(join(root, backup), 'utf8')
  const recover = await previewFile(original)
  assert.deepEqual([recover.changes.pockets.removed, recover.changes.budget_items.removed], [1, 7])
  await ok(restore(original, recover.revision))
  assert.equal((await previewFile(original)).identical, true)
})

test('files written before notes and general investing moves stay readable and are not rewritten', async () => {
  const line = { id: 'rent', name: 'Rent', category_id: 'home', amount_cents: 120000, day: 31 }
  const budget: BudgetState['budget'] = {
    version: 2, pockets: [{ id: 'holiday', name: 'Holiday', open_from: '2024-01' }],
    months: { '2024-01': { costs: [line], pockets: [{ pocket_id: 'holiday', amount_cents: 100 }], wealth: [{ asset_id: 'fund', amount_cents: 200 }], income_days: { lantern: 25 } } },
    movements: [{ id: 'shares', date: '2024-01-09', from: { kind: 'pocket', id: 'holiday' }, to: { kind: 'wealth', id: 'fund' }, amount_cents: 50, note: '' }],
  }
  await reset({ ...willow, budget })
  const before = await files()
  const { ledger, pockets } = await month('2024-01')
  assert.deepEqual([ledger.find(row => row.id === 'shares')?.to, pockets[0].date, pockets[0].balance_cents], [{ kind: 'wealth', id: 'fund', label: 'World Fund', category: 'Funds' }, null, 50])
  assert.equal((await previewFile(await (await get('/export/household')).text())).identical, true)
  assert.deepEqual(await files(), before)
  await copy('2024-02', '2024-01')
  const { months, movements } = (parse((await files())[0]) as Database).budget!
  assert.deepEqual([months['2024-01'], movements], [budget.months['2024-01'], budget.movements])
})

test('restoring needs the previewed file and unchanged household files', async () => {
  const body = await (await get('/export/household')).text()
  const count = (await archives()).length
  assert.equal((await restore(body)).status, 428)
  const first = await previewFile(body)
  assert.equal((await restore(body.replace('World Fund', 'Moon Fund'), first.revision)).status, 412)
  await edited('2024-01', january)
  await refused(restore(body, first.revision), 412, /changed/)
  assert.equal((await archives()).length, count)
  const current = await previewFile(body)
  const results = await Promise.all([restore(body, current.revision), restore(body, current.revision)])
  assert.deepEqual(results.map(result => result.status).sort(), [200, 412])
})

test('invalid, unlinked or duplicate data cannot be restored', async () => {
  await edited('2024-01', january)
  const body = JSON.parse(await (await get('/export/household')).text()) as { database: Database; data_points: DataPoint[] }
  const before = await files()
  const [first] = body.data_points
  const months = { '2024-01': { costs: [{ id: 'x', name: 'X', category_id: 'gone', amount_cents: 1 }], pockets: [], wealth: [] } }
  for (const input of [
    { ...body, version: 2 }, { ...body, auth: {} }, { ...body, database: { ...body.database, persons: [] } }, { ...body, data_points: [{ ...first, asset_id: 'missing' }] },
    { ...body, data_points: [first, { ...first, id: 'another' }] }, { ...body, database: { ...body.database, budget: { ...body.database.budget, months } } },
  ]) assert.equal((await restore(JSON.stringify(input), undefined, true)).status, 400)
  assert.deepEqual(await files(), before)
})

const oldBudget = {
  pockets: [{ id: 'travel', name: 'Travel', targets: [{ month: '2024-01', amount_cents: 5000 }], overrides: [{ month: '2024-02', skip: true }], movements: [{ id: 'first', date: '2024-01-03', amount_cents: 2000, note: 'First transfer' }] }],
  rules: [
    { id: 'pay', asset_id: 'lantern', frequency: 'monthly', end_from: '2024-04', exceptions: [], revisions: [{ effective_from: '2024-01', label: 'Pay', category: 'Salary', bucket: 'income', amount_cents: 200000 }] },
    { id: 'power', frequency: 'monthly', end_from: '2024-03', exceptions: [], revisions: [{ effective_from: '2024-01', label: 'Power', category: 'Home', bucket: 'fixed', amount_cents: 4500, due: { day: 31, confidence: 'known' } }] },
  ],
  one_offs: [],
}

test('a household backup from the older version is upgraded when it is restored', async () => {
  const body = JSON.stringify({ format: 'wealthtrack-household', version: 1, created_at: '2024-04-01T00:00:00.000Z', database: { ...willow, expenses: [], budget: oldBudget }, data_points: points })
  const preview = await previewFile(body)
  assert.deepEqual([preview.incoming.pockets, preview.incoming.entries], [1, points.length + 2])
  await ok(restore(body, preview.revision))
  const [january, february] = [await month('2024-01'), await month('2024-02')]
  assert.deepEqual([january.totals.income_cents, january.pockets[0].balance_cents, january.costs[0].date], [405000, 2000, '2024-01-31'])
  assert.deepEqual([february.totals.income_cents, february.pockets[0].balance_cents, february.costs[0].date], [200000, 2000, '2024-02-29'])
  const again = await previewFile(body)
  assert.equal(again.identical, true)
})

test('a single database file with an older budget is refused, an empty one is dropped', async () => {
  const upload = (database: unknown, query = '') => app.request('/api/v1/import/database' + query, { method: 'POST', headers: { 'content-type': 'application/yaml' }, body: stringify(database) })
  await edited('2024-01', january)
  await refused(upload({ ...willow, budget: oldBudget }), 400, /This file has a budget from an older version\. Restore a full household backup instead\./)
  const preview = await ok<{ changes: Record<string, { removed: number }> }>(upload({ ...willow, budget: { rules: [], one_offs: [] }, expenses: [] }, '?preview=true'))
  assert.deepEqual([preview.changes.budget_months.removed, preview.changes.budget_pockets.removed, preview.changes.budget_moves.removed], [1, 0, 0])
  const { budget: accepted } = await state()
  const exported = await (await get('/export/database')).text()
  await ok(upload({ ...willow, budget: { rules: [], one_offs: [] }, expenses: [] }))
  assert.deepEqual((await state()).budget.months, {})
  assert.ok(!('expenses' in (parse((await files())[0]) as object)))
  await ok(app.request('/api/v1/import/database', { method: 'POST', body: exported }))
  assert.deepEqual((await state()).budget, accepted)
})

test('a payment day and a note follow their income amount and income alone does not fill a month', async () => {
  const income = [{ asset_id: 'lantern', amount_cents: 100000, day: 25, note: 'With bonus' }]
  const recorded = await edited('2028-05', { income })
  assert.deepEqual([recorded.filled, recorded.income[0].day], [false, 25])
  const added = (await readPoints()).find(p => p.year_month === '2028-05')!
  await ok(send('PATCH', '/data-points/' + added.id, { year_month: '2028-06', value: 1000 }))
  assert.deepEqual((await month('2028-05')).income, [])
  const moved = await month('2028-06')
  assert.deepEqual([moved.filled_months, moved.income.map(row => [row.amount_cents, row.day, row.note])], [[], [[100000, 25, 'With bonus']]])
  assert.equal((await send('DELETE', '/data-points/' + added.id)).status, 204)
  const left = await month('2028-07')
  assert.deepEqual([left.filled_months, left.copy_from], [[], undefined])
  assert.deepEqual((await state()).budget.months, {})

  await edited('2028-05', { income, costs: [{ id: 'rent', name: 'Rent', category: 'Home', amount_cents: 90000 }] })
  await edited('2028-08', { income })
  await ok(app.request('/api/v1/import/datapoints', { method: 'POST', headers: { 'content-type': 'text/csv' }, body: encodeDataPoints(points) }))
  assert.deepEqual((await state()).budget.months, { '2028-05': { costs: [{ id: 'rent', name: 'Rent', category_id: 'home', amount_cents: 90000 }], pockets: [], wealth: [] } })
  assert.equal((parse((await files())[0]) as Database).budget?.months['2028-08'], undefined)

  await reset({ ...willow, budget: { version: 2, months: { '2028-05': { costs: [], pockets: [], wealth: [], income_days: { lantern: 25 } } }, pockets: [], movements: [] } })
  assert.deepEqual([(await month('2028-05')).filled, (await month('2028-06')).copy_from], [false, undefined])
})

test('a balances file that moves an income amount keeps its payment day and note', async () => {
  await edited('2028-05', { income: [{ asset_id: 'lantern', amount_cents: 100000, day: 25, note: 'With bonus' }] })
  const csv = encodeDataPoints((await readPoints()).map(p => p.year_month === '2028-05' ? { ...p, year_month: '2028-06' } : p))
  await ok(app.request('/api/v1/import/datapoints', { method: 'POST', body: csv }))
  assert.deepEqual((await month('2028-06')).income.map(row => [row.amount_cents, row.day, row.note]), [[100000, 25, 'With bonus']])

  const other = encodeDataPoints((await readPoints()).map(p => p.year_month === '2028-06' ? { ...p, asset_id: 'studio' } : p))
  await ok(app.request('/api/v1/import/datapoints', { method: 'POST', body: other }))
  const { income } = await edited('2028-06', { income: [{ asset_id: 'lantern', amount_cents: 30000 }] })
  assert.deepEqual(income.map(row => [row.asset_id, row.day, row.note]).sort(), [['lantern', undefined, undefined], ['studio', undefined, undefined]])
})

test('a backup with a plan of the removed "What if?" page can be restored', async () => {
  const backup = await ok<{ database: object }>(get('/export/household'))
  const old = { ...backup, database: { ...backup.database, planning: { as_of: '2024-01', years: 5 } } }
  const { identical, revision } = await ok<RestorePreview>(send('POST', '/import/household?preview=true', old))
  assert.equal(identical, true)
  await ok(app.request('/api/v1/import/household', { method: 'POST', headers: { 'content-type': 'application/json', 'If-Match': `"${revision}"` }, body: JSON.stringify(old) }))
  assert.ok(!('planning' in parse((await files())[0])))
})

test('an item with amounts stays on its side of income and wealth', async () => {
  for (const [id, category_id] of [['fund', 'salary'], ['loan', 'salary'], ['lantern', 'funds']]) {
    await refused(send('PATCH', '/assets/' + id, { category_id }), 400, /Add a new item/)
  }
  await ok(send('PATCH', '/assets/cottage', { category_id: 'salary' }))
})

test('only a debt can have an expected end', async () => {
  const loan = async () => (await ok<Asset[]>(get('/assets'))).find(asset => asset.id === 'loan')!
  await ok(send('PATCH', '/assets/loan', { expected_end: '2031-05' }))
  assert.equal((await loan()).expected_end, '2031-05')
  const body = { name: 'Home Loan', category_id: 'loans', person_id: 'sam', projected_yearly_growth: null }
  assert.equal((await ok<Asset>(send('PATCH', '/assets/loan', body))).expected_end, '2031-05')
  for (const id of ['fund', 'lantern']) await refused(send('PATCH', '/assets/' + id, { expected_end: '2031-05' }), 400, /Only a debt/)
  await refused(send('POST', '/assets', { ...body, name: 'Car', category_id: 'funds', expected_end: '2031-05' }), 400, /Only a debt/)
  await refused(send('PATCH', '/assets/loan', { category_id: 'funds' }), 400, /Only a debt/)
  assert.equal((await send('PATCH', '/assets/loan', { expected_end: '2031-13' })).status, 400)

  const compared = await ok<{ assets: Asset[]; projection: { asset_series: { asset_id: string; values: number[] }[] } }>(get('/projections?scenario=all&years=30'))
  assert.equal(compared.assets.find(asset => asset.id === 'loan')?.expected_end, '2031-05')
  assert.equal(compared.projection.asset_series.find(row => row.asset_id === 'loan')?.values.at(-1), 0)

  await ok(send('PATCH', '/assets/loan', { expected_end: null }))
  assert.equal((await loan()).expected_end, null)
  await ok(send('POST', '/assets', { ...body, name: 'Car loan', expected_end: '2031-05' }), 201)
  assert.equal((await ok<Asset>(send('PATCH', '/assets/car-loan', { category_id: 'funds', expected_end: null }))).category_id, 'funds')
})

test('an asset or debt with later budget amounts cannot be closed', async () => {
  await reset(willow, [...points, point('fund', '2024-02', 0), point('loan', '2024-02', 0)])
  await edited('2024-04', { wealth: [{ asset_id: 'fund', amount_cents: 50000 }] })
  const move = await ok<Movement>(addMove({ date: '2024-03-10', from: { kind: 'available' }, to: { kind: 'wealth', id: 'loan' }, amount_cents: 1000, note: '' }), 201)
  await refused(send('PATCH', '/assets/fund', { closed_at: '2024-02' }), 400, /budget amount in 2024-04\. Remove its amounts after 2024-02/)
  await refused(send('PATCH', '/assets/loan', { closed_at: '2024-02' }), 400, /budget amount in 2024-03/)
  await edited('2024-04', { wealth: [{ asset_id: 'fund', amount_cents: 0 }] })
  assert.equal((await send('DELETE', '/budget/movements/' + move.id)).status, 204)
  for (const id of ['fund', 'loan']) await ok(send('PATCH', '/assets/' + id, { closed_at: '2024-02' }))
})
