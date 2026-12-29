import type { Budget, CostLine } from '../types/budget'

type Named = Pick<CostLine, 'name' | 'category_id' | 'person_id'>

export function costKey({ name, category_id, person_id = '' }: Named) {
  return JSON.stringify([name.trim().toLowerCase(), category_id, person_id])
}

export function earlierCosts({ months, repeats }: Pick<Budget, 'months' | 'repeats'>, here: (Named & { id: string })[]) {
  const ids = new Set([...here, ...repeats?.costs ?? []].map(({ id }) => id))
  const taken = new Set(here.map(costKey))
  const costs = new Map<string, CostLine>()
  for (const month of Object.keys(months).sort().reverse()) {
    for (const cost of months[month].costs) {
      const key = costKey(cost)
      if (!ids.has(cost.id) && !taken.has(key) && !costs.has(key)) costs.set(key, cost)
    }
  }
  return [...costs.values()]
}
