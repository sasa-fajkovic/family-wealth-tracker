import { Hono, type ErrorHandler } from 'hono'
import { HTTPException } from 'hono/http-exception'
import categoriesRouter from './routes/categories.js'
import planningRouter from './routes/planning.js'
import reviewRouter from './routes/review.js'
import budgetRouter from './routes/budget.js'
import expensesRouter from './routes/expenses.js'
import assetsRouter from './routes/assets.js'
import dataPointsRouter from './routes/dataPoints.js'
import summaryRouter from './routes/summary.js'
import projectionsRouter from './routes/projections.js'
import personsRouter from './routes/persons.js'
import exportRouter from './routes/export.js'
import importRouter from './routes/import.js'
import householdBackup from './routes/householdBackup.js'

export const handleError: ErrorHandler = (err, c) => {
  if (err instanceof RangeError) return c.json({ error: err.message }, 400)
  if (err instanceof HTTPException) {
    if (err.res) return err.getResponse()
    return c.json({ error: err.message }, err.status)
  }
  console.error(err)
  return c.json({ error: 'Internal server error' }, 500)
}

export const api = new Hono()
api.onError(handleError)
api.route('/api/v1/projection-plan', planningRouter)
api.route('/api/v1/review', reviewRouter)
api.route('/api/v1/budget', budgetRouter)
api.route('/api/v1/categories', categoriesRouter)
api.route('/api/v1/expenses', expensesRouter)
api.route('/api/v1/assets', assetsRouter)
api.route('/api/v1/data-points', dataPointsRouter)
api.route('/api/v1/summary', summaryRouter)
api.route('/api/v1/projections', projectionsRouter)
api.route('/api/v1/persons', personsRouter)
api.route('/api/v1/export', exportRouter)
api.route('/api/v1/import', importRouter)
api.route('/api/v1', householdBackup)
