import { formatAxisValue } from '../../utils/formatters.ts'
import { formatMonth, monthLabel } from '../../utils/format.ts'
import { smooth } from '../spark.ts'

interface Input {
  months: string[]
  values: (number | null)[]
  today: number
  joined?: boolean
  bridged?: boolean
  fromZero?: boolean
  stopAtZero?: boolean
  width: number
  height: number
  edge: number
}
interface Spot { index: number; x: number; y: number }

export function chartEdge(width: number) {
  return Math.min(160, Math.max(20, Math.min(44, width * .0245), (width - 1280) / 2))
}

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

function scaleOf(values: number[], height: number, stopAtZero: boolean) {
  const max = Math.max(...values)
  const min = Math.min(...values)
  const increment = ((max - min) || Math.max(Math.abs(min) * .1, 100)) / 4
  const step = 10 ** Math.floor(Math.log10(increment))
  const gap = Math.max(.01, Math.ceil(increment / step * 2) * step / 2)
  const below = Math.floor((min - gap * .22) / gap) * gap
  const low = stopAtZero && min >= 0 ? Math.max(0, below) : below
  const count = Math.max(2, Math.ceil((max - low) / gap))
  const inset = stopAtZero ? 3 : 0
  const y = (value: number) => height - inset - (value - low) / (count * gap) * (height - 14 - inset)
  const ticks = Array.from({ length: count }, (_, i) => {
    const value = Math.round((low + gap * (i + 1)) * 100) / 100
    return { y: y(value), value: formatAxisValue(value, gap) }
  })
  return { y, ticks }
}

export function wideChart({ months, values, today, joined = true, bridged, fromZero, stopAtZero = true, width, height, edge }: Input) {
  const known = values.filter(value => value !== null)
  if (!known.length || !width) return null
  const { y, ticks } = scaleOf(fromZero ? [0, ...known] : known, height, stopAtZero)
  const left = Math.max(edge, Math.max(...ticks.map(tick => tick.value.length)) * 7 + 20)
  const last = months.length - 1
  const spacing = last ? (width - left - edge) / last : 0
  const points = months.map((month, index) => ({ month, index, value: values[index], x: last ? left + index * spacing : width / 2, y: y(values[index] ?? 0) }))
  const end = bridged ? values.lastIndexOf(known[known.length - 1]) : last
  const parts: { line: string; land: string; next: boolean }[] = []
  let shore: Spot[] = []
  function finish() {
    if (!shore.length) return
    const [start, stop] = [shore[0], shore[shore.length - 1]]
    const from = start.index ? start.x : 0
    const to = stop.index === end ? width : stop.x
    const turn = shore.filter(({ index }) => index <= today).pop()?.x
    const split = stop.index > today ? turn ?? from : to
    const { path, at } = smooth(shore, Math.max(10, width * .018), { from, to, turn })
    for (const [start, stop, next] of [[from, split, false], [split, to, true]] as const) {
      if (stop > start) parts.push({ line: path(start, stop), land: `${path(start, stop)} V${height} H${start} Z`, next })
    }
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
  const first = points[0].value === null ? undefined : points[0]
  return { width, height, left, spacing, points, parts, ticks: ticks.filter(tick => !first || Math.abs(tick.y - first.y) > 12) }
}

export type WideChart = NonNullable<ReturnType<typeof wideChart>>

export function yearLabels(chart: Pick<WideChart, 'points' | 'spacing' | 'width'>, months: string[], chosen?: string) {
  const room = chart.spacing * 12
  const short = !!chosen && room < 48
  const need = short ? 25 : 46
  const every = Math.max(1, Math.ceil(need / Math.max(1, room)))
  const spans = yearSpans(months).map(span => {
    const start = chart.points[Math.max(0, span.from - 1)].x
    const end = chart.points[span.to].x
    return { ...span, x: (start + end) / 2, wide: end - start, label: short ? "'" + span.year.slice(2) : span.year }
  })
  const whole = chosen ? spans : spans.filter(({ wide }) => wide >= room * .4)
  const shown = whole.length ? whole : spans
  const anchor = Math.max(0, chosen ? shown.findIndex(({ year }) => year === chosen) : shown.length - 1)
  const labels = shown.filter((_, i) => (anchor - i) % every === 0)
  let limit = chart.width - need / 2
  for (const label of [...labels].reverse()) {
    label.x = Math.min(label.x, limit)
    limit = label.x - need
  }
  return labels
}

export function monthLabels(chart: Pick<WideChart, 'points' | 'spacing'>, today: number) {
  if (chart.points.length <= 15) {
    const every = Math.max(1, Math.ceil(44 / (chart.spacing || 44)))
    return chart.points.filter(({ index }) => (index - today) % every === 0).map(({ month, x }) => ({ month, x, label: monthLabel(+month.slice(5)) }))
  }
  const room = chart.spacing * 6
  const every = room < 56 ? 12 : 6
  return chart.points.filter(({ index }) => (index - today) % every === 0).map(({ month, x }) => ({
    month, x, label: room < 90 ? `${monthLabel(+month.slice(5))} '${month.slice(2, 4)}` : formatMonth(month, 'short'),
  }))
}
