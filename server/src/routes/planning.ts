import type { PlanState } from '../../../contracts/planning.js'
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { zValidator } from '@hono/zod-validator'
import { z } from 'zod'
import { plannedMonths } from '../calc/budgetState.js'
import { simulate } from '../calc/planning.js'
import { resolveInclusion } from '../calc/inclusion.js'
import { isActiveItem } from '../shared/household.js'
import { defaultPlanning, planningSchema, validatePlanningOwners, validateRentSource } from '../models/planning.js'
import { idSchema } from '../models/fields.js'
import type { Database } from '../models/index.js'
import type { Planning } from '../models/planning.js'
import { mutateDb, readDb, readDbAndDataPoints } from '../storage/index.js'
import { digest } from '../util/digest.js'
import { deriveMonthBounds } from '../util/monthBounds.js'
import { zodErrorHook as hook } from '../util/zodHook.js'

const router = new Hono()
const preview = z.object({ plan: planningSchema, owner_id: idSchema.nullable().optional() }).strict()
const save = z.object({ revision: z.string().regex(/^[0-9a-f]{64}$/), plan: planningSchema }).strict()
function check(plan: Planning, db: Database) {
  validatePlanningOwners(plan, db)
  validateRentSource(plan, db)
  if (plan.as_of > deriveMonthBounds([]).currentMonth) throw new RangeError('Opening month must be current or earlier')
}

function budgetSources(db: Database, plan: Planning): PlanState['sources'] {
  const months = Object.entries(db.budget?.months ?? {}).sort(([a], [b]) => a.localeCompare(b))
  const base = plannedMonths(db.budget?.months ?? {}).filter(month => month <= plan.as_of).at(-1) ?? ''
  const kinds = new Map(db.categories.map(category => [category.id, category.type]))
  const sources = new Map<string, PlanState['sources'][number] & { current: boolean }>()
  for (const item of db.assets) {
    if (kinds.get(item.category_id) === 'cash-inflow') {
      sources.set('income:' + item.id, { key: 'income:' + item.id, label: item.name, income: true, current: isActiveItem(item, plan.as_of) })
    }
  }
  const debts = new Map(db.assets.filter(item => kinds.get(item.category_id) === 'liability').map(item => [item.id, item.name]))
  for (const [month, { costs, wealth }] of months) {
    for (const [key, label] of [...costs.map(line => ['cost:' + line.id, line.name]), ...wealth.map(line => ['wealth:' + line.asset_id, debts.get(line.asset_id)])]) {
      if (key && label) sources.set(key, { key, label, income: false, current: month >= base })
    }
  }
  for (const { id, name } of db.budget?.repeats?.costs ?? []) sources.set('cost:' + id, { key: 'cost:' + id, label: name, income: false, current: true })
  const chosen = new Set([...plan.excluded_budget_sources, ...plan.budget_owners.map(entry => entry.source), 'income:' + plan.property.rent_asset_id])
  return [...sources.values()].flatMap(({ current, ...source }) => current || chosen.has(source.key) ? [source] : [])
}

router.get('/', async c => {
  const db = await readDb()
  const current_month = deriveMonthBounds([]).currentMonth
  const plan = db.planning ?? defaultPlanning(current_month)
  return c.json({ revision: digest(db.planning ?? null), plan, current_month,
    persons: db.persons.map(({ id, name }) => ({ id, name })),
    cash_options: db.assets.filter(a => {
      const cat = db.categories.find(c => c.id === a.category_id)
      return cat?.type === 'asset' && resolveInclusion(a, cat).effective_include_in_current_wealth
    }).map(a => ({ id: a.id, label: a.name, owner_id: a.person_id })),
    sources: budgetSources(db, plan),
  } satisfies PlanState)
})
router.post('/preview', zValidator('json', preview, hook), async c => {
  const { plan, owner_id } = c.req.valid('json')
  const { db, dataPoints } = await readDbAndDataPoints()
  check(plan, db)
  return c.json(simulate(db, dataPoints, plan, owner_id))
})
router.put('/', zValidator('json', save, hook), async c => {
  const { plan, revision } = c.req.valid('json')
  const { db, dataPoints } = await readDbAndDataPoints()
  check(plan, db)
  simulate(db, dataPoints, plan)
  const next = digest(plan)
  await mutateDb(current => {
    check(plan, current)
    const previous = digest(current.planning ?? null)
    if (previous === next) return
    if (previous !== revision) throw new HTTPException(409, { message: 'Scenario changed. Reload before saving.' })
    return { ...current, planning: plan }
  }, { action: 'planning.update' })
  return c.json({ plan, revision: next })
})
export default router
