import { z } from 'zod'
import { date, hash } from './review.js'

export const maxReceiptBytes = 8 * 1024 * 1024
export const mediaType = z.enum(['application/pdf', 'image/jpeg', 'image/png'])
const field = z.string().trim().min(1).max(160).nullable()
export const receiptFields = z.object({
  merchant: field, date: date.nullable(), amount_cents: z.int().nonnegative().nullable(),
  currency: z.string().regex(/^[A-Z]{3}$/).nullable(), kind: z.enum(['purchase', 'refund', 'unknown']), category: field,
}).strict()
export const movementRef = z.object({ kind: z.enum(['statement', 'manual']), id: z.string().min(1).max(240) }).strict()
export const movement = z.object({
  ref: movementRef, label: z.string().min(1), date, amount_cents: z.int().nonnegative(),
  kind: z.enum(['purchase', 'refund']), account: z.string().nullable(), category: z.string(),
}).strict()
const extraction = z.object({
  method: z.enum(['pdf-text', 'image-ocr', 'pdf-ocr', 'manual']), fields: receiptFields,
  excerpt: z.string().max(2500), notes: z.array(z.string().max(240)).max(12),
}).strict()
const receipt = z.object({
  id: hash, media_type: mediaType, bytes: z.int().positive().max(maxReceiptBytes), filename: z.string().min(1).max(160),
  created_at: z.iso.datetime(), extraction, fields: receiptFields, reviewed: z.boolean(), link: movement.nullable(),
}).strict()
const rule = z.object({ merchant: z.string().min(1).max(160), category: z.string().min(1).max(160) }).strict()
export function merchantKey(value: string) { return value.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ') }
export const receiptsSchema = z.object({
  items: z.array(receipt).refine(a => new Set(a.map(r => r.id)).size === a.length, 'Duplicate receipt digest'),
  rules: z.array(rule).refine(a => new Set(a.map(r => merchantKey(r.merchant))).size === a.length, 'Duplicate merchant rule'),
}).strict()
export const editReceipt = z.object({
  revision: hash, fields: receiptFields, link: movementRef.nullable(), confirm_difference: z.boolean().optional(),
  rule: z.enum(['keep', 'remember', 'forget']),
}).strict()
export type ReceiptFields = z.infer<typeof receiptFields>
export type Receipt = z.infer<typeof receipt>
export type ReceiptBook = z.infer<typeof receiptsSchema>
export type Movement = z.infer<typeof movement>
export type MovementRef = z.infer<typeof movementRef>
export const emptyReceipts = (): ReceiptBook => ({ items: [], rules: [] })
export const emptyFields = (): ReceiptFields => ({ merchant: null, date: null, amount_cents: null, currency: null, kind: 'unknown', category: null })
