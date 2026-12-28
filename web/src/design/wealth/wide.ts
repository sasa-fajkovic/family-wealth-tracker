import { formatAxisValue } from '../../utils/formatters.ts'
import { formatMonth, monthLabel } from '../../utils/format.ts'
import { smooth } from '../spark.ts'

export type Tone = 'main' | 'out' | 'fund' | 'blue'

interface Input {
  months: string[]
  values: (number | null)[]
  against?: (number | null)[][]
  today: number
  joined?: boolean
  bridged?: boolean
  fromZero?: boolean
  width: number
  height: number
  edge: number
  text?: number
  covers?: Cover[]
}
interface Spot { index: number; x: number; y: number }
export interface Cover { from: number; to: number; bottom: number }

export const pageInset = (width: number) => Math.max(20, Math.min(44, width * .0245), (width - 1280) / 2)
export const chartEdge = (width: number) => Math.min(160, pageInset(width))

export function yearSpans(months: string[]) {
  const spans: { year: string; from: number; to: number }[] = []
  months.forEach((month, i) => {
    const year = month.slice(0, 4)
    const last = spans[spans.length - 1]
    if (last?.year === year) last.to = i
    else spans.push({ year, from: i, to: i })
  })
  return spans
}

function scaleOf(values: number[], height: number) {
  const max = Math.max(...values)
  const min = Math.min(...values)
  const increment = ((max - min) || Math.max(Math.abs(min) * .1, 100)) / 4
  const step = 10 ** Math.floor(Math.log10(increment))
  const gap = Math.max(.01, Math.ceil(increment / step * 2) * step / 2)
  const below = Math.floor((min - gap * .22) / gap) * gap
  const low = min >= 0 ? Math.max(0, below) : below
  const count = Math.max(2, Math.ceil((max - low) / gap))
  const base = height - 3
  const y = (value: number) => base - (value - low) / (count * gap) * (base - 14)
  const ticks = Array.from({ length: count }, (_, i) => {
    const value = Math.round((low + gap * (i + 1)) * 100) / 100
    return { y: y(value), value: formatAxisValue(value, gap) }
  })
  return { y, ticks, base }
}

const clear = 16
export const coverAt = (x: number, covers: Cover[] = [], end = x) => Math.max(0, ...covers.filter(({ from, to }) => end > from - clear && x < to + clear).map(({ bottom }) => bottom))

function heightAt(points: { x: number; y: number }[], x: number) {
  const after = points.findIndex(point => point.x >= x)
  const [left, right] = [points[Math.max(0, (after < 0 ? points.length : after) - 1)], points[after < 0 ? points.length - 1 : after]]
  return left.x >= x || right.x <= left.x ? right.y : left.y + (right.y - left.y) * (x - left.x) / (right.x - left.x)
}

export function wideChart(input: Input) {
  const { covers = [], height, text = 1 } = input
  const plain = draw(input)
  if (!plain || !input.covers) return plain
  const { base } = plain
  const spots = [plain, ...plain.against].flatMap(({ points }) => {
    const known = points.filter(({ value }) => value !== null)
    return !known.length ? [] : [...known, ...covers.flatMap(({ from, to }) => [from, to]).map(x => ({ x, y: heightAt(known, x) }))]
  })
  const rises = spots.map(({ x, y }) => ({ rise: base - y, room: base - (coverAt(x, covers) + clear) })).filter(({ rise }) => rise > 1)
  const stretch = Math.min(...rises.map(({ rise, room }) => Math.max(room, height * .3) / rise))
  if (!Number.isFinite(stretch)) return plain
  const chart = draw(input, y => base - (base - y) * stretch)!
  return { ...chart, ticks: chart.ticks.filter(({ y }) => y > coverAt(chart.axis, covers) + 8 * text) }
}

function draw({ months, values, against = [], today, joined = true, bridged, fromZero, width, height, edge, text = 1, covers }: Input, move = (y: number) => y) {
  const known = [values, ...against].flat().filter(value => value !== null)
  if (!known.length || !width) return null
  const scale = scaleOf(fromZero ? [0, ...known] : known, height)
  const y = (value: number) => move(scale.y(value))
  const ticks = scale.ticks.map(tick => ({ ...tick, y: move(tick.y) }))
  const beside = Math.max(edge, Math.max(...ticks.map(tick => tick.value.length)) * 7 * text + 20)
  const onRight = !!covers?.length
  const [left, right] = onRight ? [edge, beside] : [beside, edge]
  const last = months.length - 1
  const spacing = last ? (width - left - right) / last : 0
  function trace(values: (number | null)[]) {
    const points = months.map((month, index) => ({ month, index, value: values[index], x: last ? left + index * spacing : width / 2, y: y(values[index] ?? 0) }))
    const end = bridged ? values.lastIndexOf(values.filter(value => value !== null).pop() ?? null) : last
    const parts: { line: string; land: string; next: boolean }[] = []
    const single: number[] = []
    let shore: Spot[] = []
    function finish() {
      if (!shore.length) return
      const [start, stop] = [shore[0], shore[shore.length - 1]]
      const from = start.index ? start.x : 0
      const to = stop.index === end ? width : stop.x
      const turn = start.index <= today && stop.index > today ? points[today].x : undefined
      const split = stop.index > today ? turn ?? from : to
      const drawn = turn === undefined || shore.some(({ index }) => index === today) ? shore
        : [...shore.filter(({ index }) => index < today), { x: turn, y: heightAt(shore, turn) }, ...shore.filter(({ index }) => index > today)]
      const { path, at } = smooth(drawn, Math.max(10, width * .018), { from, to, turn })
      for (const [start, stop, next] of [[from, split, false], [split, to, true]] as const) {
        if (stop <= start) continue
        const [first, last] = [Math.max(start, shore[0].x), Math.min(stop, shore[shore.length - 1].x)]
        parts.push({ line: last > first ? path(first, last) : '', land: `${path(start, stop)} V${height} H${start} Z`, next })
      }
      if (shore.length === 1) single.push(start.index)
      const heights = shore.map(({ x }) => at(x))
      shore.forEach((spot, i) => { spot.y = heights[i] })
      shore = []
    }
    points.forEach((point, i) => {
      if (point.value === null) return bridged || finish()
      shore.push(point)
      if (i === today && !joined) finish()
    })
    finish()
    return { points, parts, single }
  }
  const { points, parts, single } = trace(values)
  const others = against.map(trace)
  const nearest = [points, ...others.map(({ points }) => points)].map(points => {
    const ordered = onRight ? [...points].reverse() : points
    return bridged && onRight ? ordered.find(({ value }) => value !== null)! : ordered[0]
  }).filter(point => point && point.value !== null)
  return {
    width, height, text, base: scale.base, left, axis: onRight ? width - right + 12 : left - 12, onRight, spacing, y, points, parts, single, against: others,
    ticks: ticks.filter(tick => nearest.every(({ y }) => Math.abs(tick.y - y) > (onRight ? 14 : 12) * text)),
  }
}

export type WideChart = NonNullable<ReturnType<typeof wideChart>>

export function yearLabels(chart: Pick<WideChart, 'points' | 'spacing' | 'width'> & { text?: number }, months: string[], chosen?: string, years = chosen ? [chosen] : undefined) {
  const { text = 1 } = chart
  const room = chart.spacing * 12
  const short = !!years && room < 48 * text
  const need = (short ? 25 : 46) * text
  const spans = yearSpans(months).map(span => {
    const start = chart.points[Math.max(0, span.from - 1)].x
    const end = chart.points[span.to].x
    return { ...span, x: (start + end) / 2, wide: Math.max(need, end - start), label: short ? "'" + span.year.slice(2) : span.year }
  })
  const whole = chosen ? spans : spans.filter(({ year, from, to }) => years?.includes(year) || chart.points[to].x - chart.points[Math.max(0, from - 1)].x >= room * .4)
  const shown = whole.length ? whole : spans
  const anchor = Math.max(0, chosen ? shown.findIndex(({ year }) => year === chosen) : shown.length - 1)
  const every = Math.max(1, Math.ceil(need / Math.max(1, room)), Math.ceil(shown.length * need / chart.width))
  const labels = shown.filter((_, i) => (anchor - i) % every === 0)
  let limit = chart.width - need / 2
  for (const label of [...labels].reverse()) {
    label.x = Math.min(label.x, limit)
    limit = label.x - need
  }
  let least = need / 2
  for (const label of labels) {
    label.x = Math.max(label.x, least)
    least = label.x + need
  }
  return labels
}

export function monthLabels(chart: Pick<WideChart, 'points' | 'spacing'> & { text?: number }, today: number) {
  const { text = 1 } = chart
  if (chart.points.length <= 15) {
    const every = Math.max(1, Math.ceil(44 * text / (chart.spacing || 44)))
    return chart.points.filter(({ index }) => (index - today) % every === 0).map(({ month, x }) => ({ month, x, label: monthLabel(+month.slice(5)) }))
  }
  const room = chart.spacing * 6
  const every = room < 56 * text ? 12 : 6
  return chart.points.filter(({ index }) => (index - today) % every === 0).map(({ month, x }) => ({
    month, x, label: room < 90 * text ? `${monthLabel(+month.slice(5))} '${month.slice(2, 4)}` : formatMonth(month, 'short'),
  }))
}
