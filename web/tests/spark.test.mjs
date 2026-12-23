import assert from 'node:assert/strict'
import test from 'node:test'
import { sparkPoints, sparkSegments } from '../src/design/spark.ts'

test('sparklines keep missing months apart and retain signed and zero amounts', () => {
  const points = sparkPoints([-20, 0, null, 20, null, null])
  const segments = sparkSegments(points)
  assert.deepEqual(points.map(point => point.y), [30, 17, null, 4, null, null])
  assert.equal(segments.length, 2)
  assert.deepEqual(segments[0].start, points[0])
  assert.deepEqual(segments[0].end, points[1])
  assert.equal(segments[1].start, segments[1].end)
  assert.deepEqual(segments[1].end, points[3])
  assert.ok(segments[1].end.x < points.at(-1).x)
})

test('empty months draw nothing and a constant balance stays level', () => {
  assert.deepEqual(sparkSegments(sparkPoints([null, null])), [])
  assert.deepEqual(sparkPoints([0, 0]), [{ x: 4, y: 17 }, { x: 112, y: 17 }])
})

test('a single month is one dot where the latest month goes', () => {
  const [segment, ...rest] = sparkSegments(sparkPoints([-40]))
  assert.deepEqual(rest, [])
  assert.deepEqual(segment, { start: { x: 112, y: 17 }, end: { x: 112, y: 17 }, line: '112,17' })
})

test('a joined line runs across missing months through the recorded ones', () => {
  const points = sparkPoints([null, 10, null, null, 40, null])
  assert.deepEqual(sparkSegments(points, true), [{ start: points[1], end: points[4], line: `${points[1].x},30 ${points[4].x},4` }])
  assert.equal(sparkSegments(points).length, 2)
})
