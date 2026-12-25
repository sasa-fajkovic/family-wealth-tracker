import assert from 'node:assert/strict'
import test from 'node:test'
import { difference, growthNote, scenarios, total } from '../src/design/projections/model.ts'

const plain = text => text.replaceAll('\u00a0', ' ')

test('each rate choice names its factor', () => {
  assert.deepEqual(scenarios.map(({ name, multiplier }) => [name, multiplier]), [['0.5 × rates', .5], ['1 × rates', 1], ['1.5 × rates', 1.5]])
})

test('one rate stands alone, different rates become a range that starts near zero', () => {
  const notes = [[.02], [.05, .05], [.07, .02, .03], [-.1, -.05], [0, -.05], [-.05, .03]].map(rates => plain(growthNote(rates)))
  assert.deepEqual(notes, ['2 % per year', '5 % per year', '2 % to 7 % per year', '-5 % to -10 % per year', '0 % to -5 % per year', '-5 % to 3 % per year'])
})

test('sums and changes keep nothing recorded apart from zero', () => {
  assert.deepEqual([total([null, null]), total([null, 0]), total([5, null, -7])], [null, 0, -2])
  assert.deepEqual([difference(null, 5), difference(5, null), difference(10.1, 10), difference(-0, 0)], [null, null, .1, 0])
})
