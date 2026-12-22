import { displayName, growthSchema, balanceValue } from '../models/fields.js'
import { randomUUID } from 'node:crypto'
import { Hono } from 'hono'
import type { MonthlyLink } from '../../../contracts/budget.js'
import { budgetState } from '../calc/budgetState.js'
import { adjacentMonth } from '../calc/utils.js'
import { emptyBudget } from '../models/budget.js'
import { ValidationError } from '../models/validation.js'
import { linkedCutoff, stopRuleFrom } from '../shared/budgetSchedule.js'
import { deriveMonthBounds } from '../util/monthBounds.js'
import { validationException } from '../util/validationException.js'
import { HTTPException } from 'hono/http-exception'
import { zValidator } from '@hono/zod-validator'
import { z } from 'zod'
import { readDb, mutateDb, mutateDbAndDataPoints } from '../storage/index.js'
import type { Asset, Database } from '../models/index.js'
import { colorSchema, iconSchema, idSchema } from '../models/fields.js'
import { toSlug } from '../util/slug.js'
import { zodErrorHook as hook } from '../util/zodHook.js'

const router = new Hono()

const yearMonth = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'must be YYYY-MM')

// Accept missing, null, empty string (clear), or YYYY-MM. Empty/null are normalized to undefined later.
const yearMonthInput = z.union([yearMonth, z.literal(''), z.null()]).optional()

const baseSchema = z.object({
  property_id: idSchema.nullable().optional(),
  icon: iconSchema.nullable().optional(),
  icon_color: colorSchema.nullable().optional(),
  archived: z.boolean().optional(),
  name: displayName.refine(v => toSlug(v).length > 0, 'name must produce a nonempty id'),
  category_id: z.string().min(1, 'category_id is required'),
  projected_yearly_growth: growthSchema.nullable(),
  notes: z.string().optional(),
  include_in_current_wealth: z.boolean().nullable().optional(),
  include_in_projections: z.boolean().nullable().optional(),
  closed_at: yearMonth.nullable().optional(),
  person_id: z.string().min(1, 'person_id is required'),
  show_from: yearMonthInput,
  show_until: yearMonthInput,
}).strict()

function normalizeWindow<T extends { show_from?: string | null; show_until?: string | null }>(body: T): Omit<T, 'show_from' | 'show_until'> & { show_from?: string; show_until?: string } {
  const out = { ...body } as Omit<T, 'show_from' | 'show_until'> & { show_from?: string; show_until?: string }
  if (!body.show_from) delete out.show_from
  else out.show_from = body.show_from
  if (!body.show_until) delete out.show_until
  else out.show_until = body.show_until
  return out
}

const windowRefinement = (v: { show_from?: string | null; show_until?: string | null }) =>
  !v.show_from || !v.show_until || v.show_from <= v.show_until
const windowError = { message: 'show_from must be on or before show_until', path: ['show_until'] }

const createSchema = baseSchema.refine(windowRefinement, windowError)

// id optional only to detect change attempts in PUT
const updateSchema = baseSchema.extend({ id: z.string().optional() }).refine(windowRefinement, windowError)

// ASSET-01: GET all assets
router.get('/', async (c) => {
  const db = await readDb()
  return c.json(db.assets)
})

// ASSET-02: POST — validate category_id exists, generate slug id, set created_at
router.post('/', zValidator('json', createSchema, hook), async (c) => {
  const asset = newAsset(c.req.valid('json'))
  await mutateDb(db => addAsset(db, asset),
    { action: 'asset.create', meta: { id: asset.id, name: asset.name, category_id: asset.category_id } })
  return c.json(asset, 201)
})

function newAsset(body: z.infer<typeof createSchema>): Asset {
  return { include_in_current_wealth: null, include_in_projections: null, id: toSlug(body.name), ...normalizeWindow(body), created_at: new Date().toISOString() }
}

function addAsset(db: Database, asset: Asset): Database {
  if (!db.categories.some(cat => cat.id === asset.category_id)) throw new HTTPException(404, { message: 'Category not found' })
  if (db.assets.some(a => a.category_id === asset.category_id && a.person_id === asset.person_id && toSlug(a.name) === asset.id)) {
    throw new HTTPException(409, { message: 'This person already has an item with that name and category.' })
  }
  if (db.assets.some(a => a.id === asset.id)) asset.id = asset.id + '-' + randomUUID()
  if (!db.persons.some(p => p.id === asset.person_id)) throw new HTTPException(404, { message: 'Person not found' })
  return { ...db, assets: [...db.assets, asset] }
}

const monthlyLink = z.object({
  month: yearMonth, amount_cents: z.int().nonnegative(), initial_value: balanceValue.optional(),
}).strict() satisfies z.ZodType<MonthlyLink>

router.post('/with-budget', zValidator('json', z.object({ asset: createSchema, plan: monthlyLink }).strict(), hook), async c => {
  const { asset: body, plan } = c.req.valid('json')
  const asset = newAsset(body)
  const { month, amount_cents, initial_value } = plan
  const ruleId = randomUUID()
  try {
    await mutateDbAndDataPoints((db, points) => {
      const updated = addAsset(db, asset)
      const category = db.categories.find(cat => cat.id === asset.category_id)!
      if (category.type === 'asset' || asset.archived || asset.closed_at) {
        throw new HTTPException(400, { message: 'Choose an active income source or debt to start a monthly budget.' })
      }
      const budget = db.budget ?? emptyBudget()
      budget.rules.push({
        id: ruleId, asset_id: asset.id, ...(asset.icon && { icon: asset.icon }), frequency: 'monthly', exceptions: [],
        revisions: [{
          effective_from: month, amount_cents, label: asset.name, category: category.name,
          bucket: category.type === 'cash-inflow' ? 'income' : 'fixed',
        }],
      })
      const now = asset.created_at
      const entries = initial_value === undefined ? points : [...points, {
        id: randomUUID(), asset_id: asset.id, year_month: month, value: initial_value, created_at: now, updated_at: now,
      }]
      return { db: { ...updated, budget }, points: entries }
    }, { action: 'asset.create', meta: { id: asset.id, category_id: asset.category_id, rule_id: ruleId, month, recorded: initial_value !== undefined } })
  } catch (error) {
    if (error instanceof ValidationError) throw validationException(error, 'Cannot create this item')
    throw error
  }
  return c.json(asset, 201)
})

type AssetUpdate = z.infer<typeof updateSchema>

function replaceAsset(db: Database, idx: number, body: AssetUpdate): Asset {
  // Destructure _id out so updateData never re-applies id (noUnusedLocals: _ prefix is exempt)
  const { id: _id, ...rest } = body
  const updateData = normalizeWindow(rest)
  // Spread existing first (preserves created_at), then drop window fields if cleared, then apply update
  const merged: Asset = { ...db.assets[idx], ...updateData, id: db.assets[idx].id }
  if (!updateData.show_from) delete (merged as { show_from?: string }).show_from
  if (!updateData.show_until) delete (merged as { show_until?: string }).show_until
  if (!db.categories.some(cat => cat.id === body.category_id)) throw new HTTPException(404, { message: 'Category not found' })
  if (!db.persons.some(p => p.id === body.person_id)) throw new HTTPException(404, { message: 'Person not found' })
  return merged
}

function assetIndex(db: Database, id: string): number {
  const idx = db.assets.findIndex((a) => a.id === id)
  if (idx === -1) throw new HTTPException(404, { message: 'Asset not found' })
  return idx
}

function withAsset(db: Database, idx: number, asset: Asset, revision?: string): Database {
  const original = db.assets[idx]
  const last = asset.archived && !original.archived ? deriveMonthBounds([]).currentMonth : undefined
  const through = [last, asset.closed_at].filter((month): month is string => !!month).sort()[0]
  const end = through && adjacentMonth(through, 1)
  const currentRevision = end && revision ? budgetState(db.budget).revision : undefined
  if (end) for (const rule of db.budget?.rules ?? []) {
    if (rule.asset_id !== asset.id) continue
    const cutoff = linkedCutoff(rule, end)
    if (!cutoff) continue
    if (!revision || revision !== currentRevision) {
      throw new HTTPException(409, { message: 'Review the linked budget before stopping future payments. Confirm with the latest budget_revision.' })
    }
    stopRuleFrom(rule, cutoff)
  }
  const assets = [...db.assets]
  assets[idx] = asset
  return { ...db, assets }
}

// ASSET-03: PUT — full update; reject id changes; preserve created_at
router.put('/:id', zValidator('json', updateSchema, hook), async (c) => {
  const paramId = c.req.param('id')
  const body = c.req.valid('json')

  if (body.id !== undefined && body.id !== paramId) {
    throw new HTTPException(400, { message: 'id cannot be changed' })
  }

  let updated!: Asset
  await mutateDb(
    (db) => {
      const idx = assetIndex(db, paramId)
      updated = replaceAsset(db, idx, body)
      return withAsset(db, idx, updated, c.req.query('budget_revision'))
    },
    { action: 'asset.update', meta: () => ({ id: paramId, name: updated.name, category_id: updated.category_id }) },
  )
  return c.json(updated)
})

const patchSchema = baseSchema.partial().extend({ notes: z.string().nullable().optional() }).strict()

router.patch('/:id', zValidator('json', patchSchema, hook), async (c) => {
  const paramId = c.req.param('id')
  const patch = c.req.valid('json')
  let updated!: Asset
  await mutateDb(
    (db) => {
      const idx = assetIndex(db, paramId)
      const current = Object.fromEntries(Object.keys(baseSchema.shape).map(key => [key, db.assets[idx][key as keyof Asset]]))
      const body = updateSchema.safeParse({ ...current, ...patch, notes: patch.notes === null ? undefined : patch.notes ?? current.notes })
      if (!body.success) throw new HTTPException(400, { message: body.error.issues[0]?.message ?? 'Invalid request' })
      updated = replaceAsset(db, idx, body.data)
      if (patch.notes === null) delete updated.notes
      return withAsset(db, idx, updated, c.req.query('budget_revision'))
    },
    { action: 'asset.update', meta: () => ({ id: paramId, name: updated.name, category_id: updated.category_id, fields: Object.keys(patch) }) },
  )
  return c.json(updated)
})

// ASSET-04: DELETE /assets/:id?force=true
// With force=true, deletes the asset AND all its data points.
// Without force, returns 409 with the data point count so the frontend can confirm.
router.delete('/:id', async (c) => {
  const id = c.req.param('id')
  const force = c.req.query('force') === 'true'
  const expected = c.req.query('expected_count')
  const revision = c.req.query('budget_revision')
  let removed = 0
  let linked = 0
  await mutateDbAndDataPoints((db, points) => {
    if (!db.assets.some(a => a.id === id)) throw new HTTPException(404, { message: 'Asset not found' })
    removed = points.filter(dp => dp.asset_id === id).length
    if ((removed > 0 && !force) || (expected !== undefined && String(removed) !== expected)) throw new HTTPException(409, { res: c.json({ needs_confirm: true, data_point_count: removed }, 409) })
    if (db.budget) {
      const remaining = db.budget.rules.filter(rule => rule.asset_id !== id)
      linked = db.budget.rules.length - remaining.length
      if (linked && (!force || revision !== budgetState(db.budget).revision)) {
        throw new HTTPException(409, { res: c.json({ needs_confirm: true, data_point_count: removed, linked_rules: linked }, 409) })
      }
      db.budget.rules = remaining
    }
    return { db: { ...db, assets: db.assets.filter(a => a.id !== id) }, points: points.filter(dp => dp.asset_id !== id) }
  }, { action: 'asset.delete', meta: () => ({ id, data_points_removed: removed, linked_rules: linked }) }).catch(error => {
    if (error instanceof ValidationError) throw validationException(error, 'Cannot delete this item')
    throw error
  })
  return c.json({ success: true })
})

export default router
