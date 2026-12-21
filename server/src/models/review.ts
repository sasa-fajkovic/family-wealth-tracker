import { z } from 'zod'
import { daysInMonth } from './budget.js'
import { idSchema, monthSchema } from './fields.js'

export const nonempty = z.string().trim().min(1)
export const hash = z.string().regex(/^[0-9a-f]{64}$/)
export const date = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/)
  .refine(value => Number(value.slice(8)) <= daysInMonth(value.slice(0, 7)), 'Invalid civil date')
const cents = z.int().nonnegative()
const bucket = z.enum(['income', 'fixed', 'flexible'])
const occurrenceId = z.string().regex(/^(?:one-off:[a-z0-9][a-z0-9-]*|rule:[a-z0-9][a-z0-9-]*:\d{4}-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\d|3[01]))?)$/)
const match = z.object({ kind: z.literal('occurrence'), occurrence_id: occurrenceId, plan_month: monthSchema }).strict()
const expense = z.object({ kind: z.literal('expense'), category: nonempty, bucket: z.enum(['fixed', 'flexible']).optional() }).strict()
const income = z.object({ kind: z.literal('income'), category: nonempty }).strict()
const manualItem = z.object({ kind: z.literal('manual_item'), item_id: idSchema }).strict()
const target = z.discriminatedUnion('kind', [match, manualItem, expense, income])
export const decisionSchema = z.discriminatedUnion('kind', [
  match, manualItem, expense, income,
  z.object({ kind: z.literal('split'), parts: z.array(z.object({ amount_cents: z.int().positive(), target }).strict()).min(2) }).strict(),
  z.object({ kind: z.literal('unreviewed') }).strict(), z.object({ kind: z.literal('excluded') }).strict(),
  z.object({ kind: z.literal('transfer'), counterpart_id: hash }).strict(),
  z.object({ kind: z.literal('refund'), original_id: hash, part: z.int().nonnegative().optional() }).strict(),
])
const confirmed = z.object({
  occurrence_id: occurrenceId, plan_month: monthSchema, label: nonempty, category: nonempty, bucket,
}).strict()
const manual = z.object({
  id: nonempty, label: nonempty, category: nonempty, bucket, amount_cents: cents, date,
  occurrence_id: occurrenceId.optional(), plan_month: monthSchema.optional(),
}).strict().refine(m => m.occurrence_id ? m.id === m.occurrence_id && !!m.plan_month : idSchema.safeParse(m.id).success && !m.plan_month, 'Invalid manual payment identity')
const categoryTotal = z.object({
  month: monthSchema, category: nonempty, mode: z.enum(['items', 'total']), total_cents: cents.nullable(), approximate: z.boolean().optional(),
  complete: z.boolean().optional(), covered_occurrence_ids: z.array(occurrenceId).refine(ids => new Set(ids).size === ids.length, 'Duplicate covered occurrence').optional(),
}).strict().refine(value => value.mode !== 'total' || value.total_cents !== null, 'Enter a total for total mode')
const account = z.object({ provider: z.enum(['n26', 'tr']), account_id: idSchema, owner_id: idSchema }).strict()
export const upload = account.extend({ csv: z.string().min(1) })
export const choice = z.object({
  row: z.int().positive(), action: z.enum(['accept', 'skip', 'replace', 'additional']), decision: decisionSchema.optional(),
}).strict()
export const apply = upload.extend({ revision: hash, fingerprint: hash, choices: z.array(choice) })
export const sourceSchema = account.extend({
  id: hash, identity: hash, payload_hash: hash, ordinal: z.int().positive(), transaction_id: nonempty.nullable(),
  date: date.nullable(), amount_cents: z.int().nullable(), label: nonempty, currency: z.string(), amount_text: z.string(), account_name: z.string(), type: z.string(),
  reference: z.string(), counterparty: z.string(), booked_at: z.string().nullable(), value_date: date.nullable(),
  issue: nonempty.nullable(), activity: z.enum(['cash', 'investment', 'funding', 'refund', 'unknown']),
  decision: decisionSchema, matches: z.array(confirmed),
})
const batch = account.extend({ id: hash, choices_hash: hash, row_count: z.int().nonnegative(), rows: z.array(z.object({ row: z.int().positive(), source_id: hash, payload_hash: hash }).strict()) })
export const ledgerSchema = z.object({
  manual: z.array(manual), categories: z.array(categoryTotal), sources: z.array(sourceSchema), imports: z.array(batch),
}).strict()
export const changeSchema = z.discriminatedUnion('kind', [
  match.extend({ date, amount_cents: cents }),
  z.object({ kind: z.literal('undo_occurrence'), occurrence_id: occurrenceId }).strict(),
  z.object({ kind: z.literal('item'), id: idSchema, date, label: nonempty, category: nonempty, bucket, amount_cents: cents }).strict(),
  z.object({ kind: z.literal('undo_item'), id: idSchema }).strict(),
  z.object({ kind: z.literal('category'), ...categoryTotal.shape }).strict(),
  z.object({ kind: z.literal('classify'), source_id: hash, decision: decisionSchema }).strict(),
])
export type Source = z.infer<typeof sourceSchema>
export type Ledger = z.infer<typeof ledgerSchema>
export type Match = z.infer<typeof confirmed>
export type Target = z.infer<typeof target>
export type Decision = z.infer<typeof decisionSchema>
export type Change = z.infer<typeof changeSchema>
export type Upload = z.infer<typeof upload>
export type Apply = z.infer<typeof apply>
export const emptyLedger = (): Ledger => ({ manual: [], categories: [], sources: [], imports: [] })
