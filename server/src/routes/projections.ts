// server/src/routes/projections.ts
import type { ProjectionComparison } from '../../../contracts/insights.js'
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { zValidator } from '@hono/zod-validator'
import { z } from 'zod'
import { readBalances } from '../storage/balances.js'
import { ObservationIndex } from '../calc/observations.js'
import { pocketWealth } from '../calc/pocketWealth.js'
import { buildProjection } from '../calc/projections.js'
import { scenarioRates } from '../shared/scenarios.js'
import { zodErrorHook as hook } from '../util/zodHook.js'
import { summarize } from './summary.js'

const router = new Hono()

// PROJ-01: years param — integer, default 10, min 1, max 30
// z.coerce.number() required: query params arrive as strings ("10" not 10)
// scenario — conservative/base/aggressive adjusts growth rate multiplier (PROJ-SC)
const querySchema = z.object({
  years: z.coerce.number().int().min(1).max(30).default(10),
  // Scenario multipliers: conservative=0.5×, base=1.0× (default), aggressive=1.5×
  scenario: z.enum(['conservative', 'base', 'aggressive', 'all']).default('base'),
}).strict()

router.get('/', zValidator('query', querySchema, hook), async (c) => {
  const { years, scenario } = c.req.valid('query')
  // PROJ-SC: scenario → rate multiplier. base preserves existing behaviour exactly.
  const rateMultiplier = scenarioRates[scenario === 'all' ? 'base' : scenario]
  const { db, dataPoints } = await readBalances()

  // Exclude cash-inflow-only categories from projections (same as net-worth chart)
  const pockets = pocketWealth(db)
  const wealthCategories = [...db.categories.filter(c => c.type !== 'cash-inflow' && c.type !== 'expense'), ...pockets.categories]
  const categoryIds = new Set(wealthCategories.map(category => category.id))
  const wealthAssets = [...db.assets, ...pockets.assets].filter(asset => categoryIds.has(asset.category_id))
  const observations = new ObservationIndex([...dataPoints, ...pockets.dataPoints])
  const { current_month: currentMonth, monthly_coverage: _, ...historical } = summarize(db, dataPoints, { range: 'max' })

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
    const assets = wealthAssets.map(({ id, name, category_id, closed_at, expected_end, projected_yearly_growth, include_in_current_wealth, include_in_projections }) => ({
      id, name, category_id, closed_at, expected_end, projected_yearly_growth, include_in_current_wealth, include_in_projections,
    }))
    return c.json({
      historical, projection, categories: wealthCategories, assets,
      alternatives: { conservative: alternative(scenarioRates.conservative), aggressive: alternative(scenarioRates.aggressive) },
    } satisfies ProjectionComparison)
  }
  return c.json({ historical, projection })
})

export default router
