import assert from 'node:assert/strict'
import test from 'node:test'
import { weekCapacities } from '../src/utils/calendarLayout.ts'

const space = { available: 430, minHeight: 50, headerHeight: 30, itemHeight: 20, limit: 6 }

test('a calendar spends spare height on crowded weeks without stretching empty ones', () => {
  assert.deepEqual(weekCapacities([8, 0, 1, 4, 1], space), [6, 0, 1, 4, 1])
  assert.deepEqual(weekCapacities([8, 0, 1, 4, 1], { ...space, available: 330 }), [3, 0, 1, 3, 1])
})

test('a six-week calendar shares space and keeps every day accessible at minimum height', () => {
  const demand = [9, 3, 7, 5, 6, 9]
  assert.deepEqual(weekCapacities(demand, space), [2, 2, 2, 2, 2, 2])
  assert.deepEqual(weekCapacities(demand, { ...space, available: 20 }), [1, 1, 1, 1, 1, 1])
})
