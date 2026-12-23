import assert from 'node:assert/strict'
import test from 'node:test'
import { balanceTrace } from '../src/design/trace.ts'
import { owed, settled } from '../src/utils/debts.ts'

const months = ['2026-08', '2026-09', '2026-10', '2026-11', '2026-12']

test('a debt is the amount owed, without a minus even at zero', () => {
  assert.equal(owed(-1250.5), 1250.5)
  assert.ok(Object.is(owed(-0), 0))
  assert.ok(Object.is(owed(0), 0))
  assert.equal(owed(null), null)
})

test('an item is settled from the month after it was closed', () => {
  assert.equal(settled({ closed_at: '2026-11' }, '2026-11'), false)
  assert.equal(settled({ closed_at: '2026-11' }, '2026-12'), true)
  assert.equal(settled({ closed_at: null }, '2026-12'), false)
  assert.equal(settled({}, '2026-12'), false)
})

test('a trace starts at the first entry and carries the last value to now', () => {
  assert.deepEqual(balanceTrace({ months, values: [null, 100, null, 120, null] }), {
    months: months.slice(1), values: [100, null, 120, 120], now: 3,
  })
  assert.equal(balanceTrace({ months, values: [null, null, null, null, null] }), undefined)
  assert.equal(balanceTrace({ months: [], values: [] }), undefined)
})

test('income is never carried into a month without an entry', () => {
  assert.deepEqual(balanceTrace({ months, values: [null, 100, null, 120, null], income: true }).values, [100, null, 120, null])
})

test('a debt falls to zero and does not change the recorded values', () => {
  const values = [-300, -200, null, -100, 0]
  assert.deepEqual(balanceTrace({ months, values, debt: true }).values, [300, 200, null, 100, 0])
  assert.deepEqual(values, [-300, -200, null, -100, 0])
})

test('an expected end continues a debt in a straight line down to zero', () => {
  const debt = { months: months.slice(2), values: [-1000, null, null], debt: true }
  assert.deepEqual(balanceTrace({ ...debt, end: '2027-03' }), {
    months: ['2026-10', '2026-11', '2026-12', '2027-01', '2027-02', '2027-03'],
    values: [1000, 1000, 1000, 666.67, 333.33, 0], now: 2,
  })
  assert.deepEqual(balanceTrace({ ...debt, end: '2027-04', planned: [{ year_month: '2027-02', value: -400 }] }).values, [1000, 1000, 1000, 700, 400, 200, 0])
  assert.deepEqual(balanceTrace({ ...debt, end: '2027-01', planned: [{ year_month: '2027-02', value: -400 }] }).values, [1000, 1000, 1000, 700, 400])
  const today = balanceTrace(debt)
  assert.deepEqual(balanceTrace({ ...debt, end: '2026-12' }), today)
  assert.deepEqual(balanceTrace({ ...debt, end: '2026-01' }), today)
  assert.deepEqual(balanceTrace({ ...debt, end: null }), today)
  assert.deepEqual(balanceTrace({ ...debt, values: [-1000, null, 0], end: '2027-03' }).values, [1000, null, 0])
})
