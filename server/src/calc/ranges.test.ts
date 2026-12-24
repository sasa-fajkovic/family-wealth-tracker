import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rangeStart } from './ranges.js'

for (const [range, start] of [
  ['ytd', '2024-01'], ['6m', '2023-10'], ['1y', '2023-04'], ['2y', '2022-04'],
  ['3y', '2021-04'], ['5y', '2019-04'], ['10y', '2014-04'], ['max', '2020-02'],
] as const) {
  test(`${range} starts in ${start} when the current month is 2024-03`, () => {
    assert.equal(rangeStart(range, '2020-02', '2024-03'), start)
  })
}

test('max starts in the current month while every balance is still planned', () => {
  assert.equal(rangeStart('max', '2027-01', '2026-04'), '2026-04')
})
