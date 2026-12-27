import type { Movement } from '../models/budget.js'
import type { Database, DataPoint } from '../models/index.js'
import { ObservationIndex } from './observations.js'

interface Change { month: string; at: string; cents: number }

const itemsOf = ({ from, to }: Pick<Movement, 'from' | 'to'>) => ([[from, -1], [to, 1]] as const)
  .flatMap(([end, sign]) => end.kind === 'wealth' && end.id ? [{ id: end.id, sign }] : [])

export const movesItem = (move: Pick<Movement, 'from' | 'to'>) => itemsOf(move).length > 0

function changesByItem(moves: readonly Movement[]) {
  const items = new Map<string, Change[]>()
  for (const move of moves) {
    if (!move.booked_at) continue
    for (const { id, sign } of itemsOf(move)) {
      items.set(id, [...items.get(id) ?? [], { month: move.date.slice(0, 7), at: move.booked_at, cents: sign * move.amount_cents }])
    }
  }
  return items
}

export function withMoves({ budget, assets, categories }: Database, points: DataPoint[]): DataPoint[] {
  const items = changesByItem(budget?.movements ?? [])
  if (!items.size) return points
  const recorded = new ObservationIndex(points)
  const debts = new Set(categories.filter(({ type }) => type === 'liability').map(({ id }) => id))
  return [...points.filter(point => !items.has(point.asset_id)), ...[...items].flatMap(([asset_id, changes]) => {
    const asset = assets.find(({ id }) => id === asset_id)
    const debt = debts.has(asset?.category_id ?? '')
    const open = (month: string) => !asset?.closed_at || month < asset.closed_at
    const months = new Set([...recorded.history(asset_id).map(point => point.year_month), ...changes.map(({ month }) => month).filter(open)])
    return [...months].map((year_month): DataPoint => {
      const last = recorded.latest(asset_id, year_month)
      const later = changes.filter(({ month, at }) => open(year_month) && month <= year_month && (!last || month > last.year_month || Date.parse(at) > Date.parse(last.updated_at)))
      const value = (Math.round((last?.value ?? 0) * 100) + later.reduce((sum, { cents }) => sum + cents, 0)) / 100
      const shown = debt ? Math.min(0, value) : value
      if (last?.year_month === year_month) return later.length ? { ...last, value: shown } : last
      const at = later.map(change => change.at).sort().pop()!
      return { id: `moves:${asset_id}:${year_month}`, asset_id, year_month, value: shown, created_at: at, updated_at: at, derived: true }
    })
  })]
}
