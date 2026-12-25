export function sparkPoints(values: readonly (number | null)[]) {
  const valid = values.filter((v): v is number => v !== null && Number.isFinite(v))
  const max = Math.max(...valid)
  const min = Math.min(...valid)
  const span = max - min
  return values.map((value, i) => ({
    x: values.length > 1 ? 4 + 108 * i / (values.length - 1) : 112,
    y: value === null || !Number.isFinite(value) ? null : span ? 30 - (value - min) / span * 26 : 17,
  }))
}

type Point = { x: number; y: number }

function between(points: Point[]) {
  return (x: number) => {
    let [low, high] = [0, points.length - 1]
    while (high - low > 1) {
      const middle = (low + high) >> 1
      if (points[middle].x <= x) low = middle
      else high = middle
    }
    const [from, to] = [points[low], points[high]]
    if (x <= from.x) return from.y
    return x >= to.x ? to.y : from.y + (to.y - from.y) * (x - from.x) / (to.x - from.x)
  }
}

const bell = Array.from({ length: 25 }, (_, i) => i / 4 - 3).map(offset => ({ offset, weight: Math.exp(-offset * offset / 2) }))
const whole = bell.reduce((sum, { weight }) => sum + weight, 0)

function calm(points: Point[], reach: number, from: number, to: number, turn?: number) {
  const [first, last] = [points[0], points[points.length - 1]]
  const at = between(points)
  const [low, high] = [Math.min(...points.map(({ y }) => y)), Math.max(...points.map(({ y }) => y))]
  const level = (x: number) => x < first.x && from === first.x ? 2 * first.y - at(2 * first.x - x)
    : x > last.x && to === last.x ? 2 * last.y - at(2 * last.x - x) : at(x)
  const kept = [first]
  points.forEach(({ x, y }, i) => {
    if (!i || i === points.length - 1) return
    if (x !== turn && Math.min(x - kept[kept.length - 1].x, last.x - x) < reach / 2) return
    const gap = Math.min(x - points[i - 1].x, points[i + 1].x - x)
    if (gap >= 2 * reach) return kept.push({ x, y })
    const spread = Math.sqrt(reach ** 2 - gap ** 2 / 4)
    const lean = (distance: number) => 2 * spread * Math.max(0, 1 - distance / (4 * spread)) ** 2
    const middle = x + (to > last.x ? lean(last.x - x) : 0) - (from < first.x ? lean(x - first.x) : 0)
    const mean = bell.reduce((sum, { offset, weight }) => sum + weight * level(middle + offset * spread), 0) / whole
    kept.push({ x, y: Math.max(low, Math.min(high, mean)) })
  })
  if (last !== first) kept.push(last)
  return kept
}

function curve(points: Point[]) {
  const steps = points.slice(1).map((point, i) => ({ width: point.x - points[i].x, slope: (point.y - points[i].y) / (point.x - points[i].x) }))
  const slopes = points.map((_, i) => {
    const [before, after] = [steps[i - 1], steps[i]]
    if (!before || !after) return (before ?? after)?.slope ?? 0
    if (before.slope * after.slope <= 0) return 0
    const mean = (before.slope * after.width + after.slope * before.width) / (before.width + after.width)
    return Math.sign(mean) * Math.min(Math.abs(before.slope), Math.abs(after.slope), Math.abs(mean) / 2) * 2
  })
  return steps.map(({ width }, i) => {
    const [from, to] = [points[i], points[i + 1]]
    return { from, to, y1: from.y + slopes[i] * width / 3, y2: to.y - slopes[i + 1] * width / 3 }
  })
}

const short = (value: number) => Math.round(value * 100) / 100

export function smooth(points: Point[], reach: number, { from = points[0].x, to = points[points.length - 1].x, turn }: { from?: number; to?: number; turn?: number } = {}) {
  const kept = calm(points, reach, from, to, turn)
  if (from < kept[0].x) kept.unshift({ x: from, y: kept[0].y })
  if (to > kept[kept.length - 1].x) kept.push({ x: to, y: kept[kept.length - 1].y })
  const curves = curve(kept)
  return {
    path(start = from, stop = to) {
      const { y } = kept.find(({ x }) => x === start)!
      return 'M' + short(start) + ',' + short(y) + curves.filter(({ from, to }) => from.x >= start && to.x <= stop).map(({ from, to, y1, y2 }) => {
        const third = (to.x - from.x) / 3
        return ' C' + [from.x + third, y1, to.x - third, y2, to.x, to.y].map(short).join(',')
      }).join('')
    },
    at(x: number) {
      const part = curves.find(({ to }) => x <= to.x)
      if (!part) return kept[kept.length - 1].y
      const { from, to, y1, y2 } = part
      const [t, u] = [(x - from.x) / (to.x - from.x), (to.x - x) / (to.x - from.x)]
      return u ** 3 * from.y + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t ** 3 * to.y
    },
  }
}

export function sparkSegments(points: { x: number; y: number | null }[], { join = false, now = points.length - 1, reach = 5 } = {}) {
  const parts: Point[][] = []
  let current: Point[] = []
  for (const { x, y } of points) {
    if (y === null) {
      if (!join) current = []
      continue
    }
    if (!current.length) parts.push(current)
    current.push({ x, y })
  }
  const today = points[now]?.x
  return parts.map(part => {
    const [start, stop] = [part[0], part[part.length - 1]]
    const end = part.filter(({ x }) => x <= today).pop()
    const line = smooth(part, reach, { turn: end?.x })
    return { start, end, at: line.at, stop, path: end && line.path(start.x, end.x), ahead: end === stop ? undefined : line.path(end?.x) }
  })
}

export function smoothValues(values: (number | null)[]) {
  const points = values.map((y, i) => ({ x: i * 1000 / Math.max(1, values.length - 1), y }))
  const lines = sparkSegments(points, { reach: 26 })
  return points.map(({ x, y }) => y === null ? null : lines.find(({ start, stop }) => start.x <= x && x <= stop.x)!.at(x))
}
