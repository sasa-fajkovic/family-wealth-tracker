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
  const [{ start, end, path }, ...rest] = sparkSegments(sparkPoints([-40]))
  assert.deepEqual(rest, [])
  assert.deepEqual([start, end, path], [{ x: 112, y: 17 }, { x: 112, y: 17 }, 'M112,17'])
})

test('a joined line runs across missing months through the recorded ones', () => {
  const points = sparkPoints([null, 10, null, null, 40, null])
  const [line, ...rest] = sparkSegments(points, true)
  assert.deepEqual(rest, [])
  assert.deepEqual([line.start, line.end, line.at(points[1].x), line.at(points[4].x)], [points[1], points[4], 30, 4])
  assert.equal(sparkSegments(points).length, 2)
})

test('a balance that falls in steps is one smooth line', () => {
  const values = [50, 40, 30, 20, 10].flatMap(value => Array(12).fill(value))
  const points = sparkPoints(values)
  const [line] = sparkSegments(points)
  const heights = points.map(({ x }) => line.at(x))
  assert.deepEqual([heights[0], heights.at(-1)], [4, 30])
  for (let i = 1; i < heights.length; i++) assert.ok(heights[i] > heights[i - 1] && heights[i] - heights[i - 1] < 1, 'month ' + i)
})

test('a long level stretch stays level and a jump stays between its two amounts', () => {
  const points = sparkPoints([...Array(40).fill(0), ...Array(40).fill(100)])
  const [line] = sparkSegments(points)
  const heights = points.map(({ x }) => line.at(x))
  assert.ok(heights.every(y => y > 3.999 && y < 30.001))
  assert.deepEqual([20, 30, 50, 60].map(i => Math.round(heights[i])), [30, 30, 4, 4])
})

test('changing amounts are met exactly', () => {
  const points = sparkPoints([10, 30, 20, 25, 5])
  const [line] = sparkSegments(points)
  points.forEach(({ x, y }) => assert.ok(Math.abs(line.at(x) - y) < 1e-9))
})
