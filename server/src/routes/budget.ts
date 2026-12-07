import { createHash } from 'node:crypto'
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { zValidator } from '@hono/zod-validator'
import { z } from 'zod'
import { budgetMonth } from '../calc/budget.js'
import { budgetSchema, emptyBudget } from '../models/budget.js'
import type { Budget } from '../models/budget.js'
import { monthSchema } from '../models/fields.js'
import { mutateDb, readDb } from '../storage/index.js'
import { zodErrorHook as hook } from '../util/zodHook.js'

const router = new Hono()
const save = z.object({ revision: z.string().regex(/^[0-9a-f]{64}$/), budget: budgetSchema }).strict()

function state(budget: Budget) {
  const revision = createHash('sha256').update(JSON.stringify(budget)).digest('hex')
  return { revision, budget }
}

router.get('/', async c => {
  const db = await readDb()
  return c.json(state(budgetSchema.parse(db.budget ?? emptyBudget())))
})

router.put('/', zValidator('json', save, hook), async c => {
  const { revision, budget } = c.req.valid('json')
  const next = state(budget)
  await mutateDb(db => {
    const current = state(budgetSchema.parse(db.budget ?? emptyBudget()))
    if (next.revision === current.revision) return
    if (revision !== current.revision) throw new HTTPException(409, { message: 'Budget changed. Reload before saving.' })
    const rules = new Map(budget.rules.map(rule => [rule.id, rule]))
    for (const previous of current.budget.rules) {
      const rule = rules.get(previous.id)
      if (!rule || rule.frequency !== previous.frequency || rule.revisions[0].effective_from !== previous.revisions[0].effective_from) {
        throw new HTTPException(400, { message: 'Retain the rule id, starting month and frequency. Use end_from to end a rule.' })
      }
      const effectiveMonths = new Set(rule.revisions.map(r => r.effective_from))
      if (previous.revisions.some(r => !effectiveMonths.has(r.effective_from))) {
        throw new HTTPException(400, { message: 'Retain existing effective months when editing a rule' })
      }
    }
    return { ...db, budget }
  }, { action: 'budget.update', meta: { rules: budget.rules.length, one_offs: budget.one_offs.length } })
  return c.json(next)
})

router.get('/months/:month', zValidator('param', z.object({ month: monthSchema }), hook), async c => {
  const db = await readDb()
  return c.json(budgetMonth(budgetSchema.parse(db.budget ?? emptyBudget()), c.req.valid('param').month))
})

export default router
