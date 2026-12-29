import assert from 'node:assert/strict'
import test from 'node:test'
import { costKey, earlierCosts } from '../src/utils/earlierCosts.ts'

const line = (id, name, fields = {}) => ({ id, name, category_id: 'travel', amount_cents: 1, ...fields })
const months = (...lists) => Object.fromEntries(lists.map((costs, i) => [`2026-0${i + 1}`, { costs, pockets: [], wealth: [] }]))
const ids = (...args) => earlierCosts(...args).map(({ id }) => id)

test('every name, category and person is offered once, with its newest id and the newest first', () => {
  const plan = { months: months([line('old', 'Flights'), line('hotel', 'Hotel')], [line('new', 'flights ')], [line('hers', 'Flights', { person_id: 'briar' }), line('work', 'Flights', { category_id: 'work' })]) }
  assert.deepEqual(ids(plan, []), ['hers', 'work', 'new', 'hotel'])
})

test('a cost that the month has already, or that repeats, is not offered', () => {
  const plan = { months: months([line('trip', 'Trip'), line('flights', 'Flights'), line('fee', 'Fee')]), repeats: { costs: [line('fee', 'Fee', { every: 12, first: '2026-06' })], income: [] } }
  assert.deepEqual(ids(plan, []), ['trip', 'flights'])
  assert.deepEqual(ids(plan, [line('trip', 'Long trip'), line('other', 'Flights')]), [])
})

test('the same cost is told by its name, category and person', () => {
  assert.equal(costKey(line('a', ' Flights')), costKey(line('b', 'flights', { person_id: '' })))
  assert.notEqual(costKey(line('a', 'Flights')), costKey(line('a', 'Flights', { person_id: 'briar' })))
})
