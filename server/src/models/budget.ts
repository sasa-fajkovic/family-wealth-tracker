import { z } from 'zod'
import type { Budget, CostChange, CostLine, MonthEntries, MovementInput, MoveFrom, MoveTo, Repeats } from '../../../contracts/budget.js'
import { colorSchema, displayName, iconSchema, idSchema, monthSchema } from './fields.js'

export type { Budget, MonthEntries, Movement, Pocket } from '../../../contracts/budget.js'

export function daysInMonth(month: string) {
  const [year, number] = month.split('-').map(Number)
  if (number === 2) return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0) ? 29 : 28
  return [4, 6, 9, 11].includes(number) ? 30 : 31
}

export const centsSchema = z.int().nonnegative()
export const daySchema = z.int().min(1).max(31)
export const dateSchema = z.iso.date()
export const paymentSchema = z.enum(['direct-debit', 'manual'])

function distinct<T>(rows: T[], key: (row: T) => string) {
  return new Set(rows.map(key)).size === rows.length
}

export function costsOf({ costs, skipped = [] }: Pick<MonthEntries, 'costs' | 'skipped'>) {
  return [...costs, ...skipped]
}

export function costLines(budget?: Budget) {
  return [...Object.values(budget?.months ?? {}).flatMap(costsOf), ...budget?.repeats?.costs ?? []]
}

export function distinctCosts(lines: CostLine[]) {
  return [...new Map(lines.map(({ id, name }) => [id, { id, name }])).values()]
}

const noteSchema = z.string().optional()
const costLine = z.object({
  id: idSchema, name: displayName, category_id: idSchema, amount_cents: centsSchema,
  day: daySchema.optional(), icon: iconSchema.optional(), person_id: idSchema.optional(), property_id: idSchema.optional(), payment: paymentSchema.optional(),
  every: z.literal([0, 2, 3, 6, 12, 24]).optional(), pocket_id: idSchema.optional(),
}).strict()
const repeats = z.object({
  costs: z.array(costLine.extend({ every: z.literal([2, 3, 6, 12, 24]), first: monthSchema, since: monthSchema.optional() }))
    .refine(rows => distinct(rows, row => row.id), 'Duplicate repeating cost'),
  income: z.array(z.object({
    asset_id: idSchema, every: z.literal([0, 2, 3, 6, 12, 24]), first: monthSchema.optional(), since: monthSchema.optional(),
    amount_cents: centsSchema.optional(), day: daySchema.optional(),
  }).strict().refine(row => !row.every || (row.first && row.amount_cents !== undefined), 'Repeating income needs a first month and an amount'))
    .refine(rows => distinct(rows, row => row.asset_id), 'Duplicate repeating income'),
}).strict() satisfies z.ZodType<Repeats>
const costChange = z.object({ id: idSchema, from: monthSchema, amount_cents: centsSchema.nullable() }).strict() satisfies z.ZodType<CostChange>
const entries = z.object({
  copied_from: monthSchema.optional(),
  costs: z.array(costLine.extend({ note: noteSchema })),
  skipped: z.array(costLine.extend({ note: noteSchema })).optional(),
  pockets: z.array(z.object({ pocket_id: idSchema, amount_cents: centsSchema, day: daySchema.optional(), note: noteSchema }).strict())
    .refine(rows => distinct(rows, row => row.pocket_id), 'Use one line per pocket in a month'),
  wealth: z.array(z.object({ asset_id: idSchema, amount_cents: centsSchema, day: daySchema.optional(), note: noteSchema }).strict())
    .refine(rows => distinct(rows, row => row.asset_id), 'Use one line per asset or debt in a month'),
  income_days: z.record(idSchema, daySchema).optional(),
  income_notes: z.record(idSchema, z.string()).optional(),
}).strict().refine(month => distinct(costsOf(month), row => row.id), { path: ['costs'], message: 'Each cost needs its own id in a month' }) satisfies z.ZodType<MonthEntries>

const pocket = z.object({
  id: idSchema, name: displayName, description: z.string().optional(), icon: iconSchema.optional(), icon_color: colorSchema.optional(), person_id: idSchema.optional(),
  pays_bills: z.literal(true).optional(), open_from: monthSchema, closed_at: monthSchema.optional(),
}).strict().refine(({ open_from, closed_at }) => !closed_at || open_from <= closed_at, { path: ['closed_at'], message: '"Closed at" cannot be before "Open from".' })

const movementFields = {
  date: dateSchema,
  from: z.discriminatedUnion('kind', [
    z.object({ kind: z.enum(['available', 'existing']) }).strict(),
    z.object({ kind: z.enum(['pocket', 'wealth']), id: idSchema }).strict(),
  ]) satisfies z.ZodType<MoveFrom>,
  to: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('available') }).strict(),
    z.object({ kind: z.literal('pocket'), id: idSchema }).strict(),
    z.object({ kind: z.literal('wealth'), id: idSchema.optional() }).strict(),
    z.object({ kind: z.literal('spent'), category_id: idSchema.optional() }).strict(),
  ]) satisfies z.ZodType<MoveTo>,
  amount_cents: z.int().positive(),
}

function changesPlace({ from, to }: Pick<MovementInput, 'from' | 'to'>) {
  return from.kind !== to.kind || ('id' in from && 'id' in to && from.id !== to.id)
}
const samePlace = 'Choose two different places for this move'

export const movementInput = z.object({ ...movementFields, note: z.string().trim().default('') }).strict()
  .refine(changesPlace, samePlace)
const movement = z.object({ id: idSchema, ...movementFields, note: z.string(), booked_at: z.iso.datetime().optional() }).strict().refine(changesPlace, samePlace)

export function plannedCents({ costs, pockets, wealth }: Pick<MonthEntries, 'costs' | 'pockets' | 'wealth'>) {
  return [...costs, ...pockets, ...wealth].reduce((sum, line) => sum + line.amount_cents, 0)
}

export const budgetSchema = z.object({
  version: z.literal(2),
  months: z.record(monthSchema, entries),
  pockets: z.array(pocket).refine(rows => distinct(rows, p => p.id) && distinct(rows, p => p.name.toLowerCase()),
    'Each pocket needs a unique id and name'),
  movements: z.array(movement).refine(rows => distinct(rows, m => m.id), 'Duplicate move id'),
  repeats: repeats.optional(),
  changes: z.array(costChange).refine(rows => distinct(rows, row => row.id + ':' + row.from), 'Use one change per cost and month').optional(),
}).strict().refine(({ months, movements, repeats: { costs, income } = { costs: [], income: [] }, changes = [] }) =>
  Object.values(months).reduce((sum, month) => sum + plannedCents(month), 0)
    + [...movements, ...costs, ...income, ...changes].reduce((sum, { amount_cents }) => sum + (amount_cents ?? 0), 0) < 2 ** 52,
'Combined budget amounts must fit in exact cents') satisfies z.ZodType<Budget>

export const emptyBudget = (): Budget => ({ version: 2, months: {}, pockets: [], movements: [] })
