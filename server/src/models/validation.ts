import { isValidIBAN } from 'ibantools'
import { z } from 'zod'
import { itemRoles, properties, roleOptions } from '../shared/itemRoles.js'
import { ObservationIndex } from '../calc/observations.js'
import { hasRecordedClosingZero } from '../calc/closure.js'
import type { CostLine } from '../../../contracts/budget.js'
import type { Database, DataPoint } from './index.js'
import { balanceValue, colorSchema, displayName, growthSchema, iconSchema, monthSchema, idSchema as id } from './fields.js'
import { validateReviewVariances } from '../calc/monthReview.js'
import { validateLedger } from '../calc/ledger.js'
import { planningSchema, validatePlanningOwners } from './planning.js'
import { ledgerSchema } from './review.js'
import { budgetSchema } from './budget.js'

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
  expected_end: monthSchema.nullable().optional(),
  projected_yearly_growth: growthSchema.nullable(), notes: z.string().optional(), created_at: timestamp,
  show_from: monthSchema.optional(), show_until: monthSchema.optional(),
}).strict().refine(a => !a.show_from || !a.show_until || a.show_from <= a.show_until, {
  message: 'Invalid visibility window', path: ['show_until'],
})
export const pointSchema = z.object({
  id: z.string().min(1), asset_id: id, year_month: monthSchema,
  value: balanceValue, notes: z.string().optional(), created_at: timestamp, updated_at: timestamp,
}).strict()
export const databaseSchema = z.object({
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

function validateLinks(db: Database) {
  const homes = new Set(properties(db.categories, db.assets).map(item => item.id))
  const kinds = new Map(db.categories.map(group => [group.id, group.type]))
  const items = new Map(db.assets.map(item => [item.id, kinds.get(item.category_id)]))
  const check = (valid: boolean, field: string, record: string, message: string) => {
    if (!valid) throw new ValidationError([{ field, record, message }])
  }
  const checkProperty = (record: string, id?: string | null, allowed = true) => check(!id || (allowed && homes.has(id)), 'property_id', record,
    'Choose a property in Assets. Remove existing links before deleting or changing a property.')
  for (const item of db.assets) checkProperty(item.id, item.property_id, items.get(item.id) !== 'asset')
  if (!db.budget) return
  const pockets = new Set(db.budget.pockets.map(pocket => pocket.id))
  const checkCategory = (record: string, id: string) => check(kinds.get(id) === 'expense', 'category_id', record, 'Choose an expense category.')
  const checkWealth = (record: string, id: string) => check(['asset', 'liability'].includes(items.get(id) ?? ''), 'asset_id', record, 'Choose an asset or a debt.')
  const checkPocket = (record: string, id: string) => check(pockets.has(id), 'pocket_id', record, 'This pocket does not exist.')
  const checkIncome = (record: string, field: string, id: string) => check(items.get(id) === 'cash-inflow', field, record, 'Choose an income source.')
  const checkCost = (line: CostLine) => {
    checkCategory(line.id, line.category_id)
    checkProperty(line.id, line.property_id)
    if (line.pocket_id) checkPocket(line.id, line.pocket_id)
  }
  db.budget.repeats?.costs.forEach(checkCost)
  for (const { asset_id } of db.budget.repeats?.income ?? []) checkIncome(asset_id, 'asset_id', asset_id)
  for (const [month, entries] of Object.entries(db.budget.months)) {
    entries.costs.forEach(checkCost)
    for (const line of entries.pockets) checkPocket(month, line.pocket_id)
    for (const line of entries.wealth) checkWealth(month, line.asset_id)
    for (const field of ['income_days', 'income_notes'] as const) {
      for (const id of Object.keys(entries[field] ?? {})) checkIncome(month, field, id)
    }
  }
  for (const { id, from, to } of db.budget.movements) {
    for (const end of [from, to]) {
      if (end.kind === 'pocket') checkPocket(id, end.id)
      if (end.kind === 'wealth' && end.id) checkWealth(id, end.id)
      if (end.kind === 'spent' && end.category_id) checkCategory(id, end.category_id)
    }
  }
}

export function validateDatabase(value: unknown): Database {
  const result = databaseSchema.safeParse(value)
  if (!result.success) throw new ValidationError(result.error.issues.map(issue => ({
    field: issue.path.map(String).join('.') || 'database', message: issue.message,
  })))
  const db = result.data
  for (const collection of ['categories', 'assets', 'persons'] as const) {
    const seen = new Set<string>()
    for (const record of db[collection]) {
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
  for (const asset of db.assets) {
    if (expenseCategories.has(asset.category_id)) throw new ValidationError([{ record: asset.id, field: 'category_id', message: 'Expenses cannot have balances.' }])
    const category = db.categories.find(c => c.id === asset.category_id)
    if (!category) throw new ValidationError([{ record: asset.id, field: 'category_id', message: 'Asset references missing category' }])
    if (asset.archived && category.type !== 'cash-inflow') {
      throw new ValidationError([{ record: asset.id, field: 'archived', message: 'Only income sources can be archived. Restore this source first.' }])
    }
    if (asset.expected_end && category.type !== 'liability') {
      throw new ValidationError([{ record: asset.id, field: 'expected_end', message: 'Only a debt can have an expected end. Clear it first.' }])
    }
    if (!db.persons.some(p => p.id === asset.person_id)) throw new ValidationError([{ record: asset.id, field: 'person_id', message: 'Asset references missing person' }])
    if (category.type === 'liability' && (asset.projected_yearly_growth ?? category.projected_yearly_growth) > 0) {
      throw new ValidationError([{ record: asset.id, field: 'projected_yearly_growth', message: 'Liability growth must be zero or negative' }])
    }
  }
  validateLinks(db)
  if (db.review) {
    try {
      validateLedger(db.review, db.persons)
      if (db.budget) validateReviewVariances(db, db.review)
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
    if (category?.type === 'liability' && point.value > 0) throw new ValidationError([{ row: index + 2, record: point.id, field: 'value', message: 'Liability values must be zero or negative' }])
  }
  let observations: ObservationIndex | undefined
  for (const asset of assets.values()) {
    if (!asset.closed_at || categories.get(asset.category_id)?.type === 'cash-inflow') continue
    observations ??= new ObservationIndex(points)
    if (!hasRecordedClosingZero(asset, observations)) throw new ValidationError([{ record: asset.id, field: 'closed_at', message: `Record an explicit zero balance in closing month ${asset.closed_at} before closing; reopen the item before removing or changing its closing zero` }])
  }

}
