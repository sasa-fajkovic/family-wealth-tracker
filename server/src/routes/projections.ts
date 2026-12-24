// server/src/routes/projections.ts
import type { ProjectionComparison } from '../../../contracts/insights.js'
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { zValidator } from '@hono/zod-validator'
import { z } from 'zod'
import { readDbAndDataPoints } from '../storage/index.js'
import { resolveInclusion } from '../calc/inclusion.js'
import { monthRange } from '../calc/utils.js'
import { getRangeBounds } from '../calc/ranges.js'
import { ObservationIndex } from '../calc/observations.js'
import { aggregateSummary } from '../calc/summary.js'
import { buildProjection } from '../calc/projections.js'
import { deriveMonthBounds } from '../util/monthBounds.js'
import { zodErrorHook as hook } from '../util/zodHook.js'

const router = new Hono()

// PROJ-01: years param — integer, default 10, min 1, max 30
// z.coerce.number() required: query params arrive as strings ("10" not 10)
// scenario — conservative/base/aggressive adjusts growth rate multiplier (PROJ-SC)
const querySchema = z.object({
  years: z.coerce.number().int().min(1).max(30).default(10),
  // Scenario multipliers: conservative=0.5×, base=1.0× (default), aggressive=1.5×
  scenario: z.enum(['conservative', 'base', 'aggressive', 'all']).default('base'),
})

router.get('/', zValidator('query', querySchema, hook), async (c) => {
  const { years, scenario } = c.req.valid('query')
  // PROJ-SC: scenario → rate multiplier. base preserves existing behaviour exactly.
  const rateMultiplier = scenario === 'conservative' ? 0.5 : scenario === 'aggressive' ? 1.5 : 1.0
  const { db, dataPoints } = await readDbAndDataPoints()

  // Exclude cash-inflow-only categories from projections (same as net-worth chart)
  const wealthCategories = db.categories.filter(c => c.type !== 'cash-inflow' && c.type !== 'expense')
  const categoriesById = new Map(wealthCategories.map(category => [category.id, category]))
  const wealthAssets = db.assets.filter(asset => categoriesById.has(asset.category_id))
  const observations = new ObservationIndex(dataPoints)
  const historicalAssets = wealthAssets.filter(asset =>
    resolveInclusion(asset, categoriesById.get(asset.category_id)).effective_include_in_current_wealth)
  const historicalAssetIds = new Set(historicalAssets.map(asset => asset.id))
  const historicalPoints = dataPoints.filter(point => historicalAssetIds.has(point.asset_id))

  const { latestMonth, earliestMonth, currentMonth } = deriveMonthBounds(historicalPoints)

  // Historical portion: from earliest data month → today (clamped to currentMonth so
  // future-dated data points don't leak into the historical chart).
  // DO NOT reimplement LOCF or aggregation — reuse the tested functions from summary.ts
  const { startYM, endYM } = getRangeBounds('max', latestMonth, earliestMonth, currentMonth)
  const histMonths = monthRange(startYM, endYM)
  const historical = aggregateSummary(historicalAssets, wealthCategories, observations, histMonths)

  // Projection starts at "now"; future-dated (planned) data points override growth in their months.
  function forecast(multiplier: number) {
    return buildProjection(wealthAssets, wealthCategories, observations, years, multiplier, currentMonth)
  }
  function alternative(multiplier: number) {
    try { return forecast(multiplier) }
    catch (error) {
      if (error instanceof RangeError) return { error: error.message }
      throw error
    }
  }

  let projection
  try { projection = forecast(rateMultiplier) }
  catch (error) {
    if (error instanceof RangeError) throw new HTTPException(400, { message: error.message })
    throw error
  }

  // PROJ-05: combined response with both keys
  if (scenario === 'all') {
    const assets = wealthAssets.map(({ id, name, category_id, person_id, closed_at, expected_end, projected_yearly_growth, include_in_current_wealth, include_in_projections }) => ({
      id, name, category_id, person_id, closed_at, expected_end, projected_yearly_growth, include_in_current_wealth, include_in_projections,
    }))
    return c.json({
      historical, projection, categories: wealthCategories, assets,
      alternatives: { conservative: alternative(0.5), aggressive: alternative(1.5) },
    } satisfies ProjectionComparison)
  }
  return c.json({ historical, projection })
})

export default router
