import type { Person, SummaryResponse } from '../types'
import { hasBalance } from '../utils/wealthComparisons.ts'

type History = SummaryResponse['asset_series'][number]
type Item = SummaryResponse['asset_breakdown'][number]
export type Scope = 'all' | 'asset' | 'liability'
export type Grouping = 'category' | 'item' | 'person'

const defaultColors = ['#07846c', '#825bce', '#dc5d57', '#387adc', '#be8119', '#c7498d']

export function balanceGroups(data: SummaryResponse, people: Person[], scope: Scope, grouping: Grouping, colors = defaultColors) {
  function groupId(row: History | Item) {
    if (grouping === 'person') return row.person_id
    return grouping === 'item' ? row.asset_id : row.category_id
  }

  const peopleById = new Map(people.map(({ id, name }, index) => [id, { name, color: colors[index % colors.length] }]))
  const history = new Map<string, History[]>()
  const byItem = new Map<string, History>()
  for (const series of data.asset_series) {
    if (scope !== 'all' && scope !== series.category_type) continue
    if (!data.months.some((_, index) => hasBalance(series, data.months, index))) continue
    const id = groupId(series)
    if (!history.has(id)) history.set(id, [])
    history.get(id)!.push(series)
    byItem.set(series.asset_id, series)
  }

  const items = new Map<string, (Item & { person: string; comparable: boolean })[]>()
  for (const item of data.asset_breakdown) {
    const series = byItem.get(item.asset_id)
    if (!series) continue
    const id = groupId(item)
    const comparable = data.months.length > 1 && series.observation_status.slice(-2).every(status => status !== 'missing')
    if (!items.has(id)) items.set(id, [])
    items.get(id)!.push({ ...item, person: peopleById.get(item.person_id)?.name ?? item.person_id, comparable })
  }

  return Array.from(items, ([id, members]) => {
    const first = members[0]
    const person = peopleById.get(first.person_id)
    const name = grouping === 'category' ? first.category_name : grouping === 'item' ? first.asset_name : person?.name ?? id
    const color = grouping === 'person' ? person?.color ?? colors[0]
      : grouping === 'item' ? first.asset_icon_color || first.color : first.color
    const total = members.reduce((sum, item) => sum + item.value, 0)
    return {
      id, name, color, total, series: history.get(id)!,
      debt: members.every(item => item.category_type === 'liability'),
      items: members.sort((a, b) => Math.abs(b.value) - Math.abs(a.value) || a.asset_name.localeCompare(b.asset_name)),
    }
  }).sort((a, b) => Math.abs(b.total) - Math.abs(a.total) || a.name.localeCompare(b.name))
}

export function groupHistory(months: string[], series: History[]) {
  const values = months.map((_, index) => {
    if (!series.some(row => hasBalance(row, months, index))) return null
    return series.reduce((sum, row) => sum + row.values[index], 0)
  })
  const start = values.findIndex(value => value !== null)
  return { months: months.slice(start), values: values.slice(start) }
}
