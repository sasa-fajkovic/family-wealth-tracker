import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { bodyLimit } from 'hono/body-limit'
import { zValidator } from '@hono/zod-validator'
import { z } from 'zod'
import type { Database, DataPoint } from '../models/index.js'
import { apply, changeSchema, emptyLedger, hash, ledgerSchema, upload } from '../models/review.js'
import { monthSchema } from '../models/fields.js'
import { budgetState } from '../calc/budgetState.js'
import { editLedger } from '../calc/ledger.js'
import { monthReview } from '../calc/monthReview.js'
import { plannedRows } from '../calc/plannedRows.js'
import { applyStatement, choicesHash, previewStatement } from '../calc/statementReview.js'
import { digest } from '../util/digest.js'
import { mutateDb, readDbAndDataPoints } from '../storage/index.js'
import { noQuery, zodErrorHook as hook } from '../util/zodHook.js'

const router = new Hono()
const edit = z.object({ revision: hash, change: changeSchema }).strict()
const stale = () => new HTTPException(409, { message: 'Plan or review changed. Reload and review before applying.' })

function state(db: Database, points: readonly DataPoint[]) {
  const ledger = ledgerSchema.parse(db.review ?? emptyLedger())
  const revision = digest([budgetState(db, points).revision, db.persons.map(p => p.id).sort(), ledger])
  return { revision, ledger }
}

router.get('/', noQuery, async c => {
  const { db, dataPoints } = await readDbAndDataPoints()
  return c.json(state(db, dataPoints))
})
router.get('/months/:month', zValidator('param', z.object({ month: monthSchema }), hook), noQuery, async c => {
  const { db, dataPoints } = await readDbAndDataPoints()
  const { revision, ledger } = state(db, dataPoints)
  return c.json({ revision, ...monthReview(plannedRows(db, dataPoints), ledger, c.req.valid('param').month) })
})

router.patch('/', zValidator('json', edit, hook), async c => {
  const { revision, change } = c.req.valid('json')
  let result!: ReturnType<typeof state>
  await mutateDb((db, points) => {
    const current = state(db, points)
    try { editLedger(current.ledger, change, plannedRows(db, points)) }
    catch (error) {
      if (current.revision !== revision) throw stale()
      throw error
    }
    const updated = { ...db, review: current.ledger }
    result = state(updated, points)
    if (result.revision === current.revision) return
    if (current.revision !== revision) throw stale()
    return updated
  }, { action: 'review.edit', meta: { kind: change.kind } })
  return c.json(result)
})

router.use('/statements/*', bodyLimit({ maxSize: 16 * 1024 * 1024, onError: c => c.json({ error: 'Statement request exceeds 16 MiB' }, 413) }))
router.post('/statements/preview', zValidator('json', upload, hook), async c => {
  const { db, dataPoints } = await readDbAndDataPoints()
  const { revision, ledger } = state(db, dataPoints)
  return c.json({ revision, ...previewStatement(c.req.valid('json'), db, ledger, plannedRows(db, dataPoints)) })
})
router.post('/statements/apply', zValidator('json', apply, hook), async c => {
  const input = c.req.valid('json')
  let result!: ReturnType<typeof state>
  await mutateDb((db, points) => {
    const current = state(db, points)
    const plan = plannedRows(db, points)
    const preview = previewStatement(input, db, current.ledger, plan)
    if (preview.fingerprint !== input.fingerprint) throw new HTTPException(409, { message: 'Statement does not match preview' })
    const prior = current.ledger.imports.find(b => b.id === input.fingerprint)
    if (prior) {
      if (prior.choices_hash !== choicesHash(input)) throw new HTTPException(409, { message: 'Statement already applied. Edit the existing sources to correct them.' })
      result = current
      return
    }
    if (current.revision !== input.revision) throw stale()
    applyStatement(input, plan, current.ledger, preview)
    const updated = { ...db, review: current.ledger }
    result = state(updated, points)
    return updated
  }, { action: 'review.statement.apply', meta: { provider: input.provider, rows: input.choices.length } })
  return c.json(result)
})

export default router
