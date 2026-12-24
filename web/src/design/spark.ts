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

function bends(points: Point[], bend: number) {
  const kept: Point[] = []
  for (let from = 0, to = 0; from < points.length; from = ++to) {
    while (points[to + 1]?.y === points[from].y) to++
    const { x: first, y } = points[from]
    const last = points[to].x
    const [opening, closing] = [from === 0, to === points.length - 1]
    if (last - first > 2 * bend) kept.push({ x: opening ? first : first + bend, y }, { x: closing ? last : last - bend, y })
    else if (opening && closing && from < to) kept.push(points[from], points[to])
    else kept.push({ x: opening ? first : closing ? last : (first + last) / 2, y })
  }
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

export function smooth(points: Point[], bend = 11, from = points[0].x, to = points[points.length - 1].x) {
  const kept = bends(points, bend)
  if (from < kept[0].x) kept.unshift({ x: from, y: kept[0].y })
  if (to > kept[kept.length - 1].x) kept.push({ x: to, y: kept[kept.length - 1].y })
  const curves = curve(kept)
  return {
    path: 'M' + short(kept[0].x) + ',' + short(kept[0].y) + curves.map(({ from, to, y1, y2 }) => {
      const third = (to.x - from.x) / 3
      return ' C' + [from.x + third, y1, to.x - third, y2, to.x, to.y].map(short).join(',')
    }).join(''),
    at(x: number) {
      const { from, to, y1, y2 } = curves.find(({ to }) => x <= to.x)!
      const [t, u] = [(x - from.x) / (to.x - from.x), (to.x - x) / (to.x - from.x)]
      return u ** 3 * from.y + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t ** 3 * to.y
    },
  }
}

export function sparkSegments(points: ReturnType<typeof sparkPoints>, join = false) {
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
  return parts.map(part => ({ start: part[0], end: part[part.length - 1], ...smooth(part) }))
}
