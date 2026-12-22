import { isValidIBAN } from 'ibantools'
import { z } from 'zod'
import { itemRoles, properties, roleOptions } from '../shared/itemRoles.js'
import { adjacentMonth } from '../calc/utils.js'
import { ObservationIndex } from '../calc/observations.js'
import { hasRecordedClosingZero } from '../calc/closure.js'
import type { Database, DataPoint } from './index.js'
import { balanceValue, colorSchema, displayName, growthSchema, iconSchema, monthSchema, idSchema as id } from './fields.js'
import { validateReviewVariances } from '../calc/monthReview.js'
import { validateLedger } from '../calc/ledger.js'
import { planningSchema, validatePlanningOwners } from './planning.js'
import { ledgerSchema } from './review.js'
import { budgetSchema, safeBudgetAmounts } from './budget.js'

export { monthSchema } from './fields.js'
export { displayName, growthSchema } from './fields.js'
const name = displayName
const accountSchema = z.object({
  kind: z.enum(['iban', 'trading', 'depot']),
  institution: displayName.optional(),
  number: z.string().trim().max(80).regex(/^[\p{L}\d][\p{L}\d ./_-]*$/u, 'Enter a valid account identifier.'),
}).strict().transform(account => account.kind === 'iban'
  ? { ...account, number: account.number.replaceAll(' ', '').toUpperCase() }
  : account).refine(account => account.kind !== 'iban' || isValidIBAN(account.number), 'Invalid IBAN.')
export const accountsSchema = z.array(accountSchema).max(50).refine(accounts =>
  new Set(accounts.map(a => JSON.stringify([a.kind, a.kind === 'iban' ? '' : a.institution?.toLowerCase(), a.number.toUpperCase()]))).size === accounts.length,
'Duplicate account identifier.')
const timestamp = z.string().datetime({ offset: true }).refine(value => Number.isFinite(Date.parse(value)), 'Invalid timestamp')
export const categorySchema = z.object({
  id, name, projected_yearly_growth: growthSchema, item_role: z.enum(itemRoles).optional(),
  icon: iconSchema.nullable().optional(),
  include_in_current_wealth: z.boolean().optional(),
  include_in_projections: z.boolean().optional(),
  color: colorSchema, type: z.enum(['asset', 'cash-inflow', 'liability', 'expense']),
}).strict().refine(c => c.type !== 'liability' || c.projected_yearly_growth <= 0, {
  message: 'Liability growth must be zero or negative', path: ['projected_yearly_growth'],
})
export const assetSchema = z.object({
  id, name, category_id: id, person_id: id, property_id: id.nullable().optional(),
  icon: iconSchema.nullable().optional(),
  icon_color: colorSchema.nullable().optional(),
  archived: z.boolean().optional(),
  include_in_current_wealth: z.boolean().nullable().optional(),
  include_in_projections: z.boolean().nullable().optional(),
  closed_at: monthSchema.nullable().optional(),
  projected_yearly_growth: growthSchema.nullable(), notes: z.string().optional(), created_at: timestamp,
  show_from: monthSchema.optional(), show_until: monthSchema.optional(),
}).strict().refine(a => !a.show_from || !a.show_until || a.show_from <= a.show_until, {
  message: 'Invalid visibility window', path: ['show_until'],
})
export const pointSchema = z.object({
  id: z.string().min(1), asset_id: id, year_month: monthSchema,
  value: balanceValue, notes: z.string().optional(), created_at: timestamp, updated_at: timestamp,
}).strict()
export const expenseSchema = z.object({
  id, name, category_id: id, icon: iconSchema.nullable().optional(),
  icon_color: colorSchema.nullable().optional(),
}).strict()
export const databaseSchema = z.object({
  expenses: z.array(expenseSchema).optional(),
  categories: z.array(categorySchema), assets: z.array(assetSchema),
  persons: z.array(z.object({ id, name, accounts: accountsSchema.optional() }).strict()),
  budget: budgetSchema.optional(),
  review: ledgerSchema.optional(),
  planning: planningSchema.optional(),
}).strict()

export interface ValidationIssue {
  row?: number
  record?: string
  field: string
  message: string
}

export class ValidationError extends Error {
  constructor(public readonly issues: ValidationIssue[]) {
    super(issues.map(issue => `${issue.field}: ${issue.message}`).join('; '))
    this.name = 'ValidationError'
  }
}

export function duplicateKeys(points: DataPoint[]): string[] {
  const seen = new Set<string>()
  const duplicates = new Set<string>()
  for (const point of points) {
    const key = `${point.asset_id}|${point.year_month}`
    if (seen.has(key)) duplicates.add(key)
    seen.add(key)
  }
  return [...duplicates].sort()
}

function validateProperties(db: Database) {
  const ids = new Set(properties(db.categories, db.assets).map(item => item.id))
  const check = (record: string, id?: string | null, valid = true) => {
    if (id && (!valid || !ids.has(id))) {
      throw new ValidationError([{ field: 'property_id', record, message: 'Choose a property in Assets. Remove existing links before deleting or changing a property.' }])
    }
  }
  const kinds = new Map(db.categories.map(group => [group.id, group.type]))
  for (const item of db.assets) check(item.id, item.property_id, kinds.get(item.category_id) !== 'asset')
  for (const item of db.budget?.one_offs ?? []) check(item.id, item.property_id, item.bucket !== 'income')
  for (const rule of db.budget?.rules ?? []) {
    const ordered = [...rule.revisions].reverse()
    for (const revision of ordered) check(rule.id, revision.property_id, !rule.asset_id && revision.bucket !== 'income')
    for (const edit of rule.exceptions) {
      if ('skip' in edit) continue
      const terms = { ...ordered.find(r => r.effective_from <= edit.month), ...edit }
      check(rule.id, terms.property_id, !rule.asset_id && terms.bucket !== 'income')
    }
  }
}

export function validateBudgetLinks(db: Database) {
  validateProperties(db)
  const expenses = new Set(db.expenses?.map(item => item.id))
  for (const entry of [...db.budget?.rules ?? [], ...db.budget?.one_offs ?? []]) {
    if (!entry.expense_id) continue
    const invalid = 'revisions' in entry ? entry.asset_id || entry.revisions.at(-1)?.bucket === 'income' : entry.bucket === 'income'
    if (invalid || !expenses.has(entry.expense_id)) {
      throw new ValidationError([{ field: 'expense_id', record: entry.id, message: 'Choose a household expense for this payment.' }])
    }
  }
  const links = db.budget?.rules.filter(rule => rule.asset_id) ?? []
  if (!links.length) return
  const assets = new Map(db.assets.map(asset => [asset.id, asset]))
  const types = new Map(db.categories.map(category => [category.id, category.type]))
  const reservedThrough = new Map<string, string>()
  links.sort((a, b) => a.revisions[0].effective_from.localeCompare(b.revisions[0].effective_from))
  for (const rule of links) {
    const fail = (message: string): never => { throw new ValidationError([{ field: 'budget.rules.asset_id', record: rule.id, message }]) }
    const asset = assets.get(rule.asset_id!)
    if (!asset) return fail('The linked household item no longer exists.')
    const first = rule.revisions[0]
    const kind = first.bucket === 'income' ? 'cash-inflow' : 'liability'
    if (types.get(asset.category_id) !== kind) fail('Link income to an income source and payments to a debt.')
    if (asset.archived && !rule.end_from) fail('Restore the archived source before budgeting future income.')
    const last = rule.end_from ?? '9999-13'
    const extra = rule.exceptions.filter(e => 'active' in e && e.active && e.month >= last)
    if (asset.archived && extra.length) fail('Restore the archived source before budgeting future income.')
    if (asset.closed_at && ((first.effective_from < last && last > nextMonth(asset.closed_at)) || extra.some(e => e.month > asset.closed_at!))) {
      fail('Budget payments must stop after the closing month.')
    }
    const until = extra.reduce((end, e) => end > e.month ? end : nextMonth(e.month), last)
    if (until <= first.effective_from) continue
    if ((reservedThrough.get(asset.id) ?? '') > first.effective_from) fail('This item is already linked to a budget rule in that period.')
    reservedThrough.set(asset.id, until)
  }
}

function nextMonth(month: string) {
  return adjacentMonth(month, 1) ?? '9999-13'
}

export function validateDatabase(value: unknown): Database {
  const result = databaseSchema.safeParse(value)
  if (!result.success) throw new ValidationError(result.error.issues.map(issue => ({
    field: issue.path.map(String).join('.') || 'database', message: issue.message,
  })))
  const db = result.data
  for (const collection of ['categories', 'assets', 'persons', 'expenses'] as const) {
    const records = db[collection] ?? []
    const seen = new Set<string>()
    for (const record of records) {
      if (seen.has(record.id)) throw new ValidationError([{ record: record.id, field: `${collection}.id`, message: 'Duplicate entity id' }])
      seen.add(record.id)
    }
  }
  for (const group of db.categories) {
    if (group.item_role && !roleOptions[group.type].includes(group.item_role)) {
      throw new ValidationError([{ record: group.id, field: 'item_role', message: 'Choose an item label for this category.' }])
    }
  }
  const expenseCategories = new Set(db.categories.filter(c => c.type === 'expense').map(c => c.id))
  const names = new Set<string>()
  for (const item of db.expenses ?? []) {
    const key = item.category_id + ':' + item.name.toLowerCase()
    if (!expenseCategories.has(item.category_id)) throw new ValidationError([{ record: item.id, field: 'category_id', message: 'Choose an expense category.' }])
    if (names.has(key)) throw new ValidationError([{ record: item.id, field: 'name', message: 'This expense already exists in this category.' }])
    names.add(key)
  }
  for (const asset of db.assets) {
    if (expenseCategories.has(asset.category_id)) throw new ValidationError([{ record: asset.id, field: 'category_id', message: 'Expenses cannot have balances.' }])
    const category = db.categories.find(c => c.id === asset.category_id)
    if (!category) throw new ValidationError([{ record: asset.id, field: 'category_id', message: 'Asset references missing category' }])
    if (asset.archived && category.type !== 'cash-inflow') {
      throw new ValidationError([{ record: asset.id, field: 'archived', message: 'Only income sources can be archived. Restore this source first.' }])
    }
    if (!db.persons.some(p => p.id === asset.person_id)) throw new ValidationError([{ record: asset.id, field: 'person_id', message: 'Asset references missing person' }])
    if (category.type === 'liability' && (asset.projected_yearly_growth ?? category.projected_yearly_growth) > 0) {
      throw new ValidationError([{ record: asset.id, field: 'projected_yearly_growth', message: 'Liability growth must be zero or negative' }])
    }
  }
  validateBudgetLinks(db)
  if (db.review) {
    try {
      validateLedger(db.review, db.persons)
      if (db.budget) validateReviewVariances(db.budget, db.review)
    }
    catch (error) { throw new ValidationError([{ field: 'review', message: (error as Error).message }]) }
  }
  if (db.planning) {
    try { validatePlanningOwners(db.planning, db) }
    catch (error) { throw new ValidationError([{ field: 'planning', message: (error as Error).message }]) }
  }
  return db
}

export function validatePoints(points: DataPoint[], db?: Database, allowOrphans = false): void {
  const seen = new Set<string>()
  const assets = new Map(db?.assets.map(asset => [asset.id, asset]))
  const categories = new Map(db?.categories.map(category => [category.id, category]))
  const linked = new Set(db?.budget?.rules.map(rule => rule.asset_id))
  const receipts = new Map<string, number>()
  const balanceRanges = new Map<string, { min: number; max: number }>()
  let incomeExposure = 0
  let balanceExposure = 0
  for (const [index, point] of points.entries()) {
    const result = pointSchema.safeParse(point)
    if (!result.success) throw new ValidationError(result.error.issues.map(issue => ({
      row: index + 2, record: typeof point?.id === 'string' ? point.id : undefined,
      field: issue.path.map(String).join('.') || 'record', message: issue.message,
    })))
    if (seen.has(point.id)) throw new ValidationError([{ row: index + 2, record: point.id, field: 'id', message: 'Duplicate data point id' }])
    seen.add(point.id)
    if (!db) continue
    const asset = assets.get(point.asset_id)
    if (!asset && !allowOrphans) throw new ValidationError([{ row: index + 2, record: point.id, field: 'asset_id', message: 'Referenced asset does not exist' }])
    if (asset?.closed_at && point.year_month > asset.closed_at && point.value !== 0) throw new ValidationError([{ row: index + 2, record: point.id, field: 'value', message: `Nonzero values after closing month ${asset.closed_at} require reopening the item first` }])
    const category = asset && categories.get(asset.category_id)
    const signedCents = Math.round(point.value * 100)
    if (category?.type === 'cash-inflow') {
      incomeExposure += Math.abs(signedCents)
    } else if (category) {
      const range = balanceRanges.get(point.asset_id) ?? { min: 0, max: 0 }
      if (signedCents < range.min) {
        balanceExposure += range.min - signedCents
        range.min = signedCents
      }
      if (signedCents > range.max) {
        balanceExposure += signedCents - range.max
        range.max = signedCents
      }
      balanceRanges.set(point.asset_id, range)
    }
    if (Math.max(incomeExposure, balanceExposure) >= 2 ** 52) {
      throw new ValidationError([{ row: index + 2, record: point.id, field: 'value', message: 'Combined amounts and changes must fit in exact cents.' }])
    }
    if (linked.has(point.asset_id)) {
      const cents = Math.abs(signedCents)
      if (!Number.isSafeInteger(cents)) throw new ValidationError([{ row: index + 2, record: point.id, field: 'value', message: 'This linked amount exceeds safe cent precision.' }])
      if (category?.type === 'cash-inflow') receipts.set(point.asset_id, Math.max(receipts.get(point.asset_id) ?? 0, cents))
    }
    if (category?.type === 'liability' && point.value > 0) throw new ValidationError([{ row: index + 2, record: point.id, field: 'value', message: 'Liability values must be zero or negative' }])
  }
  if (db?.budget && receipts.size && !safeBudgetAmounts(db.budget, receipts)) {
    throw new ValidationError([{ field: 'value', message: 'Recorded income and the monthly plan must fit in safe integer cents.' }])
  }
  let observations: ObservationIndex | undefined
  for (const asset of assets.values()) {
    if (!asset.closed_at || categories.get(asset.category_id)?.type === 'cash-inflow') continue
    observations ??= new ObservationIndex(points)
    if (!hasRecordedClosingZero(asset, observations)) throw new ValidationError([{ record: asset.id, field: 'closed_at', message: `Record an explicit zero balance in closing month ${asset.closed_at} before closing; reopen the item before removing or changing its closing zero` }])
  }

}
