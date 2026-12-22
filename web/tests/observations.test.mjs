import assert from 'node:assert/strict'
import test from 'node:test'
import { hasObservation, recordedSummary } from '../src/utils/observations.ts'

const timeline = {
  current_month: '2026-12',
  months: ['2026-10', '2026-11', '2026-12', '2027-01'],
  totals: [0, 0, 0, 500],
  current_total: 0,
  category_breakdown: [{ category_id: 'a', value: 0 }],
  series: [{ category_id: 'a', values: [0, 0, 0, 500] }],
  asset_series: [{
    category_id: 'a', category_type: 'asset',
    values: [0, 0, 0, 500],
    observation_status: ['missing', 'observed', 'carried', 'observed'],
    observation_months: [null, '2026-11', '2026-11', '2027-01'],
  }],
}

test('recorded history ends today and preserves balances, zeroes and observation dates', () => {
  const snapshot = recordedSummary(timeline)
  assert.deepEqual(snapshot.months, ['2026-10', '2026-11', '2026-12'])
  assert.deepEqual(snapshot.totals, [0, 0, 0])
  assert.deepEqual(snapshot.series[0].values, snapshot.totals)
  assert.deepEqual(snapshot.asset_series[0].values, snapshot.totals)
  assert.deepEqual(snapshot.asset_series[0].observation_months, [null, '2026-11', '2026-11'])
  assert.deepEqual(snapshot.asset_series[0].observation_status, ['missing', 'observed', 'carried'])
  assert.equal(snapshot.category_breakdown, timeline.category_breakdown)
  assert.equal(hasObservation(snapshot, 0), false)
  assert.equal(hasObservation(snapshot, 1, 'a', 'asset'), true)
  assert.equal(hasObservation(snapshot, 2), true)
  assert.equal(hasObservation(snapshot, 3), false)
  assert.equal(hasObservation(timeline, 3), true)
  assert.equal(recordedSummary(snapshot), snapshot)
  assert.equal(timeline.totals.at(-1), 500)
})

test('an empty or unextended timeline already represents the recorded view', () => {
  for (const summary of [{ months: [] }, { months: ['2026-12'], current_month: '2026-12' }]) {
    assert.equal(recordedSummary(summary), summary)
  }
})

test('a category is recorded only by its own items, whatever other identifiers look like', () => {
  const row = (category_id, asset_id, person_id, observation_status) => ({
    category_id, asset_id, person_id, category_type: 'asset', values: [0], observation_status: [observation_status],
  })
  const summary = { months: ['2026-12'], asset_series: [row('sam', 'flat', 'kim', 'missing'), row('homes', 'sam', 'sam', 'observed')] }
  assert.equal(hasObservation(summary, 0, 'sam'), false)
  assert.equal(hasObservation(summary, 0, 'homes'), true)
})
