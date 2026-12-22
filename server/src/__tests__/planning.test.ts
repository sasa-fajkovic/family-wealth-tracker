import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { stringify, parse } from 'yaml'
import type { Planning } from '../models/planning.js'
import { defaultPlanning } from '../models/planning.js'

const root = await mkdtemp(join(tmpdir(), 'wealth-scenario-'))
const yaml = join(root, 'database.yaml')
const csv = join(root, 'datapoints.csv')
process.env.DATA_FILE = yaml
process.env.DATA_POINTS_FILE = csv
process.env.LOGS_DIR = join(root, 'logs')
const app = new Hono()
app.onError((e, c) => e instanceof HTTPException ? e.getResponse() : c.json({ error: e.message }, e instanceof RangeError ? 400 : 500))
app.route('/plan', (await import('../routes/planning.js')).default)
app.route('/projections', (await import('../routes/projections.js')).default)
app.route('/summary', (await import('../routes/summary.js')).default)
app.route('/import', (await import('../routes/import.js')).default)
app.route('/export', (await import('../routes/export.js')).default)
const request = (method: string, url: string, value: unknown) => app.request(url, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(value) })
after(() => rm(root, { recursive: true, force: true }))

test('scenario defaults, retries, stale saves, preview, export and restore keep balances and legacy projections independent', async () => {
  const legacy = { assets: [], persons: [{ id: 'a', name: 'Owner A' }], categories: [] }
  await writeFile(yaml, stringify(legacy))
  const header = 'id,asset_id,year_month,value,notes,created_at,updated_at\n'
  await writeFile(csv, header)
  const initial = await (await app.request('/plan')).json() as { plan: Planning; revision: string }
  assert.equal(initial.plan.vsop.enabled, false)
  const before = await Promise.all(['/projections', '/summary'].map(async url => (await app.request(url)).text()))
  const plan = defaultPlanning('2020-03')
  plan.vsop = { owner_id: 'a', enabled: true, month: '2020-04', payout_cents: 50000 }
  const input = { revision: initial.revision, plan }
  assert.equal((await request('POST', '/plan/preview', { plan, owner_id: 'missing' })).status, 400)
  const unavailable = { ...plan, property: { ...plan.property, rent_asset_id: 'gone' } }
  assert.equal((await request('POST', '/plan/preview', { plan: unavailable })).status, 400)
  assert.equal((await request('PUT', '/plan', { ...input, plan: unavailable })).status, 400)
  const invalidBackup = stringify({ ...legacy, planning: unavailable })
  assert.equal((await app.request('/import/database?preview=true', { method: 'POST', body: invalidBackup })).status, 400)
  const report = await (await request('POST', '/plan/preview', { plan, owner_id: 'a' })).json() as { months: { net_worth_cents: number }[] }
  assert.equal(report.months[0].net_worth_cents, 0)
  assert.deepEqual(parse(await readFile(yaml, 'utf8')), legacy)
  assert.equal((await request('PUT', '/plan', input)).status, 200)
  assert.equal((await request('PUT', '/plan', input)).status, 200)
  assert.equal((await request('PUT', '/plan', { ...input, plan: { ...plan, cash_pct: 10 } })).status, 409)
  assert.equal((await request('POST', '/plan/preview', { plan: { ...plan, cash_pct: 100, investment_pct: 1 } })).status, 400)
  const exported = await (await app.request('/export/database')).text()
  assert.deepEqual(parse(exported).planning, plan)
  const replace = (body: string) => app.request('/import/database', { method: 'POST', body })
  const { backup } = await (await replace(stringify(legacy))).json() as { backup: string }
  assert.equal(await readFile(join(root, backup), 'utf8'), exported)
  assert.equal((await replace(exported)).status, 200)
  assert.deepEqual((await (await app.request('/plan')).json() as { plan: Planning }).plan, plan)
  assert.deepEqual(await Promise.all(['/projections', '/summary'].map(async url => (await app.request(url)).text())), before)
  assert.equal(await readFile(csv, 'utf8'), header)
})
