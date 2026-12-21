// server/src/routes/summary.ts
import { Hono } from 'hono'
import { zValidator } from '@hono/zod-validator'
import { z } from 'zod'
import { readDbAndDataPoints } from '../storage/index.js'
import { resolveInclusion } from '../calc/inclusion.js'
import { monthRange } from '../calc/utils.js'
import { getRangeBounds } from '../calc/ranges.js'
import { ObservationIndex } from '../calc/observations.js'
import { aggregateSummary, observationCoverage } from '../calc/summary.js'
import { deriveMonthBounds } from '../util/monthBounds.js'
import { zodErrorHook as hook } from '../util/zodHook.js'
import type { SummaryOptions } from '../../../contracts/insights.js'
import { monthSchema } from '../models/fields.js'
import type { Database, DataPoint } from '../models/index.js'

const router = new Hono()

// SUM-01: accepted range values — zod enum enforces the allowlist
const rangeValues = ['ytd', '6m', '1y', '2y', '3y', '5y', '10y', 'max'] as const
const querySchema = z.object({
  range: z.enum(rangeValues).default('1y'),
  person: z.string().optional(),
  as_of: monthSchema.optional(),
  tracking: z.string().optional(),  // 'true' = cash-inflow view (cash-inflow categories only)
  planned: z.string().optional(),   // 'true' = extend timelines past today to the last planned data point
})

export function summarize(db: Database, dataPoints: DataPoint[], { range, person, tracking, planned, asOf }: SummaryOptions) {
  const trackingMode = tracking === true

  // Filter categories by tracking mode: wealth view shows asset+liability; cash-inflow view shows only cash-inflow
  const relevantCategories = db.categories.filter(cat =>
    trackingMode ? cat.type === 'cash-inflow' : cat.type !== 'cash-inflow' && cat.type !== 'expense',
  )
  const categoriesById = new Map(relevantCategories.map(cat => [cat.id, cat]))
  const filteredAssets = db.assets.filter(asset => {
    const category = categoriesById.get(asset.category_id)
    return category && (!person || asset.person_id === person)
      && (trackingMode || resolveInclusion(asset, category).effective_include_in_current_wealth)
  })

  const filteredAssetIds = new Set(filteredAssets.map(a => a.id))
  const relevantDPs = dataPoints.filter(dp => filteredAssetIds.has(dp.asset_id))

  const { latestMonth, earliestMonth, currentMonth: today } = deriveMonthBounds(relevantDPs)
  const currentMonth = asOf && asOf < today ? asOf : today

  const { startYM, endYM } = getRangeBounds(range, latestMonth, earliestMonth, currentMonth)
  const months = monthRange(startYM, !asOf && planned && latestMonth > endYM ? latestMonth : endYM)
  const observations = new ObservationIndex(dataPoints)
  const monthlyAssets = db.assets.filter(asset => (!person || asset.person_id === person)
    && (!asset.show_from || asset.show_from <= currentMonth) && (!asset.show_until || asset.show_until >= currentMonth))
  const monthly_coverage = observationCoverage(monthlyAssets, db.categories, observations, currentMonth)
  const summary = aggregateSummary(filteredAssets, relevantCategories, observations, months, trackingMode ? 'flow' : 'stock', endYM)
  return { monthly_coverage, ...summary, current_month: endYM }
}

router.get('/', zValidator('query', querySchema, hook), async (c) => {
  const { range, person, tracking, planned, as_of } = c.req.valid('query')
  const { db, dataPoints } = await readDbAndDataPoints()
  return c.json(summarize(db, dataPoints, { range, person, asOf: as_of, tracking: tracking === 'true', planned: planned === 'true' }))
})

export default router
