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

export function sparkSegments(points: ReturnType<typeof sparkPoints>, join = false) {
  const parts: { x: number; y: number }[][] = []
  let current: { x: number; y: number }[] = []
  for (const { x, y } of points) {
    if (y === null) {
      if (!join) current = []
      continue
    }
    if (!current.length) parts.push(current)
    current.push({ x, y })
  }
  return parts.map(part => ({
    start: part[0],
    end: part[part.length - 1],
    line: part.map(p => p.x + ',' + p.y).join(' '),
  }))
}
