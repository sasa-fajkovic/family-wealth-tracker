import type { Budget } from '../models/budget.js'
import type { Asset, Category, Database, DataPoint } from '../models/index.js'
import { emptyMonth } from './budgetData.js'
import { changePockets } from './pockets.js'

const id = 'budget:pockets'
const category: Category = { id, name: 'Pockets', type: 'asset', color: '#e3aa3d', icon: 'savings', projected_yearly_growth: 0 }

function pocketHistory(budget: Budget) {
  const changes = new Map(budget.pockets.map(pocket => [pocket.id, new Map<string, number>()]))
  const addTo = (month: string) => (id: string, amount: number) => {
    const months = changes.get(id)
    if (months && amount) months.set(month, (months.get(month) ?? 0) + amount)
  }
  for (const [month, entries] of Object.entries(budget.months)) changePockets(entries, [], addTo(month))
  for (const move of budget.movements) changePockets(emptyMonth, [move], addTo(move.date.slice(0, 7)))
  return changes
}

export function pocketWealth({ budget }: Database, person?: string): { categories: Category[]; assets: Asset[]; dataPoints: DataPoint[] } {
  if (!budget) return { categories: [], assets: [], dataPoints: [] }
  const history = pocketHistory(budget)
  const used = budget.pockets.filter(pocket => history.get(pocket.id)!.size && (!person || pocket.person_id === person))
  const time = '1970-01-01T00:00:00.000Z'
  return {
    categories: used.length ? [category] : [],
    assets: used.map(({ name, icon, icon_color, person_id = '', ...pocket }) => ({
      id: 'pocket:' + pocket.id, name, icon, icon_color, category_id: id, person_id, projected_yearly_growth: null, created_at: time,
    })),
    dataPoints: used.flatMap(pocket => {
      let balance = 0
      return [...history.get(pocket.id)!].sort(([a], [b]) => a.localeCompare(b)).map(([month, amount]) => {
        balance += amount
        return { id: `${pocket.id}:${month}`, asset_id: 'pocket:' + pocket.id, year_month: month, value: balance / 100, created_at: time, updated_at: time }
      })
    }),
  }
}
