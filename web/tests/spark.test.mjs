import assert from 'node:assert/strict'
import test from 'node:test'
import { smooth, smoothValues, sparkPoints, sparkSegments } from '../src/design/spark.ts'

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
  const [line, ...rest] = sparkSegments(points, { join: true })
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
  for (let i = 1; i < heights.length; i++) assert.ok(heights[i] - heights[i - 1] > -1e-9 && heights[i] - heights[i - 1] < 1, 'month ' + i)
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

test('planned months continue the line in the same direction', () => {
  const points = sparkPoints(Array.from({ length: 60 }, (_, i) => i < 40 ? 100 : 100 - (i - 39) * 5))
  const [{ end, path, ahead, at }] = sparkSegments(points, { now: 39 })
  assert.deepEqual(end, points[39])
  assert.equal(path.split(' C').at(-1).split(',').slice(-2).join(), ahead.slice(1).split(' ')[0])
  const slope = x => (at(x + .1) - at(x - .1)) / .2
  assert.ok(Math.abs(slope(end.x - .2) - slope(end.x + .2)) < .05)
  assert.equal(sparkSegments(points)[0].ahead, undefined)
})

const jumpy = Array.from({ length: 120 }, (_, i) => ({ x: 50 + i * 2.7, y: 200 - i - Math.floor(i / 7) * 5 - (i * 37 % 11) - (i > 116 ? 25 : 0) }))
const turns = at => {
  const headings = Array.from({ length: 390 }, (_, x) => Math.atan(at(x + 1) - at(x)) * 180 / Math.PI)
  return Math.max(...headings.slice(1).map((heading, i) => Math.abs(heading - headings[i])))
}

test('ten jumpy years on a phone bend softly and end at their exact first and last amount', () => {
  const { at } = smooth(jumpy, 10, { from: 0, to: 391 })
  assert.ok(turns(at) < 10, 'sharpest turn ' + turns(at))
  for (const end of [0, 119]) assert.ok(Math.abs(at(jumpy[end].x) - jumpy[end].y) < 1e-9)
})

test('a line never leaves the range of its amounts', () => {
  for (const count of [2, 3, 5, 9, 40]) {
    const points = Array.from({ length: count }, (_, i) => ({ x: i * 3, y: i * 53 % 17 ? i * 53 % 100 : 0 }))
    const heights = points.map(({ y }) => y)
    const { at } = smooth(points, 10)
    for (let x = 0; x <= points.at(-1).x; x += .5) assert.ok(at(x) >= Math.min(...heights) - 1e-9 && at(x) <= Math.max(...heights) + 1e-9, count + ' months at ' + x)
  }
})

test('a year of amounts is drawn as it is, ten years as a soft line, and missing months stay empty', () => {
  const year = [100, 300, null, 200, 250, null, null, 0, 50, 400, 380, 390]
  assert.deepEqual(smoothValues(year), year)
  const long = smoothValues(Array.from({ length: 120 }, (_, i) => i === 60 ? null : i % 12 === 5 ? 5000 : 2000))
  assert.equal(long[60], null)
  assert.ok(long.every((value, i) => value === null || value >= 2000 - 1e-9 && value <= 5000 && (!i || long[i - 1] === null || Math.abs(value - long[i - 1]) < 700)))
  assert.deepEqual(smoothValues([7]), [7])
})
