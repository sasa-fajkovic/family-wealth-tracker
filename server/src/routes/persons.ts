import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { zValidator } from '@hono/zod-validator'
import { z } from 'zod'
import { readDb, mutateDb } from '../storage/index.js'
import type { Person } from '../models/index.js'
import { costLines, distinctCosts } from '../models/budget.js'
import { displayName } from '../models/validation.js'
import { uniqueId } from '../calc/categories.js'
import { toSlug } from '../shared/slug.js'
import { created } from '../util/responses.js'
import { invalidField, noQuery, zodErrorHook as hook } from '../util/zodHook.js'

const router = new Hono()

const createSchema = z.object({
  name: displayName.refine(v => toSlug(v).length > 0, 'name must produce a nonempty id'),
}).strict()

const patchSchema = createSchema.partial()
const deleteQuery = z.object({ reassign_to: z.string().optional(), expected_count: z.string().optional() }).strict()

// GET /api/v1/persons
router.get('/', noQuery, async (c) => {
  const db = await readDb()
  return c.json([...db.persons].sort((a, b) => a.name.localeCompare(b.name)))
})

router.get('/:id', noQuery, async c => {
  const person = (await readDb()).persons.find(p => p.id === c.req.param('id'))
  if (!person) throw new HTTPException(404, { message: 'Person not found' })
  return c.json(person)
})

// POST /api/v1/persons
router.post('/', zValidator('json', createSchema, hook), async (c) => {
  const body = c.req.valid('json')
  const slug = toSlug(body.name)
  let person!: Person
  await mutateDb(
    (db) => {
      if (db.persons.some(p => toSlug(p.name) === slug)) throw new HTTPException(409, { message: 'A person with this name already exists.' })
      person = { id: uniqueId(slug, new Set(db.persons.map(p => p.id))), name: body.name }
      return { ...db, persons: [...db.persons, person] }
    },
    { action: 'person.create', meta: () => ({ ...person }) },
  )
  return created(c, person.id, person)
})

router.patch('/:id', zValidator('json', patchSchema, hook), async (c) => {
  const id = c.req.param('id')
  const patch = c.req.valid('json')
  let updated!: Person
  await mutateDb(
    (db) => {
      const person = db.persons.find(p => p.id === id)
      if (!person) throw new HTTPException(404, { message: 'Person not found' })
      updated = { ...person, ...patch }
      if (db.persons.some(p => p.id !== id && toSlug(p.name) === toSlug(updated.name))) throw new HTTPException(409, { message: 'A person with this name already exists.' })
      return { ...db, persons: db.persons.map(p => p.id === id ? updated : p) }
    },
    { action: 'person.update', meta: () => ({ id, name: updated.name }) },
  )
  return c.json(updated)
})

// DELETE /api/v1/persons/:id?reassign_to=<person_id>
// Assets, costs and pockets of this person must be reassigned to another person before deletion.
router.delete('/:id', zValidator('query', deleteQuery, hook), async (c) => {
  const id = c.req.param('id')
  const { reassign_to: reassignTo, expected_count: expected } = c.req.valid('query')
  await mutateDb(db => {
    if (!db.persons.some(record => record.id === id)) throw new HTTPException(404, { message: 'Person not found' })
    const costs = costLines(db.budget).filter(line => line.person_id === id)
    const pockets = db.budget?.pockets.filter(pocket => pocket.person_id === id) ?? []
    const affected = [...db.assets.filter(a => a.person_id === id), ...distinctCosts(costs), ...pockets]
    if ((affected.length && !reassignTo) || (expected !== undefined && String(affected.length) !== expected)) throw new HTTPException(409, { res: c.json({ needs_reassign: true, assets: affected, error: 'Move the linked items to another person with reassign_to.' }, 409) })
    if (reassignTo && (reassignTo === id || !db.persons.some(record => record.id === reassignTo))) throw invalidField('reassign_to', 'Invalid reassign_to person')
    for (const line of [...costs, ...pockets]) line.person_id = reassignTo
    return { ...db, persons: db.persons.filter(record => record.id !== id),
      assets: db.assets.map(a => a.person_id === id ? { ...a, person_id: reassignTo! } : a) }
  }, { action: 'person.delete', meta: { id, reassigned_to: reassignTo ?? null } })
  return c.body(null, 204)
})

export default router
