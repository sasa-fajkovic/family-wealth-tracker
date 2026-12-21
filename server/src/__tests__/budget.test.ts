import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { stringify, parse } from 'yaml'
import type { RestorePreview, RestoreResult } from '../../../contracts/backup.js'
import type { Budget } from '../models/budget.js'

const root = await mkdtemp(join(tmpdir(), 'wealth-budget-'))
const yaml = join(root, 'database.yaml')
const csv = join(root, 'datapoints.csv')
process.env.DATA_FILE = yaml
process.env.DATA_POINTS_FILE = csv
process.env.LOGS_DIR = join(root, 'logs')
const { bootstrapDatabase } = await import('../bootstrap.js')
const app = new Hono()
app.onError((err, c) => err instanceof HTTPException ? err.getResponse() : c.text(err.message, 500))
app.route('/budget', (await import('../routes/budget.js')).default)
app.route('/', (await import('../routes/householdBackup.js')).default)
app.route('/export', (await import('../routes/export.js')).default)
app.route('/import', (await import('../routes/import.js')).default)
app.route('/persons', (await import('../routes/persons.js')).default)
after(() => rm(root, { recursive: true, force: true }))

const terms = { label: 'Pay', category: 'Work', bucket: 'income', amount_cents: 200000 } as const
const budget: Budget = {
  pockets: [{
    id: 'travel', name: 'Travel', targets: [{ month: '2024-01', amount_cents: 5000 }], overrides: [],
    movements: [{ id: 'deposit', date: '2024-01-03', amount_cents: 2000, note: 'First transfer' }],
  }],
  rules: [{ id: 'pay', frequency: 'monthly', revisions: [{ effective_from: '2024-01', ...terms }], exceptions: [] }],
  one_offs: [{ id: 'bonus', ...terms, timing: { month: '2024-03', due: { day: 2, confidence: 'known' } } }],
}
const legacy = {
  persons: [{ id: 'person', name: 'Person' }],
  assets: [{ id: 'wallet', name: 'Wallet', category_id: 'cash', person_id: 'person', projected_yearly_growth: null, created_at: '2020-01-01T00:00:00Z' }],
  categories: [{ id: 'cash', name: 'Cash', projected_yearly_growth: 0, color: '#123456', type: 'asset' }],
}
const points = 'id,asset_id,year_month,value,notes,created_at,updated_at\np,wallet,2024-01,75,,2024-01-31T12:00:00Z,2024-01-31T12:00:00Z\n'
const get = (path: string) => app.request(path)
const put = (revision: string, value: Budget, deletion?: { delete_pocket_id?: string; delete_rule_id?: string }) => app.request('/budget', {
  method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ revision, budget: value, ...deletion }),
})
const upload = (body: string, query = '') => app.request('/import/database' + query, {
  method: 'POST', headers: { 'content-type': 'application/yaml' }, body,
})
const readBudget = async () => await (await get('/budget')).json() as { revision: string; budget: Budget }

test('legacy boot, concurrent saves, retries, Admin preview and restoring a pre-import backup', async () => {
  const legacyBytes = stringify(legacy)
  await writeFile(yaml, legacyBytes)
  await writeFile(csv, points)
  await bootstrapDatabase()
  const initial = await readBudget()
  assert.deepEqual(initial.budget, { rules: [], one_offs: [] })
  assert.deepEqual(await readFile(yaml, 'utf8'), legacyBytes)
  assert.equal((await get('/budget/months/2024-13')).status, 400)
  const other = structuredClone(budget)
  other.one_offs[0].amount_cents = 100
  const responses = await Promise.all([put(initial.revision, budget), put(initial.revision, other)])
  assert.deepEqual(responses.map(res => res.status).sort(), [200, 409])
  const accepted = await readBudget()
  const beforeRetry = await stat(yaml, { bigint: true })
  assert.equal((await put(initial.revision, accepted.budget)).status, 200)
  assert.equal((await stat(yaml, { bigint: true })).ino, beforeRetry.ino)
  const invalidEdit = { ...accepted.budget, rules: [] }
  assert.equal((await put(accepted.revision, invalidEdit)).status, 400)
  assert.equal((await put(accepted.revision, { ...accepted.budget, pockets: undefined })).status, 400)
  const person = await app.request('/persons', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"name":"Another Person"}' })
  assert.equal(person.status, 201)
  assert.deepEqual(await readBudget(), accepted)
  const month = await (await get('/budget/months/2024-03')).json() as { occurrences: {id: string}[] }
  const snapshot = await (await get('/budget/months/2024-03?include=state')).json()
  assert.deepEqual(snapshot, { state: accepted, month })
  const overview = await (await get('/budget/months/2024-03?include=overview')).json() as {
    month: { occurrences: unknown[] }; history: { month: string }[]
  }
  assert.deepEqual(overview.month.occurrences, month.occurrences)
  assert.equal(overview.history.at(-1)?.month, '2024-03')
  assert.equal(overview.history.length, 12)
  assert.ok(!('state' in overview))
  assert.deepEqual(month.occurrences.map(row => row.id), ['one-off:bonus', 'rule:pay:2024-03'])
  const exported = await (await get('/export/database')).text()
  assert.deepEqual(parse(exported).budget, accepted.budget)
  assert.deepEqual(parse(exported).assets, legacy.assets)
  assert.equal((await (await get('/export/datapoints')).text()), points)
  const beforeInvalid = await readdir(root)
  assert.equal((await upload(stringify({ ...legacy, budget: { rules: [{}], one_offs: [] } }))).status, 400)
  const tooLarge = structuredClone(accepted.budget)
  tooLarge.one_offs[0].label = 'x'.repeat(5 * 1024 * 1024)
  assert.equal((await put(accepted.revision, tooLarge)).status, 413)
  assert.deepEqual(await readdir(root), beforeInvalid)
  const preview = await (await upload(legacyBytes, '?preview=true')).json() as { changes: Record<string, { removed: number }> }
  assert.equal(preview.changes.budget_rules.removed, 1)
  assert.equal(preview.changes.budget_one_offs.removed, 1)
  assert.equal(preview.changes.budget_pockets.removed, 1)
  assert.equal(preview.changes.pocket_movements.removed, 1)
  assert.equal(await readFile(yaml, 'utf8'), exported)
  const imported = await (await upload(legacyBytes)).json() as { backup: string }
  assert.deepEqual(await readBudget(), initial)
  const backup = await readFile(join(root, imported.backup), 'utf8')
  assert.equal(backup, exported)
  assert.equal((await upload(backup)).status, 200)
  await bootstrapDatabase()
  assert.deepEqual(await readBudget(), accepted)
  assert.equal(await readFile(csv, 'utf8'), points)
})

test('a pocket deletion must be explicit, current, and free of any movements even with a zero balance', async () => {
  const used = structuredClone(budget.pockets![0])
  used.movements.push({ id: 'out', date: '2024-04-04', amount_cents: -2000, note: '' })
  used.archives = [{ from: '2024-03' }]
  const unused = { ...used, id: 'empty', name: 'Empty', movements: [] }
  const other = { ...unused, id: 'other', name: 'Other' }
  const plan = { ...budget, pockets: [used, unused, other] }
  await writeFile(yaml, stringify({ ...legacy, budget: plan }))
  await writeFile(csv, points)
  const original = await readBudget()
  const removeEmpty = { ...plan, pockets: [used, other] }
  assert.equal((await put(original.revision, removeEmpty)).status, 400)
  assert.equal((await put(original.revision, removeEmpty, { delete_pocket_id: 'other' })).status, 400)
  assert.equal((await put(original.revision, { ...plan, pockets: [used] }, { delete_pocket_id: 'empty' })).status, 400)
  assert.equal((await put(original.revision, { ...plan, pockets: [unused, other] }, { delete_pocket_id: 'travel' })).status, 400)
  assert.deepEqual(await readBudget(), original)
  const changed = structuredClone(original.budget)
  changed.pockets![2].movements.push({ id: 'in', date: '2024-02-01', amount_cents: 100, note: '' })
  assert.equal((await put(original.revision, changed)).status, 200)
  const current = await readBudget()
  const removeOther = { ...plan, pockets: [used, unused] }
  assert.equal((await put(original.revision, removeOther, { delete_pocket_id: 'other' })).status, 409)
  assert.equal((await put(current.revision, removeOther, { delete_pocket_id: 'other' })).status, 400)
  assert.deepEqual(await readBudget(), current)
  const confirmed = { ...changed, pockets: changed.pockets!.filter(p => p.id !== 'empty') }
  assert.equal((await put(current.revision, confirmed, { delete_pocket_id: 'empty' })).status, 200)
  assert.equal((await put(current.revision, confirmed, { delete_pocket_id: 'empty' })).status, 200)
  assert.deepEqual((await readBudget()).budget, confirmed)
  assert.deepEqual(parse(await (await get('/export/database')).text()).budget, confirmed)
})

test('empty cost categories persist independently of items and do not affect monthly figures', async () => {
  await writeFile(yaml, stringify({ ...legacy, budget }))
  await writeFile(csv, points)
  const { revision } = await readBudget()
  const month = async () => (await get('/budget/months/2024-01')).json()
  const previous = await month()
  const category = { name: 'Subscriptions', effective_from: '2024-01' }
  for (const invalid of [{ name: '  ' }, { name: ' subscriptions ' }, { name: 'Test', effective_from: '2024-13' }]) {
    const cost_categories = [category, { ...category, ...invalid }]
    assert.equal((await put(revision, { ...budget, cost_categories })).status, 400)
  }
  const earlier = { ...category, effective_from: '2023-01', end_from: '2024-01' }
  for (const end_from of ['2022-01', '2023-01', '2024-02']) {
    assert.equal((await put(revision, { ...budget, income_categories: [{ ...earlier, end_from }, category] })).status, 400)
  }
  const plan = { ...budget, cost_categories: [category], income_categories: [earlier, category] }
  assert.equal((await put(revision, plan)).status, 200)
  assert.deepEqual((await readBudget()).budget, plan)
  assert.deepEqual(await month(), previous)
})

test('permanent deletion accepts only the confirmed recurring rule and its exceptions', async () => {
  const rule = { ...budget.rules[0], id: 'n26', exceptions: [{ month: '2024-02', skip: true as const }] }
  const plan = { ...budget, rules: [...budget.rules, rule] }
  await writeFile(yaml, stringify({ ...legacy, budget: plan }))
  await writeFile(csv, points)
  const { revision } = await readBudget()
  const deletion = { delete_rule_id: 'n26' }
  assert.equal((await put(revision, budget)).status, 400)
  assert.equal((await put(revision, budget, { delete_rule_id: 'pay' })).status, 400)
  assert.equal((await put(revision, { ...budget, rules: [] }, deletion)).status, 400)
  assert.equal((await put(revision, { ...budget, one_offs: [] }, deletion)).status, 400)
  assert.equal((await put('0'.repeat(64), budget, deletion)).status, 409)
  assert.deepEqual((await readBudget()).budget, plan)
  assert.equal((await put(revision, budget, deletion)).status, 200)
  assert.equal((await put(revision, budget, deletion)).status, 200)
  assert.deepEqual((await readBudget()).budget, budget)
})

test('weekly dates persist through export, and a rule cannot silently move past payments', async () => {
  await writeFile(yaml, stringify({ ...legacy, budget }))
  await writeFile(csv, points)
  const before = await readBudget()
  const plan = structuredClone(before.budget)
  plan.rules.push({ id: 'delivery', frequency: 'weekly', first_date: '2024-01-16', exceptions: [],
    revisions: [{ ...terms, bucket: 'flexible', amount_cents: 2500, effective_from: '2024-01' }] })
  assert.equal((await put(before.revision, plan)).status, 200)
  const saved = await readBudget()
  plan.rules[1].expense_id = 'delivery'
  assert.deepEqual(saved.budget, plan)
  const month = await (await get('/budget/months/2024-01')).json() as { totals: { flexible_cents: number } }
  assert.equal(month.totals.flexible_cents, 7500)
  const exported = await (await get('/export/database')).text()
  assert.deepEqual(parse(exported).budget, plan)
  plan.rules[1].first_date = '2024-01-18'
  assert.equal((await put(saved.revision, plan)).status, 400)
  assert.deepEqual(await readBudget(), saved)
})

test('preview has no write, apply is revision guarded and empty or future sources are rejected', async () => {
  await writeFile(yaml, stringify({ ...legacy, budget }))
  await writeFile(csv, points)
  const before = await readBudget()
  const initial = await readFile(yaml, 'utf8')
  const change = (params: Record<string, unknown>) => app.request('/budget/month-action', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ mode: 'apply', revision: before.revision, month: '2024-03', ...params }),
  })
  const copy = { kind: 'copy', from: '2024-02', carry: false }
  for (const from of ['2024-03', '2024-04', '2023-12', '2024-13']) {
    assert.equal((await change({ ...copy, from })).status, 400)
  }
  assert.equal((await change({ kind: 'clear', from: '2024-02' })).status, 400)
  for (const selected of [[], ['missing'], ['pocket:travel', 'pocket:travel'], ['rule:pay:2024-01', 'pocket:travel']]) {
    assert.equal((await change({ ...copy, selected })).status, 400)
  }
  const partial = await change({ ...copy, selected: ['pocket:travel'], mode: 'preview' })
  assert.equal(partial.status, 200)
  const filtered = await partial.json() as { occurrences: unknown[]; pockets: { id: string }[] }
  assert.deepEqual(filtered.occurrences, [])
  assert.deepEqual(filtered.pockets.map(p => p.id), ['travel'])
  const empty = await change({ ...copy, mode: 'preview', from: '2023-12' })
  assert.equal(empty.status, 200)
  assert.deepEqual((await empty.json() as { occurrences: unknown[] }).occurrences, [])
  const preview = await change({ ...copy, mode: 'preview' })
  assert.equal(preview.status, 200)
  assert.equal(await readFile(yaml, 'utf8'), initial)
  const result = await change(copy)
  assert.equal(result.status, 200)
  assert.deepEqual(await result.json(), await preview.json())
  const updated = await readBudget()
  assert.notEqual(updated.revision, before.revision)
  assert.equal((await change({ kind: 'clear' })).status, 409)
  assert.equal((await change({ ...copy, mode: 'preview' })).status, 409)
  assert.deepEqual(await readBudget(), updated)
  const cleared = await change({ kind: 'clear', revision: updated.revision })
  assert.equal(cleared.status, 200)
  const month = await cleared.json() as { occurrences: unknown[]; pockets: unknown[] }
  assert.deepEqual(month.occurrences, [])
  assert.deepEqual(month.pockets, [])
  assert.deepEqual(await (await get('/budget/months/2024-03')).json(), month)
  assert.equal(await readFile(csv, 'utf8'), points)
})
const restore = (body: string, revision?: string, preview = false) => app.request('/import/household' + (preview ? '?preview=true' : ''), {
  method: 'POST', body, headers: { 'content-type': 'application/json', ...(revision ? { 'If-Match': `"${revision}"` } : {}) },
})
const previewFile = async (body: string) => {
  const response = await restore(body, undefined, true)
  assert.equal(response.status, 200)
  return await response.json() as RestorePreview
}
const files = async () => [await readFile(yaml, 'utf8'), await readFile(csv, 'utf8')]
const archives = async () => (await readdir(root)).filter(name => name.endsWith('_household.json'))

test('a household file round trips plans, movements and balances with a verified private restore point', async () => {
  await writeFile(yaml, stringify({ ...legacy, budget }))
  await writeFile(csv, points)
  const download = await get('/export/household')
  assert.equal(download.status, 200)
  assert.match(download.headers.get('content-disposition') ?? '', /household-\d{4}-\d{2}-\d{2}\.json/)
  assert.match(download.headers.get('cache-control') ?? '', /no-store/)
  const body = await download.text()
  assert.deepEqual(Object.keys(JSON.parse(body)).sort(), ['created_at', 'data_points', 'database', 'format', 'version'])
  assert.equal((await previewFile(body)).identical, true)
  await writeFile(yaml, stringify(legacy))
  await writeFile(csv, points.replace(',75,', ',0,'))
  const before = await files()
  const originalCount = (await archives()).length
  const preview = await previewFile(body)
  assert.equal(preview.current.budget_items, 0)
  assert.equal(preview.incoming.budget_items, 2)
  assert.equal(preview.incoming.movements, 1)
  assert.deepEqual(preview.changes.entries, { added: 0, updated: 1, removed: 0 })
  assert.equal(preview.changes.budget_items.added, 2)
  assert.equal(preview.changes.movements.added, 1)
  assert.equal(preview.incoming.first_month, '2024-01')
  assert.equal(preview.identical, false)
  assert.deepEqual(await files(), before)
  assert.equal((await archives()).length, originalCount)
  const response = await restore(body, preview.revision)
  assert.equal(response.status, 200)
  const { backup } = await response.json() as RestoreResult
  const path = join(root, backup)
  assert.equal((await stat(path)).mode & 0o077, 0)
  assert.equal((await archives()).length, originalCount + 1)
  const original = await readFile(path, 'utf8')
  assert.equal(JSON.parse(original).data_points[0].value, 0)
  assert.equal((await previewFile(body)).identical, true)
  const recover = await previewFile(original)
  assert.equal(recover.changes.pockets.removed, 1)
  assert.equal((await restore(original, recover.revision)).status, 200)
  assert.equal((await previewFile(original)).identical, true)
})

test('restoring requires the same previewed file and version of both household stores under the write lock', async () => {
  await writeFile(yaml, stringify(legacy))
  await writeFile(csv, points)
  const body = await (await get('/export/household')).text()
  const count = (await archives()).length
  assert.equal((await restore(body)).status, 428)
  const first = await previewFile(body)
  assert.equal((await restore(body.replace('Wallet', 'Bank'), first.revision)).status, 412)
  await writeFile(csv, points.replace(',75,', ',76,'))
  assert.equal((await restore(body, first.revision)).status, 412)
  const second = await previewFile(body)
  await writeFile(yaml, stringify({ ...legacy, budget }))
  const before = await files()
  assert.equal((await restore(body, second.revision)).status, 412)
  assert.equal((await archives()).length, count)
  assert.deepEqual(await files(), before)
  const current = await previewFile(body)
  const results = await Promise.all([restore(body, current.revision), restore(body, current.revision)])
  assert.deepEqual(results.map(result => result.status).sort(), [200, 412])
})

test('invalid, unlinked or duplicate data cannot be restored as a household', async () => {
  await writeFile(yaml, stringify(legacy))
  await writeFile(csv, points)
  const body = JSON.parse(await (await get('/export/household')).text())
  const before = await files()
  const count = (await archives()).length
  const point = body.data_points[0]
  for (const input of [
    { ...body, version: 2 },
    { ...body, format: 'other' },
    { ...body, auth: {} },
    { ...body, database: { ...body.database, persons: [] } },
    { ...body, data_points: [{ ...point, asset_id: 'missing' }] },
    { ...body, data_points: [point, { ...point, id: 'another' }] },
    { ...body, data_points: [{ ...point, value: null }] },
  ]) assert.equal((await restore(JSON.stringify(input), undefined, true)).status, 400)
  assert.equal((await restore('{', undefined, true)).status, 400)
  assert.equal((await archives()).length, count)
  assert.deepEqual(await files(), before)
})
