import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { bodyLimit } from 'hono/body-limit'
import { zValidator } from '@hono/zod-validator'
import { z } from 'zod'
import { emptyLedger, hash, ledgerSchema } from '../models/review.js'
import { editReceipt, emptyReceipts, maxReceiptBytes, merchantKey, receiptFields, receiptsSchema, type Receipt } from '../models/receipts.js'
import { extractReceipt, identifyFile } from '../calc/receiptExtraction.js'
import { previewReceipt, receiptMovements } from '../calc/receipts.js'
import { mutateDb, readDb } from '../storage/index.js'
import { getOriginal, receiptHash, storeOriginal } from '../storage/receiptOriginals.js'
import { encodeDatabase } from '../storage/yaml.js'
import { digest } from '../util/digest.js'
import { zodErrorHook as hook } from '../util/zodHook.js'
import type { Database } from '../models/index.js'

const router = new Hono()
const param = zValidator('param', z.object({ id: hash }), hook)
const preview = z.object({ fields: receiptFields, search: z.string().max(160).optional() }).strict()
const stale = () => new HTTPException(409, { message: 'Receipts or payments changed. Reload this receipt before saving.' })
const state = (db: Database) => {
  const book = receiptsSchema.parse(db.receipts ?? emptyReceipts())
  return { receipts: book.items, rules: book.rules, revision: digest([book, ledgerSchema.parse(db.review ?? emptyLedger())]) }
}
function findReceipt(db: Database, id: string) {
  const r = db.receipts?.items.find(r => r.id === id)
  if (!r) throw new HTTPException(404, { message: 'Receipt not found' })
  return r
}
router.use('*', async (c, next) => {
  c.header('Cache-Control', 'private, no-store')
  c.header('X-Content-Type-Options', 'nosniff')
  if (c.req.method !== 'GET' && c.req.header('sec-fetch-site') === 'cross-site') return c.json({ error: 'Use the local app to edit receipts' }, 403)
  await next()
})
router.get('/', async c => c.json(state(await readDb())))
let extracting = false
router.post('/', async (c, next) => {
  if (extracting) return c.json({ error: 'Another receipt is processing. Try again shortly.' }, 429)
  extracting = true
  try { await next() } finally { extracting = false }
}, bodyLimit({ maxSize: maxReceiptBytes + 65536, onError: c => c.json({ error: 'Receipt exceeds 8 MiB' }, 413) }), async c => {
  if (!c.req.header('content-type')?.toLowerCase().startsWith('multipart/form-data')) throw new RangeError('Upload a multipart receipt file')
  const form = await c.req.formData().catch(() => { throw new RangeError('Invalid receipt upload') })
  const file = form.get('file')
  if (!(file instanceof File) || !file.size) throw new RangeError('Choose a receipt file')
  if (file.size > maxReceiptBytes) throw new HTTPException(413, { message: 'Receipt exceeds 8 MiB' })
  const data = Buffer.from(await file.arrayBuffer())
  const media = identifyFile(data)
  if (file.type && file.type !== 'application/octet-stream' && file.type !== media) throw new RangeError('File type and receipt contents disagree')
  const id = receiptHash(data)
  const current = await readDb()
  if (current.receipts?.items.some(r => r.id === id)) {
    await storeOriginal(id, data)
    return c.json({ id, duplicate: true })
  }
  const extraction = await extractReceipt(data, media)
  const name = file.name.split(/[\\/]/).pop()?.replace(/[^\p{L}\p{N} ._()-]/gu, '_').slice(0, 160).trim() || 'Receipt'
  const receipt: Receipt = { id, filename: name, created_at: new Date().toISOString(), bytes: data.length, media_type: media,
    fields: extraction.fields, reviewed: false, extraction, link: null }
  const pending = current.receipts ?? emptyReceipts()
  encodeDatabase({ ...current, receipts: { ...pending, items: [receipt, ...pending.items] } })
  await storeOriginal(id, data)
  let duplicate = false
  await mutateDb(db => {
    const book = db.receipts ?? emptyReceipts()
    duplicate = book.items.some(r => r.id === id)
    if (!duplicate) return { ...db, receipts: { ...book, items: [receipt, ...book.items] } }
  }, { action: 'receipt.intake', meta: { bytes: data.length } })
  return c.json({ id, duplicate }, duplicate ? 200 : 201)
})
router.use('/:id/*', bodyLimit({ maxSize: 16384, onError: c => c.json({ error: 'Receipt review request is too large' }, 413) }))
router.get('/:id/original', param, async c => {
  const r = findReceipt(await readDb(), c.req.valid('param').id)
  const data = await getOriginal(r.id, r.bytes)
  c.header('Content-Type', r.media_type)
  c.header('Content-Disposition', 'attachment; filename="receipt-' + r.id.slice(0, 12) + '.' + ({ 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png' })[r.media_type] + '"')
  return c.body(new Uint8Array(data))
})
router.post('/:id/preview', param, zValidator('json', preview, hook), async c => {
  const db = await readDb()
  const r = findReceipt(db, c.req.valid('param').id)
  const { fields, search } = c.req.valid('json')
  return c.json(previewReceipt(r, fields, db.receipts!, db.review ?? emptyLedger(), search))
})
router.put('/:id', bodyLimit({ maxSize: 16384, onError: c => c.json({ error: 'Receipt review request is too large' }, 413) }), param, zValidator('json', editReceipt, hook), async c => {
  const input = c.req.valid('json')
  const id = c.req.valid('param').id
  let result!: ReturnType<typeof state>
  await mutateDb(db => {
    const r = findReceipt(db, id)
    const current = state(db)
    const { merchant, category, currency, kind, amount_cents } = input.fields
    const movements = receiptMovements(db.review ?? emptyLedger())
    const link = input.link ? movements.resolve(input.link) : null
    if (input.link && (!link || currency !== 'EUR' || kind !== link.kind || amount_cents === null || (amount_cents !== link.amount_cents && !input.confirm_difference))) {
      if (current.revision !== input.revision) throw stale()
      throw new RangeError('Choose a confirmed payment of the same kind in EUR and confirm any amount difference')
    }
    const book = db.receipts!
    let rules = book.rules
    if (input.rule !== 'keep') {
      if (!merchant || (input.rule === 'remember' && !category)) throw new RangeError('A merchant and category are required to save a rule')
      const index = rules.findIndex(rule => merchantKey(rule.merchant) === merchantKey(merchant))
      if (input.rule === 'forget') rules = rules.filter((_, i) => i !== index)
      else if (index < 0) rules = [...rules, { merchant, category: category! }]
      else rules = rules.map((rule, i) => i === index ? { merchant, category: category! } : rule)
    }
    const items = book.items.map(item => item.id === r.id ? { ...item, fields: input.fields, reviewed: true, link } : item)
    const next = { ...db, receipts: { items, rules } }
    result = state(next)
    if (result.revision === current.revision) return
    if (input.revision !== current.revision) throw stale()
    return next
  }, { action: 'receipt.review' })
  return c.json(result)
})
export default router
