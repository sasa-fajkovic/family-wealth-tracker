import { z } from 'zod'
import { idSchema, monthSchema } from './fields.js'

const frequency = z.enum(['monthly', 'quarterly', 'yearly'])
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
  return month >= anchor && (monthNumber(month) - monthNumber(anchor)) % interval[cadence] === 0
}

const timing = z.object({ month: monthSchema, due: due.optional() }).strict()
  .refine(value => !value.due || value.due.day <= daysInMonth(value.month), {
    path: ['due', 'day'], message: 'Date must exist in the selected month',
  })

const terms = z.object({
  label: z.string().trim().min(1),
  category: z.string().trim().min(1),
  bucket: z.enum(['income', 'fixed', 'flexible']),
  amount_cents: z.int().nonnegative(),
}).strict()
const revision = terms.extend({ effective_from: monthSchema, due: due.optional() })
const adjustment = terms.partial().extend({ month: monthSchema, timing: timing.optional() })
  .refine(value => Object.keys(value).length > 1, 'An occurrence edit needs a change')
const exception = z.union([z.object({ month: monthSchema, skip: z.literal(true) }).strict(), adjustment])

function distinct<T>(rows: T[], key: (row: T) => string) {
  return new Set(rows.map(key)).size === rows.length
}

const rule = z.object({
  id: idSchema,
  frequency,
  revisions: z.array(revision).min(1),
  end_from: monthSchema.optional(),
  exceptions: z.array(exception),
}).strict().superRefine((rule, ctx) => {
  const start = rule.revisions[0]?.effective_from
  if (!start) return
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

const oneOff = terms.extend({ id: idSchema, timing })
export const budgetSchema = z.object({
  rules: z.array(rule).refine(rows => distinct(rows, row => row.id), 'Duplicate rule id'),
  one_offs: z.array(oneOff).refine(rows => distinct(rows, row => row.id), 'Duplicate one-off id'),
}).strict().refine(budget => {
  const extras = new Map<string, number>()
  function addExtra(month: string, amount: number) {
    extras.set(month, (extras.get(month) ?? 0) + amount)
  }
  let recurring = 0
  for (const rule of budget.rules) {
    const maxRevision = rule.revisions.reduce((max, r) => Math.max(max, r.amount_cents), 0)
    let maxOccurrence = maxRevision
    for (const edit of rule.exceptions) {
      if ('skip' in edit) continue
      const amount = edit.amount_cents ?? maxRevision
      if (edit.timing && edit.timing.month !== edit.month) addExtra(edit.timing.month, amount)
      else maxOccurrence = Math.max(maxOccurrence, amount)
    }
    recurring += maxOccurrence
  }
  for (const item of budget.one_offs) addExtra(item.timing.month, item.amount_cents)
  return Number.isSafeInteger(recurring) && [...extras.values()].every(extra => Number.isSafeInteger(recurring + extra))
}, 'Combined maximum monthly plan amounts must fit in safe integer cents')

export type Budget = z.infer<typeof budgetSchema>
export type BudgetTerms = z.infer<typeof terms>
export type BudgetTiming = z.infer<typeof timing>
export const emptyBudget = (): Budget => ({ rules: [], one_offs: [] })
export { rule as ruleSchema, oneOff as oneOffSchema, exception as exceptionSchema, revision as revisionSchema }
