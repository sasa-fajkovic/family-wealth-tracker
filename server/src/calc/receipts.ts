import { payments } from './ledger.js'
import { merchantKey, movement, type Movement, type MovementRef, type Receipt, type ReceiptBook, type ReceiptFields } from '../models/receipts.js'
import type { Ledger } from '../models/review.js'

export function receiptMovements(ledger: Ledger) {
  const actuals = payments(ledger).filter(p => p.bucket !== 'income')
  const sources = new Map(ledger.sources.map(s => [s.id, s]))
  const manualIds = new Set(ledger.manual.map(m => m.id))
  const statements = new Map<string, Movement>()
  const manuals = new Map<string, Movement>()
  const choices: Movement[] = []
  const manualSources = new Map<string, string>()
  for (const p of actuals) {
    const source = p.source_id ? sources.get(p.source_id) : null
    if (source && !statements.has(source.id)) {
      const row: Movement = {
        ref: { kind: 'statement', id: source.id }, label: source.label, date: p.date, account: source.account_id,
        amount_cents: Math.abs(source.amount_cents!), kind: p.refund_of ? 'refund' : 'purchase',
        category: source.decision.kind === 'split' ? 'Split booking' : p.category,
      }
      statements.set(source.id, row)
      choices.push(row)
    }
    const manualId = p.manual_id ?? p.occurrence_id
    if (manualId && manualIds.has(manualId) && !p.refund_of) {
      const row: Movement = { ref: { kind: 'manual', id: manualId }, label: p.label, date: p.date, account: source?.account_id ?? null,
        amount_cents: p.amount_cents, kind: 'purchase', category: p.category }
      manuals.set(manualId, row)
      if (source) manualSources.set(manualId, source.id)
      if (!source) choices.push(row)
    }
  }
  const bookingKey = (ref: MovementRef) => {
    const source = ref.kind === 'statement' ? ref.id : manualSources.get(ref.id)
    return source ? 'statement:' + source : 'manual:' + ref.id
  }
  return { choices, bookingKey, resolve: (ref: MovementRef) => (ref.kind === 'manual' ? manuals : statements).get(ref.id) ?? null }
}

const daysApart = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86400000
function evidence(fields: ReceiptFields, other: { merchant: string | null; date: string | null; amount_cents: number | null; currency: string | null }) {
  const reasons = []
  if (fields.amount_cents !== null && fields.amount_cents === other.amount_cents && fields.currency && fields.currency === other.currency) reasons.push('Same amount and currency')
  if (fields.date && other.date && daysApart(fields.date, other.date) <= 7) reasons.push(fields.date === other.date ? 'Same date' : 'Dates within seven days')
  if (fields.merchant && other.merchant) {
    const a = merchantKey(fields.merchant), b = merchantKey(other.merchant)
    if (a === b || (Math.min(a.length, b.length) >= 4 && (a.includes(b) || b.includes(a)))) reasons.push('Merchant text matches')
  }
  return reasons
}
export function previewReceipt(receipt: Receipt, fields: ReceiptFields, book: ReceiptBook, ledger: Ledger, search = '') {
  const payments = receiptMovements(ledger)
  const attached = new Map<string, number>()
  for (const other of book.items) {
    if (other.id === receipt.id || !other.link) continue
    const key = payments.bookingKey(other.link.ref)
    attached.set(key, (attached.get(key) ?? 0) + 1)
  }
  const term = merchantKey(search)
  const movements = fields.currency !== 'EUR' || fields.kind === 'unknown' || fields.amount_cents === null ? [] : payments.choices
    .filter(p => fields.kind === p.kind)
    .map(p => ({ ...p, other_receipt_count: attached.get(payments.bookingKey(p.ref)) ?? 0, reasons: evidence(fields, { ...p, merchant: p.label, currency: 'EUR' }) }))
    .filter(p => term ? merchantKey([p.label, p.date, p.category, p.account].join(' ')).includes(term) : p.reasons.length)
    .sort((a, b) => b.reasons.length - a.reasons.length || b.date.localeCompare(a.date) || a.ref.id.localeCompare(b.ref.id)).slice(0, 40)
  const near_duplicates = book.items.filter(r => r.id !== receipt.id && fields.kind === r.fields.kind)
    .map(r => ({ id: r.id, label: r.fields.merchant ?? r.filename, date: r.fields.date, reasons: evidence(fields, r.fields) }))
    .filter(r => r.reasons.length >= 2 && r.reasons.includes('Same amount and currency')).slice(0, 20)
  const category_rule = fields.merchant ? book.rules.find(r => merchantKey(r.merchant) === merchantKey(fields.merchant!)) ?? null : null
  const linked_current = receipt.link ? payments.resolve(receipt.link.ref) : null
  const link_changed = !!receipt.link && (!linked_current || JSON.stringify(movement.parse(receipt.link)) !== JSON.stringify(movement.parse(linked_current)))
  return { movements, near_duplicates, category_rule, linked_current, link_changed }
}
