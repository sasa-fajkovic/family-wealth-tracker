import { test } from 'node:test'
import assert from 'node:assert/strict'
import { balanceChecklist } from '../mcp/data.js'
import type { Asset, Database, DataPoint } from '../models/index.js'
import { balanceMonth, householdMonth } from './balanceMonth.js'
import { withMoves } from './moveBalances.js'
import { observationCoverage } from './summary.js'

const time = '2024-01-05T00:00:00Z'
const item = (id: string, category_id = 'funds', dates: Partial<Asset> = {}): Asset => ({ id, name: id, category_id, person_id: 'a', projected_yearly_growth: null, created_at: time, ...dates })
const point = (asset_id: string, year_month: string, value: number): DataPoint => ({ id: asset_id + year_month, asset_id, year_month, value, created_at: time, updated_at: time })

const db: Database = {
  persons: [{ id: 'a', name: 'Owner A' }],
  categories: [
    { id: 'funds', name: 'Funds', type: 'asset', color: '#123456', projected_yearly_growth: 0 },
    { id: 'loans', name: 'Loans', type: 'liability', color: '#345678', projected_yearly_growth: 0 },
  ],
  assets: [item('savings'), item('house'), item('loan', 'loans'), item('scooter'), item('new'), item('hidden', 'funds', { show_from: '2024-05' }), item('sold', 'funds', { closed_at: '2024-03' })],
  budget: {
    version: 2, months: {}, pockets: [],
    movements: [{ id: 'buy', date: '2024-04-10', from: { kind: 'available' }, to: { kind: 'wealth', id: 'scooter' }, amount_cents: 90000, note: '', booked_at: '2024-04-10T00:00:00Z' }],
  },
}
const typed = [point('savings', '2024-01', 100), point('house', '2024-03', 500), point('loan', '2024-03', -400), point('hidden', '2024-01', 5), point('sold', '2024-02', 10), point('sold', '2024-03', 0)]

function listed(month: string, entries = typed) {
  const points = withMoves(db, entries)
  const names = balanceMonth(db, points, month).entries.filter(row => row.active).map(row => row.asset_id)
  assert.deepEqual(householdMonth(db, points, month).balances.filter(row => row.active).map(row => row.asset_id), names)
  const checklist = balanceChecklist(db, points, month)
  assert.deepEqual(checklist.rows.map(row => row.asset_id), [...names].sort())
  const { recorded: observed, ...counts } = checklist.counts
  assert.deepEqual(observationCoverage(db.assets, db.categories, points, month), { observed, ...counts })
  return { names, filled: observed, total: counts.total }
}

test('an item is listed from the month of its first balance until it is closed, everywhere the same', () => {
  assert.deepEqual(listed('2023-12'), { names: ['new'], filled: 0, total: 1 })
  assert.deepEqual(listed('2024-01'), { names: ['savings', 'new'], filled: 1, total: 2 })
  assert.deepEqual(listed('2024-02').names, ['savings', 'new', 'sold'])
  assert.deepEqual(listed('2024-03'), { names: ['savings', 'house', 'loan', 'new', 'sold'], filled: 3, total: 5 })
  assert.deepEqual(listed('2024-04'), { names: ['savings', 'house', 'loan', 'scooter', 'new'], filled: 1, total: 5 })
  assert.deepEqual(listed('2024-05').names, ['savings', 'house', 'loan', 'scooter', 'new', 'hidden'])
})

test('an earlier balance moves the start of an item, a later one does not', () => {
  assert.deepEqual(listed('2024-02', [...typed, point('house', '2024-02', 450)]).names, ['savings', 'house', 'new', 'sold'])
  assert.deepEqual(listed('2024-02', [...typed, point('house', '2024-06', 550)]).names, ['savings', 'new', 'sold'])
  assert.deepEqual(listed('2024-02', [...typed, point('new', '2024-06', 1)]).names, ['savings', 'sold'])
})
