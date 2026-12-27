import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Movement } from '../models/budget.js'
import type { Database, DataPoint } from '../models/index.js'
import { withMoves } from './moveBalances.js'

const early = '2024-01-05T00:00:00Z'
const item = (id: string, category_id: string) => ({ id, name: id, category_id, person_id: 'a', projected_yearly_growth: null, created_at: early })
const point = (asset_id: string, year_month: string, value: number, updated_at = early): DataPoint => ({ id: asset_id + year_month, asset_id, year_month, value, created_at: early, updated_at })
const buy = (id: string, date: string, amount_cents: number, booked_at?: string): Movement => ({
  id: date + id, date, from: { kind: 'available' }, to: { kind: 'wealth', id }, amount_cents, note: '', ...(booked_at && { booked_at }),
})
function values(points: DataPoint[], ...movements: Movement[]) {
  const db: Database = {
    persons: [{ id: 'a', name: 'Owner A' }],
    categories: [
      { id: 'funds', name: 'Funds', type: 'asset', color: '#123456', projected_yearly_growth: 0 },
      { id: 'loans', name: 'Loans', type: 'liability', color: '#345678', projected_yearly_growth: 0 },
    ],
    assets: [item('fund', 'funds'), item('gold', 'funds'), item('loan', 'loans')],
    budget: { version: 2, months: {}, pockets: [], movements },
  }
  return withMoves(db, points).sort((a, b) => a.year_month.localeCompare(b.year_month)).map(({ asset_id, year_month, value, derived }) => [asset_id, year_month, value, ...derived ? ['derived'] : []])
}

test('a purchase raises its month and every balance typed before it, a balance typed afterwards replaces it', () => {
  const points = [point('fund', '2024-02', 100.1), point('fund', '2024-03', 200, '2024-03-20T00:00:00Z'), point('fund', '2024-04', 300)]
  assert.deepEqual(values(points, buy('fund', '2024-02-10', 5020, '2024-02-10T00:00:00Z')), [['fund', '2024-02', 150.3], ['fund', '2024-03', 200], ['fund', '2024-04', 350.2]])
})

test('months without a typed balance carry the last value and add their own moves', () => {
  const moves = [buy('fund', '2024-03-02', 1000, '2024-03-02T00:00:00Z'), buy('fund', '2024-05-02', 500, '2024-05-02T00:00:00Z'), buy('gold', '2024-05-03', 700, '2024-05-03T00:00:00Z')]
  assert.deepEqual(values([point('fund', '2024-02', 100)], ...moves), [
    ['fund', '2024-02', 100], ['fund', '2024-03', 110, 'derived'], ['fund', '2024-05', 115, 'derived'], ['gold', '2024-05', 7, 'derived'],
  ])
})

test('a payment lowers a debt, never below nothing owed', () => {
  const debt = [point('loan', '2024-02', -100)]
  assert.deepEqual(values(debt, buy('loan', '2024-03-01', 4000, '2024-03-01T00:00:00Z')).at(-1), ['loan', '2024-03', -60, 'derived'])
  assert.deepEqual(values(debt, buy('loan', '2024-03-01', 14000, '2024-03-01T00:00:00Z')).at(-1), ['loan', '2024-03', 0, 'derived'])
})

test('moves between two items change both, moves without a time change nothing', () => {
  const points = [point('fund', '2024-02', 100), point('gold', '2024-02', 50)]
  const swap: Movement = { ...buy('gold', '2024-02-03', 3000, '2024-02-03T00:00:00Z'), from: { kind: 'wealth', id: 'fund' } }
  assert.deepEqual(values(points, swap), [['fund', '2024-02', 70], ['gold', '2024-02', 80]])
  assert.deepEqual(values(points, buy('fund', '2024-02-03', 3000)), [['fund', '2024-02', 100], ['gold', '2024-02', 50]])
})
