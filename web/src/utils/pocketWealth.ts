import type { LocationQuery, RouteLocationRaw } from 'vue-router'
import { tr } from '../i18n.ts'
import type { Category, DataPoint, Person, SummaryResponse } from '../types'
import { currentMonth } from './budget.ts'

export const pocketGroup = 'budget:pockets'
const mark = 'pocket:'
export const pocketOf = (id: string) => id.startsWith(mark) ? id.slice(mark.length) : undefined
export const groupName = (id: string, name: string) => id === pocketGroup ? tr('pockets') : name

const place = ['asset', 'item', 'from', 'month', 'focus']
const view = (query: LocationQuery) => Object.fromEntries(Object.entries(query).filter(([name]) => !place.includes(name)))

export function balancePage(id: string, from: string, { month = currentMonth(), query = {} }: { month?: string; query?: LocationQuery } = {}): RouteLocationRaw {
  const item = pocketOf(id)
  return item ? { path: '/pocket', query: { ...view(query), month, item, from } } : { path: '/data-points', query: { ...view(query), asset: id, from } }
}

export function origin(query: LocationQuery) {
  const back = (path: string, label: string) => ({ to: { path, query: view(query) }, label })
  if (query.from === 'overview') return back('/analytics', tr('overview'))
  if (query.from === 'projections') return back('/projections', tr('projections'))
}

export function pocketEntries({ asset_series, months }: Pick<SummaryResponse, 'asset_series' | 'months'>, people: Pick<Person, 'id' | 'name'>[]) {
  const names = new Map(people.map(({ id, name }) => [id, name]))
  const rows = asset_series.filter(row => row.category_id === pocketGroup)
  const categories = rows.slice(0, 1).map((row): Category => ({ id: pocketGroup, name: tr('pockets'), icon: row.category_icon, color: row.color, type: 'asset', projected_yearly_growth: 0 }))
  return {
    categories,
    items: rows.map(({ asset_id: id, asset_name: name, asset_icon: icon, asset_icon_color: icon_color, person_id }) => ({
      id, name, person: names.get(person_id) ?? '', category: categories[0], debt: false, counted: true,
      asset: { id, name, icon, icon_color, category_id: pocketGroup, person_id, projected_yearly_growth: null, created_at: '' },
    })),
    points: rows.flatMap(({ asset_id, values, observation_status }) => months.flatMap((year_month, i): DataPoint[] => observation_status[i] === 'observed'
      ? [{ id: asset_id + year_month, asset_id, year_month, value: values[i], created_at: '', updated_at: '' }] : [])),
  }
}
