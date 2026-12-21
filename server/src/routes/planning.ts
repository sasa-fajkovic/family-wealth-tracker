import type { PlanState } from '../../../contracts/planning.js'
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { zValidator } from '@hono/zod-validator'
import { z } from 'zod'
import { simulate } from '../calc/planning.js'
import { resolveInclusion } from '../calc/inclusion.js'
import { emptyBudget } from '../models/budget.js'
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
router.get('/', async c => {
  const db = await readDb()
  const current_month = deriveMonthBounds([]).currentMonth
  const budget = db.budget ?? emptyBudget()
  return c.json({ revision: digest(db.planning ?? null), plan: db.planning ?? defaultPlanning(current_month), current_month,
    persons: db.persons.map(({ id, name }) => ({ id, name })),
    cash_options: db.assets.filter(a => {
      const cat = db.categories.find(c => c.id === a.category_id)
      return cat?.type === 'asset' && resolveInclusion(a, cat).effective_include_in_current_wealth
    }).map(a => ({ id: a.id, label: a.name, owner_id: a.person_id })),
    sources: [...budget.rules.map(r => ({ key: 'rule:' + r.id, label: r.revisions[r.revisions.length - 1].label,
      income_rule: r.revisions.some(r => r.bucket === 'income') })), ...budget.one_offs.map(o => ({ key: 'one-off:' + o.id, label: o.label, income_rule: false }))],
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
