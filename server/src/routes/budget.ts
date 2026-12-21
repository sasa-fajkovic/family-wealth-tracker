import type { BudgetMonthAction, BudgetState, BudgetSave, MonthActionMode } from '../../../contracts/budget.js'
import { createHash } from 'node:crypto'
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { zValidator } from '@hono/zod-validator'
import { z } from 'zod'
import { applyMonthAction, InvalidMonthSelection } from '../calc/budgetActions.js'
import type { BudgetSnapshot } from '../../../contracts/budget.js'
import { budgetMonth, monthPlan } from '../calc/budget.js'
import { budgetOverview, recentPlan } from '../calc/budgetOverview.js'
import { budgetSchema, emptyBudget } from '../models/budget.js'
import type { Budget } from '../models/budget.js'
import { idSchema, monthSchema } from '../models/fields.js'
import { mutateDb, readDb } from '../storage/index.js'
import { zodErrorHook as hook } from '../util/zodHook.js'

const router = new Hono()
const save = z.object({
  revision: z.string().regex(/^[0-9a-f]{64}$/), budget: budgetSchema,
  delete_rule_id: idSchema.optional(), delete_pocket_id: idSchema.optional(),
}).strict() satisfies z.ZodType<BudgetSave>

const actionFields = {
  mode: z.enum(['preview', 'apply']), revision: save.shape.revision,
  month: monthSchema.refine(month => month < '9999-12', 'Choose an earlier month'),
}
const monthAction = z.discriminatedUnion('kind', [
  z.object({ ...actionFields, kind: z.literal('clear') }).strict(),
  z.object({ ...actionFields, kind: z.literal('copy'), from: monthSchema, carry: z.boolean(), selected: z.array(z.string().min(1)).min(1).optional() }).strict(),
]).refine(action => action.kind !== 'copy' || action.from < action.month, 'Choose a previous month') satisfies z.ZodType<BudgetMonthAction & { mode: MonthActionMode }>

function state(budget: Budget): BudgetState {
  const revision = createHash('sha256').update(JSON.stringify(budget)).digest('hex')
  return { revision, budget }
}

router.get('/', async c => {
  const db = await readDb()
  return c.json(state(budgetSchema.parse(db.budget ?? emptyBudget())))
})

router.put('/', zValidator('json', save, hook), async c => {
  const { revision, budget, delete_pocket_id, delete_rule_id } = c.req.valid('json')
  const next = state(budget)
  await mutateDb(db => {
    const current = state(budgetSchema.parse(db.budget ?? emptyBudget()))
    if (next.revision === current.revision) return
    if (revision !== current.revision) throw new HTTPException(409, { message: 'Budget changed. Reload before saving.' })
    if (delete_rule_id) {
      const rules = current.budget.rules.filter(rule => rule.id !== delete_rule_id)
      if (delete_pocket_id || rules.length === current.budget.rules.length || state({ ...current.budget, rules }).revision !== next.revision) {
        throw new HTTPException(400, { message: 'Remove only the recurring rule selected for deletion.' })
      }
      return { ...db, budget }
    }
    const pockets = new Map(budget.pockets?.map(pocket => [pocket.id, pocket]))
    if (delete_pocket_id && (pockets.has(delete_pocket_id) || !current.budget.pockets?.some(p => p.id === delete_pocket_id))) {
      throw new HTTPException(400, { message: 'Remove only the pocket selected for deletion.' })
    }
    for (const previous of current.budget.pockets ?? []) {
      const pocket = pockets.get(previous.id)
      if (!pocket) {
        if (previous.id !== delete_pocket_id) throw new HTTPException(400, { message: 'Confirm which pocket to delete.' })
        if (previous.movements.length) throw new HTTPException(400, { message: 'Archive a pocket with recorded movements instead.' })
        continue
      }
      const months = new Set(pocket.targets.map(target => target.month))
      if (previous.targets.some(target => !months.has(target.month))) {
        throw new HTTPException(400, { message: 'Retain existing pocket target months.' })
      }
    }
    const rules = new Map(budget.rules.map(rule => [rule.id, rule]))
    for (const previous of current.budget.rules) {
      const rule = rules.get(previous.id)
      if (rule && rule.first_date !== previous.first_date) {
        throw new HTTPException(400, { message: 'Retain the first weekly payment date. End this rule and add a new one to change weekdays.' })
      }
      if (!rule || rule.frequency !== previous.frequency || rule.revisions[0].effective_from !== previous.revisions[0].effective_from) {
        throw new HTTPException(400, { message: 'Retain the rule id, starting month and frequency. Use end_from to end a rule.' })
      }
      const effectiveMonths = new Set(rule.revisions.map(r => r.effective_from))
      if (previous.revisions.some(r => !effectiveMonths.has(r.effective_from))) {
        throw new HTTPException(400, { message: 'Retain existing effective months when editing a rule' })
      }
    }
    return { ...db, budget }
  }, { action: 'budget.update', meta: { rules: budget.rules.length, one_offs: budget.one_offs.length, pockets: budget.pockets?.length ?? 0, delete_pocket_id, delete_rule_id } })
  return c.json(next)
})

router.post('/month-action', zValidator('json', monthAction, hook), async c => {
  const action = c.req.valid('json')
  const transform = (budget: Budget) => {
    const current = state(budgetSchema.parse(budget))
    if (action.revision !== current.revision) throw new HTTPException(409, { message: 'Budget changed. Reload before saving.' })
    if (action.kind === 'copy' && action.mode === 'apply') {
      const source = monthPlan(current.budget, action.from)
      if (!source.occurrences.length && !source.pockets.length) {
        throw new HTTPException(400, { message: 'This month has no entries to copy. Choose another month.' })
      }
    }
    try {
      return applyMonthAction(current.budget, action)
    } catch (error) {
      if (error instanceof InvalidMonthSelection) throw new HTTPException(400, { message: error.message })
      if (error instanceof z.ZodError) throw new HTTPException(400, { message: error.issues[0].message })
      throw error
    }
  }
  if (action.mode === 'preview') {
    const db = await readDb()
    return c.json(budgetMonth(transform(db.budget ?? emptyBudget()), action.month))
  }
  let result: Budget
  await mutateDb(db => {
    result = transform(db.budget ?? emptyBudget())
    return { ...db, budget: result }
  }, { action: 'budget.' + action.kind, meta: { month: action.month,
    ...(action.kind === 'copy' && { from: action.from, carry: action.carry }) } })
  return c.json(budgetMonth(result!, action.month))
})

router.get('/months/:month', zValidator('param', z.object({ month: monthSchema }), hook), async c => {
  const db = await readDb()
  const budget = budgetSchema.parse(db.budget ?? emptyBudget())
  const requested = c.req.valid('param').month
  if (c.req.query('include') === 'overview') return c.json(budgetOverview(budget, requested))
  const month = budgetMonth(budget, requested)
  if (c.req.query('include') !== 'state') return c.json(month)
  const snapshot: BudgetSnapshot = { state: state(budget), month }
  if (!month.occurrences.length && !month.pockets.length) snapshot.copy_from = recentPlan(budget, requested)
  return c.json(snapshot)
})

export default router
