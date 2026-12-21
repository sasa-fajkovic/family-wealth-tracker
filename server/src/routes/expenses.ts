import { randomUUID } from 'node:crypto'
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { zValidator } from '@hono/zod-validator'
import { updateExpense } from '../calc/expenseItems.js'
import { expenseSchema } from '../models/validation.js'
import { mutateDb } from '../storage/index.js'
import { zodErrorHook } from '../util/zodHook.js'

const router = new Hono()
const body = zValidator('json', expenseSchema.omit({ id: true }), zodErrorHook)
const missing = () => new HTTPException(404, { message: 'Expense not found.' })

router.post('/', body, async c => {
  const item = { id: randomUUID(), ...c.req.valid('json') }
  await mutateDb(db => ({ ...db, expenses: [...db.expenses ?? [], item] }),
    { action: 'expense.create', meta: { id: item.id } })
  return c.json(item, 201)
})

router.put('/:id', body, async c => {
  const id = c.req.param('id')
  const item = { id, ...c.req.valid('json') }
  await mutateDb(db => {
    if (!db.expenses?.some(e => e.id === id)) throw missing()
    if (!db.categories.some(group => group.id === item.category_id && group.type === 'expense')) {
      throw new HTTPException(400, { message: 'Choose an expense category.' })
    }
    updateExpense(db, item)
    return db
  }, { action: 'expense.update', meta: { id } })
  return c.json(item)
})

router.delete('/:id', async c => {
  const id = c.req.param('id')
  await mutateDb(db => {
    if (!db.expenses?.some(e => e.id === id)) throw missing()
    if ([...db.budget?.rules ?? [], ...db.budget?.one_offs ?? []].some(row => row.expense_id === id)) {
      throw new HTTPException(409, { message: 'This expense has budget history. Remove its payments in Budget first.' })
    }
    return { ...db, expenses: db.expenses.filter(e => e.id !== id) }
  }, { action: 'expense.delete', meta: { id } })
  return c.json({ success: true })
})

export default router
