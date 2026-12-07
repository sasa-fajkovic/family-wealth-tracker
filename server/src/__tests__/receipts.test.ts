import { after, beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { stringify } from 'yaml'
import { extractFields, identifyFile } from '../calc/receiptExtraction.js'
import { previewReceipt, receiptMovements } from '../calc/receipts.js'
import { emptyFields, emptyReceipts, type ReceiptFields, type Receipt } from '../models/receipts.js'
import { emptyLedger, type Ledger, type Source } from '../models/review.js'

const root = await mkdtemp(join(tmpdir(), 'wealth-receipts-test-'))
process.env.DATA_FILE = join(root, 'database.yaml')
process.env.DATA_POINTS_FILE = join(root, 'datapoints.csv')
process.env.LOGS_DIR = join(root, 'logs')
const app = new Hono()
app.onError((err, c) => err instanceof HTTPException ? c.json({ error: err.message }, err.status) : c.json({ error: err.message }, err instanceof RangeError ? 400 : 500))
app.route('/r', (await import('../routes/receipts.js')).default)
app.route('/import', (await import('../routes/import.js')).default)
app.route('/export', (await import('../routes/export.js')).default)
const original = Buffer.from('%PDF-1.4\nfictional test without a text layer\n%%EOF')
const fields: ReceiptFields = { merchant: 'Fictional Orchard', date: '2026-03-16', amount_cents: 2400, currency: 'EUR', kind: 'purchase', category: 'Food' }
const ledger: Ledger = { ...emptyLedger(), manual: [{ id: 'fruits', label: 'Fictional Orchard', date: '2026-03-16', amount_cents: 2400, bucket: 'flexible', category: 'Food' }] }
const body = (method: string, value: unknown) => ({ method, body: JSON.stringify(value), headers: { 'content-type': 'application/json' } })
const list = async () => await (await app.request('/r')).json() as { receipts: Receipt[]; revision: string }
async function upload(data: Buffer = original, type = 'application/pdf', name = 'fictional.pdf') {
  const form = new FormData()
  form.set('file', new Blob([new Uint8Array(data)], { type }), name)
  return app.request('/r', { method: 'POST', body: form })
}
beforeEach(async () => {
  await writeFile(process.env.DATA_FILE!, stringify({ categories: [], assets: [], persons: [], review: ledger }))
  await writeFile(process.env.DATA_POINTS_FILE!, 'id,asset_id,year_month,value,notes,created_at,updated_at\n')
})
after(() => rm(root, { recursive: true, force: true }))

test('ambiguous and missing values stay unknown; signed refunds, two currencies and invalid dates require review', () => {
  assert.deepEqual(extractFields('Fictional Orchard\n2026-03-16\nTOTAL EUR 24.00').fields, { ...fields, category: null })
  assert.equal(extractFields('Total EUR 24.00\nRefund policy: returns accepted within 30 days.').fields.kind, 'purchase')
  assert.equal(extractFields('Total      2      18,00 EUR').fields.amount_cents, null)
  assert.equal(extractFields('Total 2 018.00 EUR').fields.amount_cents, null)
  assert.equal(extractFields('Balance due: EUR 18.00').fields.amount_cents, 1800)
  assert.equal(extractFields('Zu zahlen 1\u202f234,56 EUR').fields.amount_cents, 123456)
  assert.equal(extractFields('Credit note\nAmount refunded: EUR 18.00').fields.kind, 'refund')
  const many = extractFields('Merchant: First Orchard\nMerchant: Second Orchard\n2026-02-29\nTOTAL EUR 24.00\nTOTAL USD 26.00').fields
  assert.deepEqual(many, emptyFields())
  assert.equal(extractFields('Grand total EUR -24,00').fields.kind, 'refund')
  assert.equal(extractFields('Total EUR 1.234,56').fields.amount_cents, 123456)
  assert.equal(extractFields('Total KWD 1.234').fields.amount_cents, null)
  const png = Buffer.alloc(33)
  Buffer.from('89504e470d0a1a0a', 'hex').copy(png)
  png.write('IHDR', 12); png.writeUInt32BE(5000, 16); png.writeUInt32BE(5000, 20)
  assert.throws(() => identifyFile(png), /20 megapixels/)
})
test('originals are content-addressed, edits are retry-safe and preserve ledger, missing originals can be restored by identical bytes', async () => {
  const res = await upload()
  assert.equal(res.status, 201)
  const { id } = await res.json() as { id: string }
  const route = '/r/' + id
  const get = await app.request(route + '/original')
  assert.equal(get.headers.get('cache-control'), 'private, no-store')
  assert.deepEqual(Buffer.from(await get.arrayBuffer()), original)
  const input = { revision: (await list()).revision, fields, rule: 'remember', link: { kind: 'manual', id: 'fruits' } }
  assert.equal((await app.request(route, body('PUT', input))).status, 200)
  assert.equal((await app.request(route, body('PUT', input))).status, 200)
  assert.equal((await app.request(route, body('PUT', { ...input, fields: { ...fields, category: 'Other' } }))).status, 409)
  assert.deepEqual(await (await upload()).json(), { id, duplicate: true })
  assert.equal((await list()).receipts[0].fields.category, 'Food')
  const near = Buffer.from('%PDF-1.4\nsecond fictional copy\n%%EOF')
  const second = await (await upload(near)).json() as { id: string }
  const preview = await (await app.request('/r/' + second.id + '/preview', body('POST', { fields }))).json() as ReturnType<typeof previewReceipt>
  assert.equal(preview.near_duplicates[0].id, id)
  assert.equal(preview.category_rule?.category, 'Food')
  assert.equal(preview.movements[0].ref.id, 'fruits')
  assert.equal(preview.movements[0].other_receipt_count, 1)
  assert.equal((await list()).receipts.find(r => r.id === second.id)?.link, null)
  const updated = { ...input, fields: { ...fields, currency: 'USD' }, revision: (await list()).revision }
  assert.equal((await app.request(route, body('PUT', updated))).status, 400)
  const difference = { ...updated, fields: { ...fields, amount_cents: 2500 } }
  assert.equal((await app.request(route, body('PUT', difference))).status, 400)
  assert.equal((await app.request(route, body('PUT', { ...difference, confirm_difference: true }))).status, 200)
  const { readDb } = await import('../storage/index.js')
  assert.deepEqual((await readDb()).review, ledger)
  const path = join(root, 'receipt-originals', id)
  await rm(path)
  await symlink(process.env.DATA_FILE!, path)
  assert.equal((await app.request(route + '/original')).status, 410)
  assert.equal((await upload()).status, 200)
  assert.deepEqual(await readFile(path), original)
  assert.deepEqual((await readDb()).review, ledger)
  const logs = join(root, 'logs')
  for (const log of await readdir(logs)) assert.doesNotMatch(await readFile(join(logs, log), 'utf8'), /Fictional Orchard|fictional\.pdf|second fictional/)
})
test('source payment and refund are distinct, split rows represent a single movement, old manual reference survives a match', () => {
  const entry: Source = { provider: 'n26', owner_id: 'orchard', identity: 'fixture', payload_hash: 'fixture', ordinal: 1, transaction_id: null,
    currency: 'EUR', amount_text: '-24.00', account_name: 'Current', type: 'Card', reference: '', counterparty: 'Fictional Orchard', booked_at: null,
    value_date: null, issue: null, activity: 'cash', id: 'original', amount_cents: -2400, label: 'Fictional Orchard', date: fields.date, account_id: 'orchard-account',
    matches: [], decision: { kind: 'split', parts: [{ amount_cents: 1000, target: { kind: 'manual_item', item_id: 'fruits' } }, { amount_cents: 1400, target: { kind: 'expense', category: 'Gifts' } }] } }
  const refund = { ...entry, id: 'refund', amount_cents: 500, decision: { kind: 'refund', original_id: 'original', part: 0 } } as Source
  const moves = receiptMovements({ ...ledger, sources: [entry, refund] })
  assert.equal(moves.choices.length, 2)
  assert.equal(moves.resolve({ kind: 'statement', id: 'original' })?.amount_cents, 2400)
  assert.equal(moves.resolve({ kind: 'manual', id: 'fruits' })?.amount_cents, 1000)
  assert.equal(moves.resolve({ kind: 'statement', id: 'refund' })?.kind, 'refund')
  const r = { id: 'fictional', link: null } as Receipt
  assert.equal(previewReceipt(r, { ...fields, currency: 'USD' }, emptyReceipts(), ledger).movements.length, 0)
})
test('malformed uploads, content mismatch and oversized uploads leave metadata unchanged', async () => {
  assert.equal((await upload(Buffer.from('not a receipt'))).status, 400)
  assert.equal((await upload(original, 'image/png')).status, 400)
  assert.equal((await upload(Buffer.alloc(8 * 1024 * 1024 + 1))).status, 413)
  assert.equal((await list()).receipts.length, 0)
})

test('Admin YAML reimport keeps receipt revision, confirmed links and original downloads usable', async () => {
  const { id } = await (await upload()).json() as { id: string }
  const route = '/r/' + id
  const edit = { revision: (await list()).revision, fields, rule: 'remember', link: { kind: 'manual', id: 'fruits' } }
  assert.equal((await app.request(route, body('PUT', edit))).status, 200)
  const before = await list()
  const yaml = await (await app.request('/export/database')).text()
  const incoming = { method: 'POST', headers: { 'content-type': 'application/x-yaml' }, body: yaml }
  const forecast = await (await app.request('/import/database?preview=true', incoming)).json() as { counts: Record<string, number> }
  assert.equal(forecast.counts.receipts, 1)
  assert.equal(forecast.counts.receipt_rules, 1)
  assert.equal((await app.request('/import/database', incoming)).status, 200)
  assert.deepEqual(await list(), before)
  const preview = await (await app.request(route + '/preview', body('POST', { fields }))).json() as ReturnType<typeof previewReceipt>
  assert.equal(preview.link_changed, false)
  assert.deepEqual(Buffer.from(await (await app.request(route + '/original')).arrayBuffer()), original)
  assert.equal((await app.request(route, body('PUT', edit))).status, 200)
})
