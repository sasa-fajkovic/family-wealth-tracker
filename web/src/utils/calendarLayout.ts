export interface CalendarSpace {
  available: number
  minHeight: number
  headerHeight: number
  itemHeight: number
  limit: number
}

export function weekCapacities(demand: number[], space: CalendarSpace) {
  const { available, minHeight, headerHeight, itemHeight, limit } = space
  const height = (rows: number) => Math.max(minHeight, headerHeight + rows * itemHeight)
  const capacity: number[] = demand.map(count => count ? 1 : 0)
  let remaining = available - capacity.reduce((sum, count) => sum + height(count), 0)
  for (let rows = 2; rows <= limit; rows++) {
    const cost = height(rows) - height(rows - 1)
    if (cost > remaining) break
    for (let i = 0; i < demand.length; i++) {
      if (demand[i] < rows) continue
      if (cost > remaining) break
      capacity[i] = rows
      remaining -= cost
    }
  }
  return capacity
}
