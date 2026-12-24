import assert from 'node:assert/strict'
import test from 'node:test'
import { difference, growthNote, scenarios, total } from '../src/design/projections/model.ts'

const plain = text => text.replaceAll('\u00a0', ' ')

test('each rate choice names its factor', () => {
  assert.deepEqual(scenarios.map(({ name, multiplier }) => [name, multiplier]), [['0.5 × rates', .5], ['1 × rates', 1], ['1.5 × rates', 1.5]])
})

test('an item says its yearly rate, or how long it runs when it has an end', () => {
  assert.equal(plain(growthNote({ expected_end: null }, .02, '2029-01')), '2 % per year')
  assert.equal(plain(growthNote({ expected_end: '2033-02' }, 0, '2029-01')), 'until Feb 2033')
  assert.equal(plain(growthNote({ expected_end: '2028-12' }, -.1, '2029-01')), '-10 % per year')
})

test('sums and changes keep nothing recorded apart from zero', () => {
  assert.deepEqual([total([null, null]), total([null, 0]), total([5, null, -7])], [null, 0, -2])
  assert.deepEqual([difference(null, 5), difference(5, null), difference(10.1, 10), difference(-0, 0)], [null, null, .1, 0])
})
