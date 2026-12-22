import { displayName, growthSchema } from '../models/fields.js'
import { randomUUID } from 'node:crypto'
import { Hono } from 'hono'
import { withBudget } from '../calc/budgetEdit.js'
import type { Budget } from '../models/budget.js'
import { ValidationError } from '../models/validation.js'
import { validationException } from '../util/validationException.js'
import { HTTPException } from 'hono/http-exception'
import { zValidator } from '@hono/zod-validator'
import { z } from 'zod'
import { readDb, mutateDb, mutateDbAndDataPoints } from '../storage/index.js'
import type { Asset, Database, DataPoint } from '../models/index.js'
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

function withAsset(db: Database, idx: number, asset: Asset, points: readonly DataPoint[]): Database {
  const { closed_at } = asset
  const income = db.categories.find(category => category.id === asset.category_id)?.type === 'cash-inflow'
  const later = income && closed_at && points.find(p => p.asset_id === asset.id && p.year_month > closed_at && p.value !== 0)
  if (later) throw new HTTPException(400, { message: `This income source has an amount in ${later.year_month}. Remove its amounts after ${closed_at} before closing it.` })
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
    (db, points) => {
      const idx = assetIndex(db, paramId)
      updated = replaceAsset(db, idx, body)
      return withAsset(db, idx, updated, points)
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
    (db, points) => {
      const idx = assetIndex(db, paramId)
      const current = Object.fromEntries(Object.keys(baseSchema.shape).map(key => [key, db.assets[idx][key as keyof Asset]]))
      const body = updateSchema.safeParse({ ...current, ...patch, notes: patch.notes === null ? undefined : patch.notes ?? current.notes })
      if (!body.success) throw new HTTPException(400, { message: body.error.issues[0]?.message ?? 'Invalid request' })
      updated = replaceAsset(db, idx, body.data)
      if (patch.notes === null) delete updated.notes
      return withAsset(db, idx, updated, points)
    },
    { action: 'asset.update', meta: () => ({ id: paramId, name: updated.name, category_id: updated.category_id, fields: Object.keys(patch) }) },
  )
  return c.json(updated)
})

function dropIncomeDays(id: string) {
  return ({ months }: Budget) => ({
    months: Object.fromEntries(Object.entries(months).map(([month, { income_days, ...entries }]) => {
      const days = Object.entries(income_days ?? {}).filter(([source]) => source !== id)
      return [month, { ...entries, ...(days.length && { income_days: Object.fromEntries(days) }) }]
    })),
  })
}

// ASSET-04: DELETE /assets/:id?force=true
// With force=true, deletes the asset AND all its data points.
// Without force, returns 409 with the data point count so the frontend can confirm.
router.delete('/:id', async (c) => {
  const id = c.req.param('id')
  const force = c.req.query('force') === 'true'
  const expected = c.req.query('expected_count')
  let removed = 0
  await mutateDbAndDataPoints((db, points) => {
    if (!db.assets.some(a => a.id === id)) throw new HTTPException(404, { message: 'Asset not found' })
    const budget = db.budget
    const ends = budget?.movements.flatMap(({ from, to }) => [from, to]) ?? []
    if (ends.some(end => end.kind === 'wealth' && end.id === id) || Object.values(budget?.months ?? {}).some(({ wealth }) => wealth.some(line => line.asset_id === id))) {
      throw new HTTPException(409, { message: 'This item is used in your budget. Close it instead of deleting it.' })
    }
    removed = points.filter(dp => dp.asset_id === id).length
    if ((removed > 0 && !force) || (expected !== undefined && String(removed) !== expected)) throw new HTTPException(409, { res: c.json({ needs_confirm: true, data_point_count: removed }, 409) })
    const next = { ...db, assets: db.assets.filter(a => a.id !== id) }
    return { db: budget ? withBudget(next, dropIncomeDays(id)) : next, points: points.filter(dp => dp.asset_id !== id) }
  }, { action: 'asset.delete', meta: () => ({ id, data_points_removed: removed }) }).catch(error => {
    if (error instanceof ValidationError) throw validationException(error, 'Cannot delete this item')
    throw error
  })
  return c.json({ success: true })
})

export default router
