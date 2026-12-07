import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { stringify, parse } from 'yaml'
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
app.route('/export', (await import('../routes/export.js')).default)
app.route('/import', (await import('../routes/import.js')).default)
app.route('/persons', (await import('../routes/persons.js')).default)
after(() => rm(root, { recursive: true, force: true }))

const terms = { label: 'Pay', category: 'Work', bucket: 'income', amount_cents: 200000 } as const
const budget: Budget = {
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
const put = (revision: string, value: Budget) => app.request('/budget', {
  method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ revision, budget: value }),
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
  const person = await app.request('/persons', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"name":"Another Person"}' })
  assert.equal(person.status, 201)
  assert.deepEqual(await readBudget(), accepted)
  const month = await (await get('/budget/months/2024-03')).json() as { occurrences: {id: string}[] }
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
