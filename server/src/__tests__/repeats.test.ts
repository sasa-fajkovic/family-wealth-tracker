import { after, beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Hono } from 'hono'
import { stringify } from 'yaml'
import type { RestorePreview } from '../../../contracts/backup.js'
import type { Budget, BudgetMonth, BudgetState, CostEdit, IncomeEdit, MonthEdit, Pocket, PocketHistory } from '../../../contracts/budget.js'
import type { Asset, Database, DataPoint } from '../models/index.js'

const root = await mkdtemp(join(tmpdir(), 'wealth-repeats-'))
const yaml = join(root, 'database.yaml')
const csv = join(root, 'datapoints.csv')
process.env.DATA_FILE = yaml
process.env.DATA_POINTS_FILE = csv
process.env.LOGS_DIR = join(root, 'logs')
const { encodeDataPoints } = await import('../storage/csv.js')
const { api, handleError } = await import('../api.js')
const { adjacentMonth, currentMonth } = await import('../calc/utils.js')
const app = new Hono()
app.onError(handleError)
app.route('/', api)
after(() => rm(root, { recursive: true, force: true }))

const time = '2024-01-01T00:00:00Z'
const at = (offset: number) => adjacentMonth(currentMonth(), offset)!
function item(id: string, category_id: string, name: string): Asset {
  return { id, name, category_id, person_id: 'alex', projected_yearly_growth: null, created_at: time }
}
const willow: Database = {
  persons: [{ id: 'alex', name: 'Alex' }, { id: 'sam', name: 'Sam' }],
  categories: [
    { id: 'salary', name: 'Salary', type: 'cash-inflow', color: '#089981', projected_yearly_growth: 0 },
    { id: 'home', name: 'Home', type: 'expense', color: '#387adc', projected_yearly_growth: 0 },
    { id: 'car', name: 'Car', type: 'expense', color: '#be8119', projected_yearly_growth: 0 },
    { id: 'funds', name: 'Funds', type: 'asset', color: '#825bce', projected_yearly_growth: 0 },
    { id: 'homes', name: 'Homes', type: 'asset', item_role: 'property', color: '#7583df', projected_yearly_growth: 0 },
  ],
  assets: [item('lantern', 'salary', 'Lantern Works'), item('bonus', 'salary', 'Lantern bonus'), item('cottage', 'homes', 'Cottage')],
}
beforeEach(async () => {
  await writeFile(yaml, stringify(willow))
  await writeFile(csv, encodeDataPoints([]))
})

const files = async () => [await readFile(yaml, 'utf8'), await readFile(csv, 'utf8')]
const get = (path: string) => app.request('/api/v1' + path)
function send(method: string, path: string, body?: unknown) {
  return app.request('/api/v1' + path, { method, headers: { 'content-type': 'application/json' }, ...(body !== undefined && { body: typeof body === 'string' ? body : JSON.stringify(body) }) })
}
async function ok<T>(pending: Response | Promise<Response>) {
  const res = await pending
  const text = await res.text()
  assert.ok(res.ok, text)
  return JSON.parse(text) as T
}
async function refused(pending: Response | Promise<Response>, status: number, message: RegExp) {
  const before = await files()
  const res = await pending
  const text = await res.text()
  assert.equal(res.status, status, text)
  assert.match(text, message)
  assert.deepEqual(await files(), before)
}
const month = (offset: number) => ok<BudgetMonth>(get('/budget/months/' + at(offset)))
const patch = (offset: number, edit: MonthEdit) => send('PATCH', '/budget/months/' + at(offset), edit)
const edited = (offset: number, edit: MonthEdit) => ok<BudgetMonth>(patch(offset, edit))
const budget = async () => (await ok<BudgetState>(get('/budget'))).budget
const readPoints = () => ok<DataPoint[]>(get('/data-points'))
async function copy(offset: number, from: number) {
  const { revision } = await month(offset)
  return ok<BudgetMonth>(send('POST', `/budget/months/${at(offset)}/copy`, { from: at(from), revision }))
}

const rent: CostEdit = { id: 'rent', name: 'Rent', category_id: 'home', amount_cents: 100000, day: 1 }
const insurance: CostEdit = {
  id: 'insurance', name: 'Car insurance', category_id: 'car', amount_cents: 40201, day: 12, property_id: 'cottage', pocket: 'Bills', repeat: { every: 12, first: at(3) },
}
const bonus: IncomeEdit = { asset_id: 'bonus', amount_cents: 90000, day: 20, repeat: { every: 12, first: at(2) } }
async function planned() {
  await ok(send('POST', '/budget/pockets', { name: 'Bills' }))
  return edited(0, { income: [{ asset_id: 'lantern', amount_cents: 300000, day: 25 }, bonus], costs: [rent, insurance], pockets: [{ pocket: 'bills', amount_cents: 3351 }] })
}

test('one edit adds a repeating bill, paid from its pocket, and the monthly share', async () => {
  const now = await planned()
  assert.deepEqual(now, await month(0))
  assert.deepEqual([now.costs.map(row => row.id), now.income.map(row => row.asset_id), now.pockets.length], [['rent'], ['lantern'], 1])
  const { bills, needed_cents, short, amount_cents, balance_cents } = now.pockets[0]
  assert.deepEqual({ bills, needed_cents, amount_cents, balance_cents }, {
    bills: [{ id: 'insurance', name: 'Car insurance', amount_cents: 40201, every: 12, next: at(3), day: 12, share_cents: 3351 }], needed_cents: 3351, amount_cents: 3351, balance_cents: 3351 })
  assert.deepEqual(short, { month: at(3), amount_cents: 40201 - 4 * 3351 })
  assert.deepEqual(now.later.costs.map(row => [row.id, row.next, row.pocket, row.property_id]), [['insurance', at(3), 'Bills', 'cottage']])
  assert.deepEqual(now.later.income.map(row => [row.id, row.next, row.amount_cents]), [['bonus', at(2), 90000]])
  assert.deepEqual((await budget()).repeats, {
    costs: [{ id: 'insurance', name: 'Car insurance', category_id: 'car', amount_cents: 40201, day: 12, property_id: 'cottage', pocket_id: 'bills', every: 12, first: at(3) }],
    income: [{ asset_id: 'bonus', every: 12, first: at(2), amount_cents: 90000, day: 20 }],
  })
})

test('how a cost is paid goes along to its copies and its other due months', async () => {
  await planned()
  await edited(0, { costs: [{ id: 'rent', payment: 'manual' }, { id: 'insurance', payment: 'direct-debit' }, { name: 'Groceries', category_id: 'home', amount_cents: 60000 }] })
  const paid = (rows: { name: string; payment?: string }[]) => rows.map(row => [row.name, row.payment])
  assert.deepEqual(paid((await month(0)).later.costs), [['Car insurance', 'direct-debit']])
  assert.deepEqual(paid((await month(3)).expected!.costs), [['Rent', 'manual'], ['Groceries', undefined], ['Car insurance', 'direct-debit']])
  assert.deepEqual(paid((await copy(3, 0)).costs), [['Rent', 'manual'], ['Groceries', undefined], ['Car insurance', 'direct-debit']])

  const cleared = await edited(3, { costs: [{ id: 'rent', payment: null }] })
  assert.ok(!('payment' in cleared.costs[0]))
  assert.equal((await month(0)).costs[0].payment, 'manual')
  await refused(patch(0, { costs: [{ id: 'rent', payment: 'cash' as never }] }), 400, /payment|Invalid/)
})

test('the person of a cost goes along to its other due months, its bills and a skipped month', async () => {
  await planned()
  await edited(0, { costs: [{ id: 'rent', person_id: 'alex' }, { id: 'insurance', person_id: 'sam' }] })
  const now = await month(0)
  assert.deepEqual([now.costs[0].owner, now.later.costs[0].owner, now.pockets[0].bills?.[0].owner], ['Alex', 'Sam', 'Sam'])
  assert.deepEqual((await month(3)).expected!.costs.map(row => [row.id, row.owner]), [['rent', 'Alex'], ['insurance', 'Sam']])
  assert.deepEqual((await copy(3, 0)).costs.map(row => [row.id, row.owner]), [['rent', 'Alex'], ['insurance', 'Sam']])

  await edited(3, { costs: [{ id: 'insurance', skip: true }] })
  assert.equal((await send('DELETE', '/persons/sam?reassign_to=alex&expected_count=1')).status, 204)
  const { months, repeats } = await budget()
  assert.deepEqual([months[at(3)].skipped?.[0].person_id, repeats?.costs[0].person_id], ['alex', 'alex'])
  const cleared = await edited(0, { costs: [{ id: 'insurance', person_id: null }] })
  assert.ok(!('person_id' in cleared.later.costs[0]) && !('owner' in cleared.later.costs[0]))
})

test('copies bring a repeating bill and income only when they are due', async () => {
  await planned()
  const gift = { name: 'Garden bench', category_id: 'home', amount_cents: 25000, repeat: { every: 0 as const } }
  assert.equal((await edited(0, { costs: [gift] })).costs.at(-1)?.every, 0)
  const { income, costs } = (await month(2)).expected!
  assert.deepEqual([income.map(row => [row.asset_id, row.every]), costs.map(row => [row.id, row.every])], [[['lantern', undefined], ['bonus', 12]], [['rent', undefined]]])
  for (const [to, from, costs, income] of [[1, 0, ['rent'], ['lantern']], [2, 1, ['rent'], ['bonus', 'lantern']], [3, 0, ['rent', 'insurance'], ['lantern']], [4, 3, ['rent'], ['lantern']]] as const) {
    const copied = await copy(to, from)
    assert.deepEqual([copied.costs.map(row => row.id), copied.income.map(row => row.asset_id).sort(), copied.expected], [costs, income, undefined], at(to))
  }
  const due = await month(3)
  assert.deepEqual([due.totals.costs_cents, due.totals.from_pockets_cents, due.totals.left_cents, due.totals.spent_cents], [100000, 40201, 300000 - 100000 - 3351, 140201])
  assert.equal(due.pockets[0].balance_cents, 4 * 3351 - 40201)
  const { lines } = await ok<PocketHistory>(get('/budget/pockets/bills/history'))
  assert.deepEqual(lines.find(line => line.source === 'plan' && line.delta_cents < 0)?.to, { kind: 'cost', id: 'insurance', label: 'Car insurance', category: 'Car' })
  assert.equal((await copy(3, 4)).costs.length, 2)
  assert.equal((await readPoints()).filter(p => p.asset_id === 'bonus').length, 1)
})

test('the first line by hand in an awaited month also records the income that is due', async () => {
  await planned()
  const [, balances] = await files()
  const saved = await edited(2, { costs: [{ name: 'Birthday gift', category_id: 'home', amount_cents: 3000, repeat: { every: 0 } }] })
  assert.deepEqual([saved.filled, saved.costs.map(row => row.name), saved.income.map(row => [row.asset_id, row.amount_cents, row.day])], [true, ['Birthday gift'], [['bonus', 90000, 20]]])
  assert.deepEqual((await readPoints()).filter(p => p.asset_id === 'bonus').map(p => [p.year_month, p.value]), [[at(2), 900]])
  assert.notEqual((await files())[1], balances)
  assert.deepEqual((await edited(3, { pockets: [{ pocket_id: 'bills', amount_cents: 1 }] })).costs.map(row => row.id), ['insurance'])
})

test('a monthly share changes the pocket together with the bill', async () => {
  await planned()
  await copy(1, 0)
  const fee: CostEdit = { name: 'Broadcast fee', category_id: 'home', amount_cents: 5508, pocket_id: 'bills', repeat: { every: 3, first: at(2) }, share_cents: 1836 }
  assert.equal((await edited(0, { costs: [fee] })).pockets[0].amount_cents, 3351 + 1836)
  assert.equal((await month(1)).pockets[0].amount_cents, 3351)
  for (const share_cents of [0, -1, 1.5]) await refused(patch(0, { costs: [{ ...fee, share_cents }] }), 400, /expected/)
  await refused(patch(0, { costs: [{ id: 'rent', pocket_id: 'bills', share_cents: 1 }] }), 400, /A monthly share needs a pocket/)
  await refused(patch(0, { costs: [{ ...fee, pocket_id: undefined }] }), 400, /A monthly share needs a pocket/)
})

test('one month or every later month can be removed', async () => {
  await planned()
  await copy(3, 0)
  await copy(15, 0)
  const skipped = await edited(3, { costs: [{ id: 'insurance', amount_cents: null }] })
  assert.deepEqual(skipped.later.costs.map(row => row.next), [at(15)])
  const stopped = await edited(2, { costs: [{ id: 'insurance', amount_cents: null, later: true }], income: [{ asset_id: 'bonus', amount_cents: null, later: true }] })
  assert.deepEqual([stopped.later, (await month(15)).costs.map(row => row.id), (await budget()).repeats], [{ costs: [], income: [] }, ['rent'], undefined])
})

test('a changed repeat makes an older revision stale', async () => {
  const { revision } = await planned()
  await edited(0, { costs: [{ id: 'insurance', amount_cents: 41000 }] })
  await refused(patch(0, { revision, costs: [{ id: 'rent', amount_cents: 1 }] }), 409, /Budget changed/)
})

test('impossible schedules and unknown links are refused', async () => {
  await planned()
  const bad: [MonthEdit, RegExp][] = [
    [{ costs: [{ ...rent, repeat: { every: 3 } }] }, /Choose the next due month/],
    [{ costs: [{ ...rent, repeat: { every: 3, first: at(-1) } }] }, /Choose the next due month/],
    [{ costs: [{ ...rent, repeat: { every: 3, first: at(3) } }] }, /Choose the next due month/],
    [{ income: [{ asset_id: 'lantern', amount_cents: 1, repeat: { every: 2, first: at(2) } }] }, /Choose the next due month/],
    [{ costs: [{ ...rent, repeat: { every: 4 as 3, first: at(0) } }] }, /Invalid option/],
    [{ costs: [{ id: 'rent', later: true }] }, /Use later only to remove/],
    [{ costs: [{ id: 'rent', amount_cents: null, repeat: { every: 0 } }] }, /repeat only to keep/],
    [{ income: [{ asset_id: 'lantern', amount_cents: 1, later: true }] }, /Use later only to remove/],
    [{ costs: [{ ...rent, pocket_id: 'gone' }] }, /Choose a pocket/],
    [{ costs: [{ id: 'sofa', skip: true }] }, /Choose a cost of this month to skip/],
    [{ costs: [{ id: 'rent', skip: false }] }, /not skipped in this month/],
    [{ costs: [{ ...rent, skip: true }] }, /Use skip only together with the id/],
    [{ costs: [{ name: 'Rent', skip: true }] }, /Use skip only together with the id/],
    [{ costs: [{ id: 'rent', amount_cents: 1, reopen: true }] }, /Use reopen only together with the id/],
    [{ costs: [{ id: 'rent', reopen: true }] }, /Choose a cost that was closed in this month/],
    [{ costs: [{ id: 'rent', add: true }] }, /Use add only with the id of a cost and an amount/],
    [{ costs: [{ id: 'rent', amount_cents: 1, add: true, repeat: { every: 0 } }] }, /Use add only with the id of a cost and an amount/],
    [{ costs: [{ id: 'sofa', amount_cents: 1, add: true }] }, /not in the list of this month/],
    [{ pockets: [{ amount_cents: 1 }] }, /Choose a pocket/],
    [{ income: [{ asset_id: 'cottage', amount_cents: 1, repeat: { every: 0 } }] }, /Choose an income source/],
    [{ costs: [{ id: 'insurance', property_id: 'bonus' }] }, /property/],
  ]
  for (const [edit, message] of bad) await refused(patch(0, edit), 400, message)
})

test('a pocket, category or asset used only by a repeating bill is guarded', async () => {
  await planned()
  await edited(0, { pockets: [{ pocket_id: 'bills', amount_cents: null }] })
  await refused(send('PATCH', '/budget/pockets/bills', { closed_at: at(0) }), 400, /Bills are paid from this pocket\. Change them first\./)
  await refused(send('DELETE', '/budget/pockets/bills'), 409, /Close this pocket instead/)
  await refused(send('DELETE', '/assets/cottage?force=true'), 400, /Remove its links/)
  await refused(send('DELETE', '/categories/car'), 409, /"needs_reassign":true.*Car insurance/)
  assert.equal((await send('DELETE', '/categories/car?reassign_to=home&expected_count=1')).status, 204)
  assert.equal((await budget()).repeats?.costs[0].category_id, 'home')

  await copy(3, 0)
  await edited(4, { costs: [{ id: 'insurance', amount_cents: null, later: true }] })
  await refused(send('DELETE', '/budget/pockets/bills'), 409, /Close this pocket instead/)
  await edited(3, { costs: [{ id: 'insurance', pocket_id: null, property_id: null }] })
  assert.equal((await send('DELETE', '/budget/pockets/bills')).status, 204)
  assert.equal((await send('DELETE', '/assets/cottage')).status, 204)
})

test('a cost skipped in one month is still guarded, moves with its category and is part of a household file', async () => {
  await ok(send('POST', '/budget/pockets', { name: 'Bills' }))
  const lunch: CostEdit = { id: 'lunch', name: 'School lunch', category_id: 'car', amount_cents: 9500, pocket: 'Bills', person_id: 'sam', property_id: 'cottage' }
  await edited(0, { costs: [rent, lunch] })
  const now = await edited(0, { costs: [{ id: 'lunch', skip: true }] })
  assert.deepEqual([now.costs.map(row => row.id), now.skipped?.map(row => row.id), now.totals.spent_cents], [['rent'], ['lunch'], 100000])
  const ahead = await edited(2, { costs: [{ id: 'rent', skip: true }] })
  assert.deepEqual([ahead.filled, ahead.expected?.costs.map(row => row.id), ahead.skipped?.map(row => row.id)], [false, ['lunch'], ['rent']])

  await refused(send('DELETE', '/budget/pockets/bills'), 409, /Close this pocket instead/)
  await refused(send('DELETE', '/assets/cottage?force=true'), 400, /Remove its links/)
  assert.equal((await send('DELETE', '/categories/car?reassign_to=home&expected_count=1')).status, 204)
  const saved = await budget()
  assert.equal(saved.months[at(0)].skipped?.[0].category_id, 'home')

  const body = await (await get('/export/household')).text()
  await edited(0, { costs: [{ id: 'lunch', skip: false }] })
  const restore = (path: string, raw: string, headers = {}) => app.request('/api/v1/import/household' + path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: raw })
  const preview = await ok<RestorePreview>(restore('?preview=true', body))
  assert.deepEqual(preview.changes.budget_items, { added: 1, updated: 0, removed: 1 })
  await ok(restore('', body, { 'if-match': `"${preview.revision}"` }))
  assert.deepEqual(await budget(), saved)

  const file = JSON.parse(body) as { database: { budget: Budget } }
  const { costs, skipped } = file.database.budget.months[at(0)]
  costs.push(skipped![0])
  await refused(restore('?preview=true', JSON.stringify(file)), 400, /Each cost needs its own id in a month/)
})

test('a price or an end planned for a later month is part of a household file and leaves the months as they are', async () => {
  await edited(0, { costs: [rent, { id: 'choir', name: 'Choir lessons', category_id: 'home', amount_cents: 9500 }] })
  const { revision } = await month(3)
  const dearer = await edited(3, { revision, costs: [{ id: 'rent', amount_cents: 110000, later: true }, { id: 'choir', amount_cents: null, later: true }] })
  assert.deepEqual([dearer.filled, dearer.filled_months, dearer.expected?.costs.map(row => [row.id, row.amount_cents])], [false, [at(0)], [['rent', 110000]]])
  assert.deepEqual((await month(0)).costs.map(row => row.next_change), [{ from: at(3), amount_cents: 110000 }, { from: at(3), amount_cents: null }])
  await refused(patch(3, { revision, costs: [{ id: 'rent', amount_cents: 1, later: true }] }), 409, /Budget changed/)

  const saved = await budget()
  assert.deepEqual(saved.changes, [{ id: 'rent', from: at(3), amount_cents: 110000 }, { id: 'choir', from: at(3), amount_cents: null }])
  const body = await (await get('/export/household')).text()
  await edited(3, { costs: [{ id: 'rent', amount_cents: 100000, later: true }] })
  await edited(3, { costs: [{ id: 'rent', amount_cents: 120000, later: true }] })
  await edited(3, { costs: [{ id: 'choir', amount_cents: 9500, later: true }] })
  const restore = (path: string, raw: string, headers = {}) => app.request('/api/v1/import/household' + path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: raw })
  const preview = await ok<RestorePreview>(restore('?preview=true', body))
  assert.deepEqual(preview.changes.budget_items, { added: 1, updated: 1, removed: 0 })
  await ok(restore('', body, { 'if-match': `"${preview.revision}"` }))
  assert.deepEqual(await budget(), saved)

  const file = JSON.parse(body) as { database: { budget: Budget } }
  const [change] = file.database.budget.changes!
  for (const changes of [[change, change], [{ ...change, amount_cents: -1 }], [{ ...change, from: '2027' }], [{ ...change, name: 'Rent' }]]) {
    await refused(restore('?preview=true', JSON.stringify({ ...file, database: { ...file.database, budget: { ...file.database.budget, changes } } })), 400, /./)
  }
})

test('an amount for later months goes only with the id of a cost', async () => {
  await edited(0, { costs: [rent], income: [{ asset_id: 'lantern', amount_cents: 300000 }] })
  const wrong = /Use later only to remove or stop/
  await refused(patch(2, { costs: [{ id: 'rent', amount_cents: 1, later: true, name: 'Flat' }] }), 400, wrong)
  await refused(patch(2, { costs: [{ name: 'Rent', amount_cents: 1, later: true }] }), 400, wrong)
  await refused(patch(2, { costs: [{ id: 'rent', later: true }] }), 400, wrong)
  await refused(patch(2, { income: [{ asset_id: 'lantern', amount_cents: 1, later: true }] }), 400, wrong)
  await refused(patch(-2, { costs: [{ id: 'rent', amount_cents: 1, later: true }] }), 400, /Enter a name, a category and an amount/)
})

test('an income source with only a repeating amount counts as used', async () => {
  await planned()
  await refused(send('PATCH', '/assets/bonus', { category_id: 'funds' }), 400, /between income and wealth/)
  await refused(send('DELETE', '/assets/bonus'), 409, /"needs_confirm":true,"data_point_count":0/)
  assert.equal((await send('DELETE', '/assets/bonus?force=true')).status, 204)
  assert.deepEqual((await budget()).repeats?.income, [])
  await edited(0, { costs: [{ id: 'insurance', amount_cents: null, later: true }] })
  assert.equal((await budget()).repeats, undefined)
})

test('a household file keeps repeating items and refuses broken ones', async () => {
  await planned()
  const body = await (await get('/export/household')).text()
  const saved = await budget()
  await edited(0, { costs: [{ id: 'insurance', amount_cents: null, later: true }], income: [{ ...bonus, amount_cents: 1, repeat: undefined }] })
  const restore = (raw: string, preview: boolean, revision = '') => app.request('/api/v1/import/household' + (preview ? '?preview=true' : ''),
    { method: 'POST', headers: { 'content-type': 'application/json', ...(revision && { 'if-match': `"${revision}"` }) }, body: raw })
  const preview = await ok<RestorePreview>(restore(body, true))
  assert.deepEqual(preview.changes.budget_items, { added: 1, updated: 1, removed: 0 })
  await ok(restore(body, false, preview.revision))
  assert.deepEqual(await budget(), saved)

  const file = JSON.parse(body) as { database: { budget: Budget } }
  const { costs: [cost], income: [income] } = file.database.budget.repeats!
  for (const repeats of [
    { costs: [cost, cost], income: [] }, { costs: [{ ...cost, every: 0 }], income: [] }, { costs: [{ ...cost, first: undefined }], income: [] }, { costs: [{ ...cost, pocket_id: 'gone' }], income: [] },
    { costs: [{ ...cost, category_id: 'funds' }], income: [] }, { costs: [{ ...cost, property_id: 'bonus' }], income: [] }, { costs: [], income: [income, income] },
    { costs: [], income: [{ ...income, asset_id: 'cottage' }] }, { costs: [], income: [{ asset_id: 'bonus', every: 12 }] }, { costs: [{ ...cost, amount_cents: 2 ** 52 }], income: [] },
  ]) {
    const broken = JSON.stringify({ ...file, database: { ...file.database, budget: { ...file.database.budget, repeats } } })
    await refused(restore(broken, true), 400, /./)
  }
})

test('a pocket for recurring costs fills its own line with every change of the budget', async () => {
  await planned()
  const row = async (offset = 0) => (await month(offset)).pockets[0]
  const short = (40201 - 4 * 3400) / 100
  const raised = 3400 + Math.ceil(short) * 100
  await ok(send('PATCH', '/budget/pockets/bills', { pays_bills: true }))
  const first = await row()
  assert.deepEqual([first.auto, first.amount_cents, first.needed_cents, first.balance_cents], [true, raised, 3400, raised])
  await refused(patch(0, { pockets: [{ pocket_id: 'bills', amount_cents: 5000 }] }), 400, /The pocket \\"Bills\\" gets its amount from the app/)
  await refused(send('PATCH', '/budget/pockets/bills', { pays_bills: false }), 400, /pays_bills|Invalid/)

  const { revision } = await month(0)
  const before = await files()
  const change: MonthEdit = { revision, costs: [{ id: 'rent', pocket_id: 'bills' }] }
  const shown = await ok<BudgetMonth>(send('POST', `/budget/months/${at(0)}/preview`, change))
  assert.deepEqual([shown.pockets[0].amount_cents, shown.totals.costs_cents, shown.totals.from_pockets_cents], [raised + 100000, 0, 100000])
  assert.deepEqual(await files(), before)
  assert.deepEqual(await edited(0, change), shown)
  await refused(send('POST', `/budget/months/${at(0)}/preview`, change), 409, /Budget changed/)

  const move = await ok<{ id: string }>(send('POST', '/budget/movements', { date: at(1) + '-03', from: { kind: 'pocket', id: 'bills' }, to: { kind: 'available' }, amount_cents: 20000 }))
  assert.equal((await row()).amount_cents, raised + 120000)
  assert.equal((await send('DELETE', '/budget/movements/' + move.id)).status, 204)
  assert.equal((await row()).amount_cents, raised + 100000)
  assert.equal((await copy(1, 0)).pockets[0].amount_cents, 103400)

  await ok(send('PATCH', '/budget/pockets/bills', { pays_bills: null }))
  const off = await row()
  assert.deepEqual([off.auto, off.pays_bills, off.amount_cents], [undefined, undefined, raised + 100000])
  assert.equal((await edited(0, { pockets: [{ pocket_id: 'bills', amount_cents: 5000 }] })).pockets[0].amount_cents, 5000)
  const added = await ok<Pocket>(send('POST', '/budget/pockets', { name: 'Yearly bills', pays_bills: true }))
  assert.equal(added.pays_bills, true)
})
