// server/src/routes/summary.ts
import { Hono } from 'hono'
import { zValidator } from '@hono/zod-validator'
import { z } from 'zod'
import { readBalances } from '../storage/balances.js'
import { resolveInclusion } from '../shared/household.js'
import { monthRange } from '../calc/utils.js'
import { rangeStart } from '../calc/ranges.js'
import { ObservationIndex } from '../calc/observations.js'
import { aggregateSummary, observationCoverage } from '../calc/summary.js'
import { pocketWealth } from '../calc/pocketWealth.js'
import { deriveMonthBounds } from '../util/monthBounds.js'
import { zodErrorHook as hook } from '../util/zodHook.js'
import type { SummaryOptions } from '../../../contracts/insights.js'
import { flagSchema, monthSchema } from '../models/fields.js'
import type { Database, DataPoint } from '../models/index.js'

const router = new Hono()

// SUM-01: accepted range values — zod enum enforces the allowlist
const rangeValues = ['ytd', '6m', '1y', '2y', '3y', '5y', '10y', 'max'] as const
const querySchema = z.object({
  range: z.enum(rangeValues).default('1y'),
  person_id: z.string().optional(),
  as_of: monthSchema.optional(),
  tracking: flagSchema,  // true = cash-inflow view (cash-inflow categories only)
  planned: flagSchema,   // true = extend timelines past today to the last planned data point
}).strict()

export function summarize(db: Database, balances: DataPoint[], { range, person, tracking, planned, asOf }: SummaryOptions) {
  const trackingMode = tracking === true
  const pockets = trackingMode ? undefined : pocketWealth(db, person)
  const dataPoints = [...balances, ...pockets?.dataPoints ?? []]

  // Filter categories by tracking mode: wealth view shows asset+liability; cash-inflow view shows only cash-inflow
  const relevantCategories = [...db.categories.filter(cat =>
    trackingMode ? cat.type === 'cash-inflow' : cat.type !== 'cash-inflow' && cat.type !== 'expense',
  ), ...pockets?.categories ?? []]
  const categoriesById = new Map(relevantCategories.map(cat => [cat.id, cat]))
  const filteredAssets = [...db.assets, ...pockets?.assets ?? []].filter(asset => {
    const category = categoriesById.get(asset.category_id)
    return category && (!person || asset.person_id === person)
      && (trackingMode || resolveInclusion(asset, category).effective_include_in_current_wealth)
  })

  const filteredAssetIds = new Set(filteredAssets.map(a => a.id))
  const relevantDPs = dataPoints.filter(dp => filteredAssetIds.has(dp.asset_id))

  const pocketIds = new Set(pockets?.assets.map(({ id }) => id))
  const { latestMonth, currentMonth: today } = deriveMonthBounds(relevantDPs)
  const { earliestMonth } = deriveMonthBounds(relevantDPs.filter(({ asset_id, value }) => value || !pocketIds.has(asset_id)))
  const currentMonth = asOf && asOf < today ? asOf : today

  const start = rangeStart(range, earliestMonth, currentMonth)
  const months = monthRange(start, !asOf && planned && latestMonth > currentMonth ? latestMonth : currentMonth)
  const observations = new ObservationIndex(dataPoints.map(dp => pocketIds.has(dp.asset_id) && dp.year_month < earliestMonth ? { ...dp, year_month: earliestMonth } : dp))
  const monthlyAssets = db.assets.filter(asset => !person || asset.person_id === person)
  const monthly_coverage = observationCoverage(monthlyAssets, db.categories, observations, currentMonth)
  const summary = aggregateSummary(filteredAssets, relevantCategories, observations, months, trackingMode ? 'flow' : 'stock', currentMonth)
  return { monthly_coverage, ...summary, current_month: currentMonth }
}

router.get('/', zValidator('query', querySchema, hook), async (c) => {
  const { range, person_id, tracking, planned, as_of } = c.req.valid('query')
  const { db, dataPoints } = await readBalances()
  return c.json(summarize(db, dataPoints, { range, person: person_id, asOf: as_of, tracking, planned }))
})

export default router
