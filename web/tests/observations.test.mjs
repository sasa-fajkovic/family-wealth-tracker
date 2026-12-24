import assert from 'node:assert/strict'
import test from 'node:test'
import { hasObservation } from '../src/utils/observations.ts'

const row = (category_id, asset_id, person_id, observation_status, category_type = 'asset') => ({
  category_id, asset_id, person_id, category_type, values: observation_status.map(() => 0), observation_status,
})

test('a month is recorded once a balance is entered or carried on, and never outside the timeline', () => {
  const summary = { months: ['2026-10', '2026-11', '2026-12'], asset_series: [row('a', 'jar', 'sam', ['missing', 'observed', 'carried'])] }
  assert.deepEqual([-1, 0, 1, 2, 3].map(month => hasObservation(summary, month)), [false, false, true, true, false])
  assert.equal(hasObservation(summary, 1, 'a', 'asset'), true)
  assert.equal(hasObservation(summary, 1, 'a', 'liability'), false)
})

test('a category is recorded only by its own items, whatever other identifiers look like', () => {
  const summary = { months: ['2026-12'], asset_series: [row('sam', 'flat', 'kim', ['missing']), row('homes', 'sam', 'sam', ['observed'])] }
  assert.equal(hasObservation(summary, 0, 'sam'), false)
  assert.equal(hasObservation(summary, 0, 'homes'), true)
})
