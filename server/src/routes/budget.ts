import { randomUUID } from 'node:crypto'
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { zValidator } from '@hono/zod-validator'
import { z } from 'zod'
import type { CostEdit, MonthCopy, MonthEdit, Movement, Pocket, PocketInput, PocketPatch } from '../../../contracts/budget.js'
import { budgetMonth, budgetOverview, pocketHistory } from '../calc/budget.js'
import { readBudget } from '../calc/budgetData.js'
import { checkMove, clearMonth, copyMonth, newPocket, patchMonth, withBudget, type Household } from '../calc/budgetEdit.js'
import { budgetState } from '../calc/budgetState.js'
import { movesItem } from '../calc/moveBalances.js'
import { usedMonths } from '../calc/pockets.js'
import { currentMonth } from '../calc/utils.js'
import { centsSchema, costsOf, dateSchema, daySchema, emptyBudget, movementInput, paymentSchema, type Budget } from '../models/budget.js'
import { colorSchema, displayName, iconSchema, idSchema, monthSchema, revisionSchema } from '../models/fields.js'
import { mutateDb, mutateDbAndDataPoints, readDb, readDbAndDataPoints } from '../storage/index.js'
import { created } from '../util/responses.js'
import { noQuery, zodErrorHook as hook } from '../util/zodHook.js'

const router = new Hono()
const monthParam = zValidator('param', z.object({ month: monthSchema }), hook)
const idParam = zValidator('param', z.object({ id: idSchema }), hook)
const amount = centsSchema.nullable()
const day = daySchema.nullable().optional()
const note = z.string().trim().nullable().optional()
const repeat = z.object({ every: z.literal([0, 1, 2, 3, 6, 12, 24]), first: monthSchema.optional() }).strict().optional()
const later = z.literal(true).optional()
type MoveInput = z.infer<typeof movementInput>

function changesSchedule({ amount_cents, repeat, later }: Pick<CostEdit, 'amount_cents' | 'repeat' | 'later'>) {
  return amount_cents === null ? !repeat : !later || repeat?.every === 0
}
function changesAmount(edit: CostEdit) {
  return edit.later && typeof edit.amount_cents === 'number' && edit.id !== undefined && Object.keys(edit).length === 3
}
const wrongSchedule = 'Use later only to remove or stop a line, and repeat only to keep it.'

export const monthEdit = z.object({
  revision: revisionSchema.optional(),
  income: z.array(z.object({ asset_id: idSchema, amount_cents: amount.optional(), day, note, repeat, later }).strict().refine(changesSchedule, wrongSchedule)).optional(),
  costs: z.array(z.object({
    id: idSchema.optional(), name: displayName.optional(), category_id: idSchema.optional(), category: displayName.optional(),
    amount_cents: amount.optional(), day, note, icon: iconSchema.nullable().optional(),
    person_id: idSchema.nullable().optional(), property_id: idSchema.nullable().optional(), payment: paymentSchema.nullable().optional(),
    repeat, pocket_id: idSchema.nullable().optional(), pocket: displayName.optional(), share_cents: centsSchema.positive().optional(), later, skip: z.boolean().optional(), add: z.literal(true).optional(), reopen: z.literal(true).optional(),
  }).strict().refine(row => changesSchedule(row) || changesAmount(row), 'Use later only to remove or stop a cost or with only its id and a new amount, and repeat only to keep it.')
    .refine(row => row.skip === undefined || (row.id && Object.keys(row).length === 2), 'Use skip only together with the id of a cost.')
    .refine(row => !row.reopen || (row.id && Object.keys(row).length === 2), 'Use reopen only together with the id of a cost.')
    .refine(row => !row.add || (row.id && typeof row.amount_cents === 'number' && !row.repeat && !row.later), 'Use add only with the id of a cost and an amount, and without repeat or later.')).optional(),
  pockets: z.array(z.object({ pocket_id: idSchema.optional(), pocket: displayName.optional(), amount_cents: amount.optional(), day, note }).strict()).optional(),
  wealth: z.array(z.object({ asset_id: idSchema, amount_cents: amount.optional(), day, note }).strict()).optional(),
}).strict() satisfies z.ZodType<MonthEdit>
export const monthCopy = z.object({ revision: revisionSchema, from: monthSchema }).strict() satisfies z.ZodType<MonthCopy>
export const pocketInput = z.object({
  name: displayName, description: z.string().trim().optional(), icon: iconSchema.optional(), icon_color: colorSchema.optional(), person_id: idSchema.optional(),
  pays_bills: z.literal(true).optional(), open_from: monthSchema.optional(), starting: z.object({ date: dateSchema, amount_cents: centsSchema }).strict().optional(),
}).strict() satisfies z.ZodType<PocketInput>
export const pocketPatch = z.object({
  name: displayName.optional(), description: note, icon: iconSchema.nullable().optional(), icon_color: colorSchema.nullable().optional(),
  person_id: idSchema.nullable().optional(), pays_bills: z.literal(true).nullable().optional(), open_from: monthSchema.optional(), closed_at: monthSchema.nullable().optional(),
}).strict() satisfies z.ZodType<PocketPatch>

type Audit = { action: string; meta: Record<string, unknown> }

function checkRevision(expected: string | undefined, { db, points }: Household) {
  if (expected && expected !== budgetState(db, points).revision) {
    throw new HTTPException(409, { message: 'Budget changed. Reload before saving.' })
  }
}

async function saveMonth(month: string, change: (household: Household) => Household, audit: Audit) {
  const { db, points } = await mutateDbAndDataPoints((db, points) => change({ db, points }), audit)
  return budgetMonth(readBudget(db, points), month)
}

router.get('/', noQuery, async c => {
  const { db, dataPoints } = await readDbAndDataPoints()
  return c.json(budgetState(db, dataPoints))
})

router.get('/overview', zValidator('query', z.object({ month: monthSchema }).strict(), hook), async c => {
  const { db, dataPoints } = await readDbAndDataPoints()
  return c.json(budgetOverview(readBudget(db, dataPoints), c.req.valid('query').month))
})

router.get('/months/:month', monthParam, noQuery, async c => {
  const { db, dataPoints } = await readDbAndDataPoints()
  return c.json(budgetMonth(readBudget(db, dataPoints), c.req.valid('param').month))
})

router.patch('/months/:month', monthParam, zValidator('json', monthEdit, hook), async c => {
  const { month } = c.req.valid('param')
  const { revision: expected, ...edit } = c.req.valid('json')
  const lines = Object.fromEntries(Object.entries(edit).map(([key, rows]) => [key, rows.length]))
  return c.json(await saveMonth(month, household => {
    checkRevision(expected, household)
    return patchMonth(household, month, edit)
  }, { action: 'budget.edit', meta: { month, ...lines } }))
})

router.post('/months/:month/preview', monthParam, zValidator('json', monthEdit, hook), async c => {
  const { month } = c.req.valid('param')
  const { revision: expected, ...edit } = c.req.valid('json')
  const { db, dataPoints: points } = await readDbAndDataPoints()
  checkRevision(expected, { db, points })
  const changed = patchMonth({ db, points }, month, edit)
  return c.json(budgetMonth(readBudget(changed.db, changed.points), month))
})

router.post('/months/:month/copy', monthParam, zValidator('json', monthCopy, hook), async c => {
  const { month } = c.req.valid('param')
  const { revision: expected, from } = c.req.valid('json')
  return c.json(await saveMonth(month, household => {
    checkRevision(expected, household)
    return copyMonth(household, month, from)
  }, { action: 'budget.copy', meta: { month, from } }))
})

router.post('/months/:month/clear', monthParam, zValidator('json', monthCopy.pick({ revision: true }), hook), async c => {
  const { month } = c.req.valid('param')
  return c.json(await saveMonth(month, household => {
    checkRevision(c.req.valid('json').revision, household)
    return { ...household, db: clearMonth(household.db, month) }
  }, { action: 'budget.clear', meta: { month } }))
})

function bookedAt(move: MoveInput, previous?: Movement) {
  if (!movesItem(move)) return {}
  const booked_at = previous && movesItem(previous) ? previous.booked_at : new Date().toISOString()
  return booked_at ? { booked_at } : {}
}

async function saveMove(id: string, input: MoveInput, existing: boolean) {
  let move!: Movement
  await mutateDb(db => {
    checkMove(db, input)
    return withBudget(db, ({ movements }) => {
      const previous = existing ? movements.find(m => m.id === id) : undefined
      if (existing && !previous) throw new HTTPException(404, { message: 'Move not found' })
      move = { id, ...input, ...bookedAt(input, previous) }
      return { movements: existing ? movements.map(m => m.id === id ? move : m) : [...movements, move] }
    })
  }, { action: existing ? 'budget.move.update' : 'budget.move.create', meta: { id } })
  return move
}

const moveBody = zValidator('json', movementInput, hook)

router.post('/movements', moveBody, async c => {
  const move = await saveMove(randomUUID(), c.req.valid('json'), false)
  return created(c, move.id, move)
})

router.get('/movements/:id', idParam, noQuery, async c => {
  const move = (await readDb()).budget?.movements.find(m => m.id === c.req.valid('param').id)
  if (!move) throw new HTTPException(404, { message: 'Move not found' })
  return c.json(move)
})

router.put('/movements/:id', idParam, moveBody, async c =>
  c.json(await saveMove(c.req.valid('param').id, c.req.valid('json'), true)))

router.delete('/movements/:id', idParam, async c => {
  const { id } = c.req.valid('param')
  await mutateDb(db => withBudget(db, ({ movements }) => {
    if (!movements.some(m => m.id === id)) throw new HTTPException(404, { message: 'Move not found' })
    return { movements: movements.filter(m => m.id !== id) }
  }), { action: 'budget.move.delete', meta: { id } })
  return c.body(null, 204)
})

function checkName(pockets: Pocket[], { id, name }: Pocket) {
  if (pockets.some(p => p.id !== id && p.name.toLowerCase() === name.toLowerCase())) {
    throw new HTTPException(409, { message: 'A pocket with this name already exists.' })
  }
}

function checkPeriod(budget: Budget, { id, open_from, closed_at }: Pocket) {
  const { first, last } = usedMonths(budget, id)
  const refuse = (message: string) => { throw new HTTPException(400, { message }) }
  if (closed_at && closed_at < open_from) refuse('"Closed at" cannot be before "Open from".')
  if (first && first < open_from) refuse(`This pocket has money in ${first}. Set "Open from" to that month or earlier.`)
  if (closed_at && budget.repeats?.costs.some(line => line.pocket_id === id)) refuse('Bills are paid from this pocket. Change them first.')
  if (closed_at && last && last > closed_at) refuse(`This pocket has an amount, a move or a cost in ${last}. Close it in that month or later, or remove that entry first.`)
}

function pocketOf(pockets: Pocket[], id: string) {
  const pocket = pockets.find(p => p.id === id)
  if (!pocket) throw new HTTPException(404, { message: 'Pocket not found' })
  return pocket
}

router.get('/pockets', noQuery, async c => c.json((await readDb()).budget?.pockets ?? []))

router.get('/pockets/:id', idParam, noQuery, async c => c.json(pocketOf((await readDb()).budget?.pockets ?? [], c.req.valid('param').id)))

router.post('/pockets', zValidator('json', pocketInput, hook), async c => {
  const { starting, description, ...input } = c.req.valid('json')
  const [first] = [currentMonth(), ...starting ? [starting.date.slice(0, 7)] : []].sort()
  const fields = { ...input, ...(description && { description }), open_from: input.open_from ?? first }
  let pocket!: Pocket
  await mutateDb(db => withBudget(db, ({ pockets, movements }) => {
    pocket = newPocket(pockets, fields)
    checkName(pockets, pocket)
    const saved: Movement[] = starting?.amount_cents
      ? [{ id: randomUUID(), date: starting.date, from: { kind: 'existing' }, to: { kind: 'pocket', id: pocket.id }, amount_cents: starting.amount_cents, note: '' }] : []
    return { pockets: [...pockets, pocket], movements: [...movements, ...saved] }
  }), { action: 'budget.pocket.create', meta: { name: fields.name } })
  return created(c, pocket.id, pocket)
})

router.patch('/pockets/:id', idParam, zValidator('json', pocketPatch, hook), async c => {
  const { id } = c.req.valid('param')
  const patch = c.req.valid('json')
  let pocket!: Pocket
  await mutateDb(db => {
    const budget = db.budget ?? emptyBudget()
    const current = pocketOf(budget.pockets, id)
    pocket = Object.fromEntries(Object.entries({ ...current, ...patch }).filter(([, value]) => value !== null && value !== '')) as unknown as Pocket
    checkPeriod(budget, pocket)
    checkName(budget.pockets, pocket)
    return withBudget(db, ({ pockets }) => ({ pockets: pockets.map(p => p.id === id ? pocket : p) }))
  }, { action: 'budget.pocket.update', meta: { id, fields: Object.keys(patch) } })
  return c.json(pocket)
})

router.delete('/pockets/:id', idParam, async c => {
  const { id } = c.req.valid('param')
  await mutateDb(db => withBudget(db, ({ pockets, months, movements, repeats }) => {
    pocketOf(pockets, id)
    const entries = Object.values(months)
    const lines = entries.flatMap(({ pockets }) => pockets.filter(line => line.amount_cents))
    const bills = [...entries.flatMap(costsOf), ...repeats?.costs ?? []]
    if ([...lines, ...bills].some(line => line.pocket_id === id) || movements.some(({ from, to }) => [from, to].some(end => end.kind === 'pocket' && end.id === id))) {
      throw new HTTPException(409, { message: 'Close this pocket instead. It has budget history.' })
    }
    return {
      pockets: pockets.filter(p => p.id !== id),
      months: Object.fromEntries(Object.entries(months).map(([month, entries]) =>
        [month, { ...entries, pockets: entries.pockets.filter(line => line.pocket_id !== id) }])),
    }
  }), { action: 'budget.pocket.delete', meta: { id } })
  return c.body(null, 204)
})

router.get('/pockets/:id/history', idParam, noQuery, async c => {
  const { db, dataPoints } = await readDbAndDataPoints()
  const history = pocketHistory(readBudget(db, dataPoints), c.req.valid('param').id)
  if (!history) throw new HTTPException(404, { message: 'Pocket not found' })
  return c.json(history)
})

export default router
