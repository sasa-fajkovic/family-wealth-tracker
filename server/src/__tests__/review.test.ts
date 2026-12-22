import { after, beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { parse, stringify } from 'yaml'
import type { Budget } from '../models/budget.js'
import type { Apply, Change, Decision, Ledger, Upload } from '../models/review.js'
import type { previewStatement } from '../calc/statementReview.js'
import type { monthReview } from '../calc/monthReview.js'

const root = await mkdtemp(join(tmpdir(), 'wealth-review-'))
const yaml = join(root, 'database.yaml')
const csv = join(root, 'datapoints.csv')
process.env.DATA_FILE = yaml
process.env.DATA_POINTS_FILE = csv
process.env.LOGS_DIR = join(root, 'logs')
const app = new Hono()
app.onError((err, c) => err instanceof HTTPException ? err.getResponse() : c.json({ error: err.message }, err instanceof RangeError ? 400 : 500))
app.route('/r', (await import('../routes/review.js')).default)
app.route('/b', (await import('../routes/budget.js')).default)
app.route('/import', (await import('../routes/import.js')).default)
app.route('/export', (await import('../routes/export.js')).default)
const { bootstrapDatabase } = await import('../bootstrap.js')
const { validateDatabase } = await import('../models/validation.js')

const month = '2024-04'
const occurrence = 'cost:fare:2024-04'
const pay = 'income:pay:2024-04'
const budget: Budget = { version: 2, pockets: [], movements: [], months: {
  [month]: { costs: [{ id: 'fare', category_id: 'travel', name: 'Fare', amount_cents: 1000 }], pockets: [], wealth: [] },
} }
const category = (id: string, name: string, type: string) => ({ id, name, type, color: '#387adc', projected_yearly_growth: 0 })
const db = {
  categories: [category('travel', 'Travel', 'expense'), category('food', 'Food', 'expense'), category('work', 'Work', 'cash-inflow'), category('loans', 'Loans', 'liability')],
  assets: [['pay', 'work'], ['car-loan', 'loans']].map(([id, category_id]) =>
    ({ id, name: id, category_id, person_id: 'red', projected_yearly_growth: null, created_at: '2024-01-01T00:00:00Z' })),
  persons: [{ id: 'red', name: 'Red' }, { id: 'blue', name: 'Blue' }], budget,
}
const recorded = 'id,asset_id,year_month,value,notes,created_at,updated_at\npay-april,pay,2024-04,800,,2024-04-01T00:00:00Z,2024-04-01T00:00:00Z\n'
const n26 = 'Booking Date,Value Date,Partner Name,Partner Iban,Type,Payment Reference,Account Name,Amount (EUR),Original Amount,Original Currency,Exchange Rate'
const tr = 'datetime,date,account_type,category,type,asset_class,name,symbol,shares,price,amount,fee,tax,currency,original_amount,original_currency,fx_rate,description,transaction_id,counterparty_name,counterparty_iban,payment_reference,mcc_code'
const nrow = (amount: string, label = 'Metro', type = 'Card', day = '01') =>
  ['2024-04-' + day, '2024-04-' + day, label, '', type, 'Ticket', 'Current', amount, '', '', ''].join(',')
const trow = (id: string, amount: string, type = 'Card payment', currency = 'EUR') =>
  ['2024-04-04T22:30:01Z', '2024-04-04', 'Trading', '', type, '', 'Item', '', '', '', amount, '1.23', '0.20', currency, '', '', '', '', id, 'Metro', '', 'ticket', ''].join(',')
const file = (rows: string[], provider: 'n26' | 'tr' = 'n26', account_id = provider + '-red', owner_id = 'red'): Upload =>
  ({ provider, account_id, owner_id, csv: '\uFEFF' + [provider === 'n26' ? n26 : tr, ...rows].join('\r\n') + '\r\n' })
const send = (method: string, url: string, body: unknown) => app.request(url, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
const post = (url: string, body: unknown) => send('POST', url, body)
const state = async () => await (await app.request('/r')).json() as { revision: string; ledger: Ledger }
const report = async () => await (await app.request('/r/months/' + month)).json() as ReturnType<typeof monthReview>
const edit = async (change: Change, revision?: string) => post('/r/edit', { revision: revision ?? (await state()).revision, change })
async function preview(input: Upload) {
  const res = await post('/r/statements/preview', input)
  assert.equal(res.status, 200, await res.clone().text())
  return await res.json() as ReturnType<typeof previewStatement> & { revision: string }
}
const accept = (row: number, decision?: Decision) => ({ row, action: 'accept' as const, ...(decision && { decision }) })
async function imported(input: Upload, choices: Apply['choices']) {
  const { revision, fingerprint } = await preview(input)
  const body = { ...input, revision, fingerprint, choices }
  const response = await post('/r/statements/apply', body)
  assert.equal(response.status, 200, await response.clone().text())
  return body
}

beforeEach(async () => {
  await writeFile(yaml, stringify(db))
  await writeFile(csv, recorded)
})
after(() => rm(root, { recursive: true, force: true }))

test('manual review keeps unknown distinct from zero and switches explicitly between totals and details', async () => {
  await bootstrapDatabase()
  const pristine = await readFile(yaml, 'utf8')
  assert.equal((await report()).occurrences[0].actual, null)
  assert.equal((await report()).totals.confirmed.income_cents, null)
  assert.equal(await readFile(yaml, 'utf8'), pristine)
  const set = { kind: 'occurrence' as const, occurrence_id: occurrence, plan_month: month, amount_cents: 0, date: month + '-01' }
  assert.equal((await edit(set)).status, 200)
  assert.equal((await report()).categories[0].actual_cents, 0)
  assert.equal((await edit({ ...set, amount_cents: 1250, date: month + '-05' })).status, 200)
  assert.equal((await report()).occurrences.find(p => p.id === occurrence)?.variance_cents, 250)
  await edit({ kind: 'item', id: 'manual-bus', label: 'Bus', category: 'Travel', bucket: 'flexible', amount_cents: 150, date: month + '-03' })
  await edit({ kind: 'category', month, category: 'Travel', mode: 'total', total_cents: 4000, approximate: true })
  let category = (await report()).categories[0]
  assert.equal(category.approximate, true)
  assert.deepEqual([category.actual_cents, category.itemized_cents, category.detail_ids.length], [4000, 1400, 2])
  await edit({ kind: 'category', month, category: 'Travel', mode: 'items', total_cents: 4000 })
  category = (await report()).categories[0]
  assert.equal(category.actual_cents, 1400)
  await edit({ kind: 'undo_occurrence', occurrence_id: occurrence })
  await edit({ kind: 'undo_item', id: 'manual-bus' })
  assert.equal((await report()).categories[0].actual_cents, null)
  assert.equal((await edit({ kind: 'category', month, category: 'Travel', mode: 'total', total_cents: null })).status, 400)
})

test('N26 quoted records, repeated identical legitimate charges, overlap, corrections and retry', async () => {
  const ticket = nrow('-10.00', '"Metro, ""East""\nBranch"')
  const first = file([ticket, ticket])
  const p = await preview(first)
  assert.equal(p.coverage, 'activity-export')
  assert.equal(p.rows[0].label, 'Metro, "East"\nBranch')
  assert.ok(p.rows[0].proposals.some(d => d.kind === 'occurrence' && d.occurrence_id === occurrence))
  await edit({ kind: 'occurrence', occurrence_id: occurrence, plan_month: month, date: month + '-02', amount_cents: 1200 })
  const stale = await post('/r/statements/apply', { ...first, fingerprint: p.fingerprint, revision: p.revision, choices: [accept(2), accept(3)] })
  assert.equal(stale.status, 409)
  const body = await imported(first, [accept(2, { kind: 'occurrence', occurrence_id: occurrence, plan_month: month }), accept(3, { kind: 'expense', category: 'Travel' })])
  assert.equal((await report()).categories[0].actual_cents, 2000)
  const [a, b] = (await state()).ledger.sources
  assert.notEqual(a.id, b.id)
  await edit({ kind: 'classify', source_id: b.id, decision: { kind: 'expense', category: 'Work' } })
  const marker = await stat(yaml, { bigint: true })
  assert.equal((await post('/r/statements/apply', body)).status, 200)
  assert.equal((await stat(yaml, { bigint: true })).ino, marker.ino)
  const overlap = file([ticket, ticket, ticket, nrow('800.00', 'Employer', 'Transfer')])
  const o = await preview(overlap)
  assert.deepEqual(o.rows.map(r => r.status), ['ambiguous', 'ambiguous', 'new', 'new'])
  await imported(overlap, [accept(2), accept(3), accept(4), accept(5, { kind: 'occurrence', occurrence_id: pay, plan_month: month })])
  assert.equal((await state()).ledger.sources.length, 4)
  assert.equal((await state()).ledger.sources[1].decision.kind, 'expense')
  assert.equal((await report()).totals.confirmed.income_cents, 80000)
  const extra = file([ticket, nrow('-1.00', 'Other')])
  await imported(extra, [{ row: 2, action: 'additional' }, accept(3)])
  assert.equal((await state()).ledger.sources.length, 6)
  assert.equal((await post('/r/statements/preview', { ...first, owner_id: 'blue' })).status, 400)
  await edit({ kind: 'classify', source_id: a.id, decision: { kind: 'unreviewed' } })
  assert.equal((await report()).occurrences.find(p => p.id === occurrence)?.actual?.amount_cents, 1200)
})

test('TR conflict requires replacement and planned EUR uses amount once independent of fees, FX and cash coverage', async () => {
  const input = file([trow('abc', '-10.0000'), trow('fx', '4.00', 'Card payment', 'USD'), trow('buy', '-25', 'BUY'), trow('small', '-1.0001')], 'tr')
  const p = await preview(input)
  assert.equal(p.coverage, 'partial')
  assert.deepEqual(p.rows.map(r => r.status), ['new', 'unsupported', 'new', 'unsupported'])
  assert.deepEqual([p.rows[0].amount_cents, p.rows[1].amount_cents, p.rows[1].amount_text], [-1000, null, '4.00'])
  assert.deepEqual(p.rows[2].proposals, [{ kind: 'excluded' }])
  await imported(input, [accept(2, { kind: 'expense', category: 'Travel' }), accept(3), accept(4, { kind: 'excluded' }), accept(5)])
  assert.equal((await report()).categories[0].actual_cents, 1000)
  const conflict = file([trow('abc', '-9.00')], 'tr')
  const c = await preview(conflict)
  assert.equal(c.rows[0].status, 'conflict')
  const before = await readFile(yaml, 'utf8')
  const bad = await post('/r/statements/apply', { ...conflict, revision: c.revision, fingerprint: c.fingerprint, choices: [{ row: 2, action: 'replace' }] })
  assert.equal(bad.status, 400)
  assert.equal(await readFile(yaml, 'utf8'), before)
  await imported(conflict, [{ row: 2, action: 'replace', decision: { kind: 'expense', category: 'Travel' } }])
  assert.equal((await report()).categories[0].actual_cents, 900)
  assert.equal((await state()).ledger.sources.length, 4)
})

test('paired transfers across owners are neutral, splits and linked refunds adjust only their expense', async () => {
  const one = file([nrow('-40.00', 'Transfer'), nrow('-15.00'), nrow('3.00', 'Metro', 'Refund')])
  await imported(one, [accept(2), accept(3, { kind: 'split', parts: [
    { amount_cents: 1000, target: { kind: 'expense', category: 'Travel' } },
    { amount_cents: 500, target: { kind: 'expense', category: 'Food' } },
  ] }), accept(4)])
  const [out, charge, refund] = (await state()).ledger.sources
  assert.equal((await edit({ kind: 'classify', source_id: refund.id, decision: { kind: 'refund', original_id: charge.id } })).status, 400)
  assert.equal((await edit({ kind: 'classify', source_id: refund.id, decision: { kind: 'refund', original_id: charge.id, part: 1 } })).status, 200)
  const second = file([trow('deposit', '40', 'deposit')], 'tr', 'tr-blue', 'blue')
  assert.ok((await preview(second)).rows[0].proposals.some(d => d.kind === 'transfer'))
  await imported(second, [accept(2, { kind: 'transfer', counterpart_id: out.id })])
  const r = await report()
  assert.equal(r.totals.confirmed.income_cents, null)
  assert.equal(r.totals.confirmed.flexible_cents, 1200)
  assert.equal(r.categories.find(c => c.category === 'Food')?.actual_cents, 200)
  assert.equal(r.unresolved_sources, 0)
  assert.equal((await edit({ kind: 'classify', source_id: charge.id, decision: { kind: 'unreviewed' } })).status, 400)
  await edit({ kind: 'classify', source_id: out.id, decision: { kind: 'unreviewed' } })
  assert.equal((await report()).unresolved_sources, 2)
})

test('preview is side effect free, conflicting concurrent imports serialize, backups restore provenance, legacy CSV stays independent', async () => {
  const first = file([nrow('-2')])
  const second = file([nrow('-3')])
  const pristine = await readFile(yaml, 'utf8')
  const entries = await readdir(root)
  const [a, b] = await Promise.all([preview(first), preview(second)])
  assert.deepEqual(await readdir(root), entries)
  assert.equal(await readFile(yaml, 'utf8'), pristine)
  const race = await Promise.all([post('/r/statements/apply', { ...first, revision: a.revision, fingerprint: a.fingerprint, choices: [accept(2)] }),
    post('/r/statements/apply', { ...second, revision: b.revision, fingerprint: b.fingerprint, choices: [accept(2)] })])
  assert.deepEqual(race.map(r => r.status).sort(), [200, 409])
  const saved = await state()
  const exported = await (await app.request('/export/database')).text()
  const invalid = parse(exported)
  invalid.review.sources[0].ordinal++
  assert.throws(() => validateDatabase(invalid), /identity/)
  const replace = (body: string) => app.request('/import/database', { method: 'POST', body })
  assert.equal((await replace(stringify(invalid))).status, 400)
  const { backup } = await (await replace(pristine)).json() as { backup: string }
  assert.equal(await readFile(join(root, backup), 'utf8'), exported)
  assert.equal((await replace(exported)).status, 200)
  await bootstrapDatabase()
  assert.deepEqual((await state()).ledger, saved.ledger)
  assert.equal(await readFile(csv, 'utf8'), recorded)
  assert.equal((await post('/r/statements/preview', { ...first, csv: n26 + '\n"unfinished' })).status, 400)
})

test('statement can replace a keyed item exactly once and revert to its earlier manual amount', async () => {
  await edit({ kind: 'item', id: 'keyed', label: 'Ticket', category: 'Travel', bucket: 'flexible', amount_cents: 950, date: month + '-01' })
  const input = file([nrow('-10')])
  await imported(input, [accept(2, { kind: 'manual_item', item_id: 'keyed' })])
  const s = (await state()).ledger.sources[0]
  assert.deepEqual((await report()).actuals.map(p => p.amount_cents), [1000])
  await edit({ kind: 'classify', source_id: s.id, decision: { kind: 'unreviewed' } })
  assert.deepEqual((await report()).actuals.map(p => p.amount_cents), [950])
})

test('plan edit invalidates preview even when ledger is unchanged', async () => {
  const input = file([nrow('-10')])
  const p = await preview(input)
  const apply = (revision: string) => post('/r/statements/apply', { ...input, revision, fingerprint: p.fingerprint, choices: [accept(2)] })
  assert.equal((await send('PATCH', '/b/months/' + month, { costs: [{ id: 'fare', amount_cents: 1500 }] })).status, 200)
  assert.equal((await apply(p.revision)).status, 409)
  const { revision } = await preview(input)
  assert.equal((await send('PATCH', '/b/months/' + month, { income: [{ asset_id: 'pay', amount_cents: 90000 }] })).status, 200)
  assert.equal((await apply(revision)).status, 409)
  assert.equal((await state()).ledger.sources.length, 0)
})

test('two different payloads for one transaction in a file require choosing one', async () => {
  const input = file([trow('same', '-1'), trow('same', '-2')], 'tr')
  const p = await preview(input)
  assert.deepEqual(p.rows.map(r => r.status), ['new', 'conflict'])
  const res = await post('/r/statements/apply', { ...input, revision: p.revision, fingerprint: p.fingerprint,
    choices: [accept(2), { row: 3, action: 'replace' }] })
  assert.equal(res.status, 400)
  assert.equal((await state()).ledger.sources.length, 0)
  await imported(input, [{ row: 2, action: 'skip' }, { row: 3, action: 'replace', decision: { kind: 'expense', category: 'Travel' } }])
  assert.equal((await report()).categories[0].actual_cents, 200)
  assert.equal((await report()).coverage.accounts[0].scope, 'partial')
})

test('earlier credit cannot refund a later debit and signed category variance remains exactly representable', async () => {
  const May = '2024-05'
  const input = file([nrow('-0.02', 'Shop', 'Card', '04'), nrow('0.02', 'Shop', 'Refund', '03'), nrow('0.02', 'Shop', 'Refund').replaceAll('2024-04', May)])
  await imported(input, [accept(2, { kind: 'expense', category: 'Food' }), accept(3), accept(4)])
  const [debit, early, later] = (await state()).ledger.sources
  assert.equal((await edit({ kind: 'classify', source_id: early.id, decision: { kind: 'refund', original_id: debit.id } })).status, 400)
  assert.equal((await edit({ kind: 'classify', source_id: later.id, decision: { kind: 'refund', original_id: debit.id } })).status, 200)
  const bytes = await readFile(yaml, 'utf8')
  const res = await send('PATCH', '/b/months/' + May, { costs: [{ name: 'Food', category_id: 'food', amount_cents: Number.MAX_SAFE_INTEGER }] })
  assert.equal(res.status, 400)
  assert.equal(await readFile(yaml, 'utf8'), bytes)
})

test('completed itemization covers only selected estimates and records a deliberate empty zero', async () => {
  await send('PATCH', '/b/months/' + month, { costs: [{ id: 'due', name: 'Due', category_id: 'travel', amount_cents: 500 }] })
  await edit({ kind: 'occurrence', occurrence_id: pay, plan_month: month, amount_cents: 10000, date: month + '-04' })
  await edit({ kind: 'item', id: 'bill', label: 'Bill', category: 'Subscription', bucket: 'fixed', amount_cents: 1000, date: month + '-04' })
  const close: Change = { kind: 'category', category: 'Travel', month, mode: 'items', total_cents: null, complete: true, covered_occurrence_ids: [occurrence] }
  await edit(close)
  let r = await report()
  assert.equal(r.categories[0].actual_cents, 0)
  assert.equal(r.unresolved_categories, 0)
  assert.equal(r.unresolved_occurrences, 1)
  assert.ok(r.occurrences.find(p => p.id === occurrence)?.covered_by_category)
  assert.equal(r.totals.confirmed.remaining_cents, null)
  await edit({ kind: 'occurrence', occurrence_id: 'cost:due:2024-04', plan_month: month, amount_cents: 500, date: month + '-05' })
  r = await report()
  assert.equal(r.unresolved_occurrences, 0)
  assert.equal(r.totals.confirmed.remaining_cents, 8500)
  await edit({ ...close, complete: false })
  r = await report()
  assert.equal(r.unresolved_categories, 1)
  assert.equal(r.unresolved_occurrences, 1)
  assert.equal(r.totals.confirmed.remaining_cents, null)
})

test('retries of identical manual and category edits preserve independent later records', async () => {
  const initial = await state()
  const item: Change = { kind: 'item', id: 'a', label: 'First', category: 'Travel', bucket: 'flexible', amount_cents: 200, date: month + '-04' }
  await edit(item)
  await edit({ ...item, id: 'b' })
  assert.equal((await edit(item, initial.revision)).status, 200)
  const category: Change = { kind: 'category', month, category: 'Travel', mode: 'total', total_cents: 1000 }
  await edit(category)
  await edit({ ...category, category: 'Food' })
  assert.equal((await edit(category, initial.revision)).status, 200)
})

test('review rows come from the month: income, undated and dated costs, also from a pocket, debt payments', async () => {
  await send('PATCH', '/b/months/' + month, {
    costs: [{ id: 'internet', name: 'Internet', category_id: 'food', amount_cents: 4500, day: 31, pocket: 'Bills', repeat: { every: 3, first: month } }], wealth: [{ asset_id: 'car-loan', amount_cents: 20000, day: 5 }],
  })
  const rows = (await report()).occurrences.map(({ id, bucket, category, amount_cents, date }) => ({ id, bucket, category, amount_cents, date }))
  assert.deepEqual(rows, [
    { id: pay, bucket: 'income', category: 'Work', amount_cents: 80000, date: null },
    { id: occurrence, bucket: 'flexible', category: 'Travel', amount_cents: 1000, date: null },
    { id: 'cost:internet:2024-04', bucket: 'fixed', category: 'Food', amount_cents: 4500, date: '2024-04-30' },
    { id: 'wealth:car-loan:2024-04', bucket: 'fixed', category: 'Loans', amount_cents: 20000, date: '2024-04-05' },
  ])
  assert.deepEqual((await report()).totals.planned, { income_cents: 80000, fixed_cents: 24500, flexible_cents: 1000, remaining_cents: 54500 })
  assert.equal((await edit({ kind: 'occurrence', occurrence_id: 'cost:fare:2024-05', plan_month: '2024-05', amount_cents: 1, date: month + '-02' })).status, 400)
})
