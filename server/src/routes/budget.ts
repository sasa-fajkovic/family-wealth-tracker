import type { BudgetMonthAction, IncomeReceipt, BudgetSave, MonthActionMode } from '../../../contracts/budget.js'
import { randomUUID } from 'node:crypto'
import { bodyLimit } from 'hono/body-limit'
import { MAX_YAML_BYTES } from '../storage/yaml.js'
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { zValidator } from '@hono/zod-validator'
import { z } from 'zod'
import { applyMonthAction, InvalidMonthSelection } from '../calc/budgetActions.js'
import type { BudgetSnapshot } from '../../../contracts/budget.js'
import type { Database } from '../models/index.js'
import { validateBudgetLinks, ValidationError } from '../models/validation.js'
import { linkBudgetItems } from '../calc/expenseItems.js'
import { budgetLinks } from '../calc/budgetLinks.js'
import { budgetState as state } from '../calc/budgetState.js'
import { budgetMonth, monthPlan, monthPayments } from '../calc/budget.js'
import { budgetOverview, recentPlan } from '../calc/budgetOverview.js'
import { budgetSchema, emptyBudget } from '../models/budget.js'
import type { Budget } from '../models/budget.js'
import { idSchema, monthSchema } from '../models/fields.js'
import { mutateDataPoints, mutateDb, readDb, readDbAndDataPoints } from '../storage/index.js'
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

function checkLinks(db: Database, budget: Budget) {
  const archived = new Set(db.assets.filter(asset => asset.archived).map(asset => asset.id))
  for (const rule of budget.rules) {
    if (!rule.asset_id || !archived.has(rule.asset_id)) continue
    const old = db.budget?.rules.find(r => r.id === rule.id && r.asset_id === rule.asset_id)
    if (!old?.end_from || !rule.end_from || rule.end_from > old.end_from) {
      throw new HTTPException(400, { message: 'Restore this income source before adding it to the budget.' })
    }
  }
  try {
    validateBudgetLinks({ ...db, budget })
  } catch (error) {
    if (error instanceof ValidationError) throw new HTTPException(400, { message: error.issues[0].message })
    throw error
  }
}

router.get('/', async c => {
  const db = await readDb()
  return c.json(state(db.budget))
})

router.put('/', bodyLimit({ maxSize: MAX_YAML_BYTES }), zValidator('json', save, hook), async c => {
  const { revision, budget, delete_pocket_id, delete_rule_id } = c.req.valid('json')
  let next = state(budget)
  await mutateDb(db => {
    const current = state(db.budget)
    if (next.revision === current.revision) return
    if (revision !== current.revision) throw new HTTPException(409, { message: 'Budget changed. Reload before saving.' })
    if (delete_rule_id) {
      const rules = current.budget.rules.filter(rule => rule.id !== delete_rule_id)
      if (delete_pocket_id || rules.length === current.budget.rules.length || state({ ...current.budget, rules }).revision !== next.revision) {
        throw new HTTPException(400, { message: 'Remove only the recurring rule selected for deletion.' })
      }
      return { ...db, budget }
    }
    checkLinks(db, budget)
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
    const updated = linkBudgetItems(db, budget)
    next = state(updated.budget)
    return updated
  }, { action: 'budget.update', meta: { rules: budget.rules.length, one_offs: budget.one_offs.length, pockets: budget.pockets?.length ?? 0, delete_pocket_id, delete_rule_id } })
  return c.json(next)
})

router.post('/month-action', zValidator('json', monthAction, hook), async c => {
  const action = c.req.valid('json')
  const transform = (db: Database) => {
    const current = state(db.budget)
    if (action.revision !== current.revision) throw new HTTPException(409, { message: 'Budget changed. Reload before saving.' })
    if (action.kind === 'copy' && action.mode === 'apply') {
      const source = monthPlan(current.budget, action.from)
      if (!source.occurrences.length && !source.pockets.length) {
        throw new HTTPException(400, { message: 'This month has no entries to copy. Choose another month.' })
      }
    }
    try {
      const result = applyMonthAction(current.budget, action)
      checkLinks(db, result)
      return result
    } catch (error) {
      if (error instanceof InvalidMonthSelection) throw new HTTPException(400, { message: error.message })
      if (error instanceof z.ZodError) throw new HTTPException(400, { message: error.issues[0].message })
      throw error
    }
  }
  if (action.mode === 'preview') {
    const { db, dataPoints } = await readDbAndDataPoints()
    return c.json(budgetMonth(transform(db), action.month, budgetLinks(db, dataPoints)))
  }
  let result: ReturnType<typeof budgetMonth>
  await mutateDb((db, points) => {
    const budget = transform(db)
    result = budgetMonth(budget, action.month, budgetLinks(db, points))
    return linkBudgetItems(db, budget)
  }, { action: 'budget.' + action.kind, meta: { month: action.month,
    ...(action.kind === 'copy' && { from: action.from, carry: action.carry }) } })
  return c.json(result!)
})

router.get('/months/:month', zValidator('param', z.object({ month: monthSchema }), hook), async c => {
  const { db, dataPoints } = await readDbAndDataPoints()
  const resolve = budgetLinks(db, dataPoints)
  const budget = budgetSchema.parse(db.budget ?? emptyBudget())
  const requested = c.req.valid('param').month
  if (c.req.query('include') === 'overview') return c.json(budgetOverview(budget, requested, resolve))
  const month = budgetMonth(budget, requested, resolve)
  if (c.req.query('include') !== 'state') return c.json(month)
  const snapshot: BudgetSnapshot = { state: state(budget), month }
  if (!month.occurrences.length && !month.pockets.length) snapshot.copy_from = recentPlan(budget, requested)
  return c.json(snapshot)
})

const receipt = z.object({
  revision: save.shape.revision, rule_id: idSchema, month: monthSchema,
  amount_cents: z.int().refine(cents => Math.round(cents / 100 * 100) === cents, 'Enter a smaller amount.'),
  previous: z.object({ id: z.string().min(1), updated_at: z.string().datetime({ offset: true }) }).strict().nullable(),
}).strict() satisfies z.ZodType<IncomeReceipt>

router.post('/receipt', zValidator('json', receipt, hook), async c => {
  const { revision, rule_id, month, amount_cents, previous } = c.req.valid('json')
  await mutateDataPoints((points, db) => {
    const current = state(db.budget)
    if (revision !== current.revision) throw new HTTPException(409, { message: 'Budget changed. Reload before recording income.' })
    const rule = current.budget.rules.find(rule => rule.id === rule_id)
    const asset = db.assets.find(asset => asset.id === rule?.asset_id)
    const row = monthPayments(current.budget, month).find(row => row.source !== 'one-off' && row.source_id === rule_id)
    if (!asset || asset.archived || row?.bucket !== 'income') {
      throw new HTTPException(400, { message: 'Choose a linked, active income source for this month.' })
    }
    const matches = points.filter(p => p.asset_id === asset.id && p.year_month === month)
    const existing = matches[0]
    if (matches.length > 1 || previous?.id !== existing?.id || previous?.updated_at !== existing?.updated_at) {
      throw new HTTPException(409, { message: 'Income changed in Balances. Reload before recording a new amount.' })
    }
    const value = amount_cents / 100
    const now = new Date().toISOString()
    if (existing) return points.map(p => p === existing ? { ...p, value, updated_at: now } : p)
    return [...points, { id: randomUUID(), asset_id: asset.id, year_month: month, value, created_at: now, updated_at: now }]
  }, { action: 'budget.receipt', meta: { rule_id, month } })
  return c.json({ success: true })
})

export default router
