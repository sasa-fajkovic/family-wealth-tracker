import { z } from 'zod'
import { idSchema, monthSchema } from './fields.js'
import type { Database } from './index.js'

const money = z.int().nonnegative()
const owner = idSchema.nullable()
const percent = z.number().finite().min(0).max(100)
const growth = z.number().finite().min(-100).max(100)
const month = monthSchema.nullable()
const property = z.object({
  enabled: z.boolean(), owner_id: owner,
  deposit_month: month, deposit_cents: money,
  closing_month: month, price_cents: money, value_cents: money, annual_growth_pct: growth,
  loan_month: month, loan_cents: money, loan_interest_pct: percent, monthly_principal_cents: money,
  rent_month: month, monthly_rent_cents: money, rent_asset_id: idSchema.nullable(),
}).strict().refine(p => !p.enabled || !p.deposit_month || !p.closing_month || (p.deposit_cents <= p.price_cents && p.deposit_month <= p.closing_month),
  'Property deposit must precede or coincide with closing and fit within the price')
const sourceKey = z.string().regex(/^(income|cost|wealth):[a-z0-9][a-z0-9-]*$/)
const sourceOwner = z.object({ source: sourceKey, owner_id: owner }).strict()
const transfer = z.object({ id: idSchema, month: monthSchema, from_owner: owner, to_owner: owner,
  amount_cents: money, destination: z.enum(['cash', 'investments']) }).strict()
  .refine(t => t.from_owner !== t.to_owner || t.destination === 'investments', 'Choose a different owner or investment destination')

export const planningSchema = z.object({
  as_of: monthSchema, years: z.int().min(1).max(30), include_budget: z.boolean(),
  cash_pct: percent, investment_pct: percent, investment_growth_pct: growth,
  cash_asset_ids: z.array(idSchema), excluded_budget_sources: z.array(sourceKey), budget_owners: z.array(sourceOwner),
  property, vsop: z.object({ enabled: z.boolean(), owner_id: owner, month, payout_cents: money }).strict(),
  transfers: z.array(transfer),
}).strict().superRefine((p, ctx) => {
  if (p.cash_pct + p.investment_pct > 100) ctx.addIssue({ code: 'custom', message: 'Cash and investment shares exceed 100%' })
  for (const list of [p.cash_asset_ids, p.excluded_budget_sources, p.budget_owners.map(o => o.source), p.transfers.map(t => t.id)]) {
    if (new Set(list).size !== list.length) ctx.addIssue({ code: 'custom', message: 'Duplicate scenario selection' })
  }
  const events = [...p.transfers.map(t => t.month), ...(p.property.enabled ? [p.property.deposit_month, p.property.closing_month, p.property.loan_month, p.property.rent_month] : []),
    ...(p.vsop.enabled ? [p.vsop.month] : [])]
  if (events.some(m => m && m <= p.as_of)) ctx.addIssue({ code: 'custom', message: 'Scenario events must follow the opening month. Keep an earlier opening month to replay earlier assumptions.' })
  if (p.vsop.enabled && !p.vsop.month) ctx.addIssue({ code: 'custom', message: 'Choose a payout month' })
})

export type Planning = z.infer<typeof planningSchema>
export function defaultPlanning(as_of: string): Planning {
  return { as_of, years: 5, include_budget: true, cash_pct: 0, investment_pct: 0, investment_growth_pct: 0, cash_asset_ids: [], excluded_budget_sources: [], budget_owners: [],
    property: { enabled: false, owner_id: null, deposit_month: null, deposit_cents: 0, closing_month: null, price_cents: 0, value_cents: 0,
      annual_growth_pct: 0, loan_month: null, loan_cents: 0, loan_interest_pct: 0, monthly_principal_cents: 0, rent_month: null, monthly_rent_cents: 0, rent_asset_id: null },
    vsop: { enabled: false, owner_id: null, month: null, payout_cents: 0 }, transfers: [] }
}

export function validatePlanningOwners(p: Planning, db: Pick<Database, 'persons'>) {
  const valid = new Set(db.persons.map(person => person.id))
  const ids = [p.property.owner_id, p.vsop.owner_id, ...p.budget_owners.map(m => m.owner_id), ...p.transfers.flatMap(t => [t.from_owner, t.to_owner])]
  if (ids.some(id => id !== null && !valid.has(id))) throw new RangeError('Scenario references an unknown owner')
}

function hasRentSource({ property: { rent_asset_id } }: Planning, db: Pick<Database, 'assets' | 'categories'>) {
  const source = db.assets.find(asset => asset.id === rent_asset_id)
  return !rent_asset_id || db.categories.find(c => c.id === source?.category_id)?.type === 'cash-inflow'
}

export function withoutLostRent(db: Database): Database {
  if (!db.planning || hasRentSource(db.planning, db)) return db
  return { ...db, planning: { ...db.planning, property: { ...db.planning.property, rent_asset_id: null } } }
}

export function validateRentSource(p: Planning, db: Pick<Database, 'assets' | 'categories'>) {
  if (!hasRentSource(p, db)) {
    throw new RangeError('Linked rent source is unavailable. Choose an income source or the scenario monthly amount.')
  }
}
