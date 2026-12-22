import { z } from 'zod'
import { displayName, iconSchema as icon, idSchema, monthSchema } from './fields.js'
import { categoryIconKey } from '../shared/budgetIcons.js'

const frequency = z.enum(['weekly', 'monthly', 'quarterly', 'yearly'])
const interval = { monthly: 1, quarterly: 3, yearly: 12 }
const due = z.object({
  day: z.int().min(1).max(31),
  confidence: z.enum(['known', 'estimated']),
}).strict()

export function daysInMonth(month: string) {
  const [year, number] = month.split('-').map(Number)
  if (number === 2) return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0) ? 29 : 28
  return [4, 6, 9, 11].includes(number) ? 30 : 31
}

function monthNumber(month: string) {
  const [year, number] = month.split('-').map(Number)
  return year * 12 + number
}

export function isScheduled(anchor: string, cadence: z.infer<typeof frequency>, month: string) {
  return month >= anchor && (cadence === 'weekly' || (monthNumber(month) - monthNumber(anchor)) % interval[cadence] === 0)
}

const timing = z.object({ month: monthSchema, due: due.optional() }).strict()
  .refine(value => !value.due || value.due.day <= daysInMonth(value.month), {
    path: ['due', 'day'], message: 'Date must exist in the selected month',
  })

const terms = z.object({
  property_id: idSchema.nullable().optional(),
  label: displayName,
  category: displayName,
  bucket: z.enum(['income', 'fixed', 'flexible']),
  amount_cents: z.int().nonnegative(),
}).strict()
const revision = terms.extend({ effective_from: monthSchema, due: due.optional() })
const skip = z.object({ month: monthSchema, skip: z.literal(true) }).strict()
const adjustment = terms.partial().extend({ month: monthSchema, timing: timing.optional(), active: z.literal(true).optional() })
  .refine(value => Object.keys(value).length > 1, 'An occurrence edit needs a change')
const exception = z.union([skip, adjustment])

function distinct<T>(rows: T[], key: (row: T) => string) {
  return new Set(rows.map(key)).size === rows.length
}

const rule = z.object({
  id: idSchema,
  expense_id: idSchema.optional(),
  asset_id: idSchema.optional(),
  icon: icon.optional(),
  frequency,
  first_date: z.iso.date().optional(),
  pauses: z.array(z.object({ from: monthSchema, until: monthSchema }).strict()).optional(),
  revisions: z.array(revision).min(1),
  end_from: monthSchema.optional(),
  exceptions: z.array(exception),
}).strict().superRefine((rule, ctx) => {
  const start = rule.revisions[0]?.effective_from
  if (!start) return
  if (rule.asset_id) {
    const income = rule.revisions[0].bucket === 'income'
    const changedKind = [...rule.revisions, ...rule.exceptions].some(r => 'bucket' in r && r.bucket && (r.bucket === 'income') !== income)
    if (changedKind || rule.frequency !== 'monthly' || rule.exceptions.some(e => 'timing' in e && e.timing && e.timing.month !== e.month)) {
      ctx.addIssue({ code: 'custom', path: ['asset_id'], message: 'A linked item must stay in the same section and run once in its scheduled month.' })
    }
  }
  if (rule.pauses?.some((p, i, periods) => p.from < start || p.until <= p.from || (i > 0 && periods[i - 1].until >= p.from))) {
    ctx.addIssue({ code: 'custom', path: ['pauses'], message: 'Rule pauses must follow the start month and have an active month between them' })
  }
  if (rule.frequency === 'weekly') {
    if (rule.first_date?.slice(0, 7) !== start) {
      ctx.addIssue({ code: 'custom', path: ['first_date'], message: 'Choose a first weekly payment date in the starting month' })
    }
    if (rule.revisions.some(r => r.due) || rule.exceptions.some(e => 'timing' in e && e.timing)) {
      ctx.addIssue({ code: 'custom', message: 'Weekly dates follow the weekday of the first payment' })
    }
  } else if (rule.first_date) {
    ctx.addIssue({ code: 'custom', path: ['first_date'], message: 'Only weekly rules use a first payment date' })
  }
  if (rule.revisions.some((r, i) => i > 0 && r.effective_from <= rule.revisions[i - 1].effective_from)) {
    ctx.addIssue({ code: 'custom', path: ['revisions'], message: 'Revisions must have increasing effective months' })
  }
  if (rule.end_from && rule.end_from < start) {
    ctx.addIssue({ code: 'custom', path: ['end_from'], message: 'End month precedes rule start' })
  }
  if (!distinct(rule.exceptions, e => e.month)) {
    ctx.addIssue({ code: 'custom', path: ['exceptions'], message: 'Duplicate exception for scheduled month' })
  }
  rule.exceptions.forEach((e, i) => {
    if (!isScheduled(start, rule.frequency, e.month)) {
      ctx.addIssue({ code: 'custom', path: ['exceptions', i, 'month'], message: 'No scheduled occurrence in this month' })
    }
  })
})

const oneOff = terms.extend({ expense_id: idSchema.optional(), id: idSchema, timing, icon: icon.optional() })
const target = z.object({ month: monthSchema, amount_cents: z.int().nonnegative() }).strict()
const archive = z.object({ from: monthSchema, until: monthSchema.optional() }).strict()
  .refine(period => !period.until || period.until > period.from, 'Restore month must follow archive month')
const movement = z.object({
  id: idSchema,
  date: z.iso.date(),
  amount_cents: z.int().refine(value => value !== 0, 'Enter a nonzero movement'),
  note: z.string().trim(),
}).strict()
const pocket = z.object({
  id: idSchema,
  name: displayName,
  targets: z.array(target).min(1),
  overrides: z.array(z.union([skip, target.extend({ active: z.literal(true).optional() })])),
  movements: z.array(movement),
  archives: z.array(archive).optional(),
}).strict().refine(p => p.targets.every((t, i) => !i || t.month > p.targets[i - 1].month),
  'Pocket targets must have increasing months')
  .refine(p => !p.archives || p.archives.every((period, i, periods) => {
    const previousEnd = periods[i - 1]?.until
    return period.from >= p.targets[0]?.month && (!i || (previousEnd && previousEnd < period.from))
  }), 'Pocket archives must start on or after the first target and have an active month between them')
  .refine(p => distinct(p.overrides, t => t.month) && distinct(p.movements, m => m.id), 'Duplicate override or movement')
  .refine(p => [...p.overrides.map(t => t.month), ...p.movements.map(m => m.date.slice(0, 7))]
    .every(month => month >= p.targets[0]?.month), 'Pocket activity precedes its start')
  .refine(p => Number.isSafeInteger(p.movements.reduce((sum, m) => sum + Math.abs(m.amount_cents), 0)),
    'Pocket movements must fit in safe integer cents')

const categories = z.array(z.object({
  name: terms.shape.category, effective_from: monthSchema, end_from: monthSchema.optional(),
}).strict()).refine(rows => {
  const last = new Map<string, string>()
  for (const row of [...rows].sort((a, b) => a.effective_from.localeCompare(b.effective_from))) {
    const key = row.name.toLowerCase()
    if (row.end_from && row.end_from <= row.effective_from) return false
    if ((last.get(key) ?? '') > row.effective_from) return false
    last.set(key, row.end_from ?? '9999-13')
  }
  return true
}, 'Each category needs a valid period and a unique name within each month')

const categoryIcons = z.array(z.object({
  section: z.enum(['income', 'costs']), name: terms.shape.category, icon,
}).strict()).refine(rows => distinct(rows, row => categoryIconKey(row.section, row.name)), 'Duplicate category icon')

const monthOrigin = z.discriminatedUnion('kind', [
  z.object({ kind: z.enum(['import', 'estimate']), detail: z.string().trim().min(1).max(400) }).strict(),
  z.object({ kind: z.literal('copy'), from: monthSchema, carry: z.boolean() }).strict(),
])

const origins = z.record(monthSchema, monthOrigin).refine(rows =>
  Object.entries(rows).every(([month, origin]) => origin.kind !== 'copy' || origin.from < month),
'Copies must refer to an earlier month')

const budgetFields = z.object({
  origins: origins.optional(),
  category_icons: categoryIcons.optional(),
  cost_categories: categories.optional(),
  income_categories: categories.optional(),
  pockets: z.array(pocket).refine(rows => distinct(rows, p => p.id) && distinct(rows, p => p.name.toLowerCase()),
    'Each pocket needs a unique id and name').optional(),
  rules: z.array(rule).refine(rows => distinct(rows, row => row.id), 'Duplicate rule id'),
  one_offs: z.array(oneOff).refine(rows => distinct(rows, row => row.id), 'Duplicate one-off id'),
}).strict()

export function safeBudgetAmounts(budget: z.infer<typeof budgetFields>, receipts?: ReadonlyMap<string, number>) {
  const extras = new Map<string, number>()
  function addExtra(month: string, amount: number) {
    extras.set(month, (extras.get(month) ?? 0) + amount)
  }
  let recurring = 0
  for (const p of budget.pockets ?? []) {
    recurring += [...p.targets, ...p.overrides].reduce((max, t) => 'skip' in t ? max : Math.max(max, t.amount_cents), 0)
  }
  for (const rule of budget.rules) {
    const maxRevision = rule.revisions.reduce((max, r) => Math.max(max, r.amount_cents), 0)
    let maxOccurrence = rule.asset_id ? Math.max(maxRevision, receipts?.get(rule.asset_id) ?? 0) : maxRevision
    for (const edit of rule.exceptions) {
      if ('skip' in edit) continue
      const amount = edit.amount_cents ?? maxRevision
      if (edit.timing && edit.timing.month !== edit.month) addExtra(edit.timing.month, amount)
      else maxOccurrence = Math.max(maxOccurrence, amount)
    }
    recurring += maxOccurrence * (rule.frequency === 'weekly' ? 5 : 1)
  }
  for (const item of budget.one_offs) addExtra(item.timing.month, item.amount_cents)
  return Number.isSafeInteger(recurring) && [...extras.values()].every(extra => Number.isSafeInteger(recurring + extra))
}

export const budgetSchema = budgetFields.refine(budget => safeBudgetAmounts(budget), 'Combined maximum monthly plan amounts must fit in safe integer cents')

export type Budget = z.infer<typeof budgetSchema>
export type BudgetTerms = z.infer<typeof terms>
export type BudgetTiming = z.infer<typeof timing>
export const emptyBudget = (): Budget => ({ rules: [], one_offs: [] })
export { rule as ruleSchema, oneOff as oneOffSchema, exception as exceptionSchema, revision as revisionSchema }
