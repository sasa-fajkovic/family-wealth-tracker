import type { Person, SummaryResponse } from '../types'

export type IncomeGrouping = 'person' | 'type' | 'source'
type Amount = number | null

export interface IncomeSeries {
  id: string
  name: string
  color: string
  values: Amount[]
}

export interface IncomeTimeline {
  months: string[]
  series: IncomeSeries[]
  totals: Amount[]
}

export interface IncomeRow extends IncomeSeries {
  total: Amount
  share: number | null
  disabled: boolean
}

const defaultPalette = ['#417AED', '#0CA388', '#8963D9', '#D98123', '#D65F8B', '#2594B6', '#76A944', '#BD6E56']

function sum(values: Amount[]): Amount {
  let total: number | null = null
  for (const value of values) {
    if (value !== null) total = (total ?? 0) + Math.round(value * 100)
  }
  return total === null ? null : total / 100
}

function groupSeries(data: SummaryResponse, people: Person[], person: string | null, palette: string[], grouping: IncomeGrouping) {
  const members = new Map(people.map((p, index) => [p.id, { name: p.name, color: palette[index % palette.length] }]))
  const groups = new Map<string, IncomeSeries>()
  const used = new Set<string>()
  for (const source of data.asset_series) {
    if (person && source.person_id !== person) continue
    if (!source.observation_status.includes('observed')) continue
    const id = grouping === 'type' ? source.category_id : grouping === 'source' ? source.asset_id : source.person_id
    let row = groups.get(id)
    if (!row) {
      const member = members.get(source.person_id)
      const preferred = grouping === 'person' ? member?.color : source.color
      const color = preferred && !used.has(preferred) ? preferred
        : palette.find(candidate => !used.has(candidate)) ?? palette[groups.size % palette.length]
      used.add(color)
      row = {
        id, color,
        name: grouping === 'person' ? member?.name ?? id : grouping === 'type' ? source.category_name
          : person || !member ? source.asset_name : source.asset_name + ' · ' + member.name,
        values: data.months.map(() => null),
      }
      groups.set(id, row)
    }
    for (let i = 0; i < row.values.length; i++) {
      if (source.observation_status[i] === 'observed') row.values[i] = sum([row.values[i], source.values[i]])
    }
  }
  return [...groups.values()].sort((a, b) => a.name.localeCompare(b.name))
}

export function incomeHistory(data: SummaryResponse, people: Person[], person: string | null, disabled: ReadonlySet<string>, palette = defaultPalette, grouping: IncomeGrouping = person ? 'source' : 'person') {
  const all = groupSeries(data, people, person, palette, grouping)
  const current = data.current_month ?? data.months[data.months.length - 1]
  const now = data.months.filter(month => month <= current).length - 1
  const start = Math.max(0, Math.min(now, ...all.map(({ values }) => values.findIndex(value => value !== null))))
  const months = data.months.slice(start)
  const groups = all.map(group => ({ ...group, values: group.values.slice(start) }))
  const end = now - start + 1
  const series = grouping !== 'person' ? groups.filter(group => !disabled.has(group.id)) : groups
  const totals = months.map((_, i) => sum(series.map(group => group.values[i])))
  const chart: IncomeTimeline = { months, series, totals }
  const actual = totals.slice(0, end)
  const total = sum(actual)
  const recorded = actual.filter(amount => amount !== null).length
  const rows: IncomeRow[] = groups.map(group => {
    const value = sum(group.values.slice(0, end))
    const excluded = grouping !== 'person' && disabled.has(group.id)
    return {
      ...group, total: value, disabled: excluded,
      share: excluded || value === null || !total ? null : value * 100 / total,
    }
  }).sort((a, b) => {
    if (a.total === null) return b.total === null ? 0 : 1
    return b.total === null ? -1 : b.total - a.total
  })
  const future = totals.slice(end).filter(amount => amount !== null).length
  return {
    chart, rows, total, recorded, grouping, missing: end - recorded, future, end,
    average: recorded && total !== null ? total / recorded : null,
    latest: actual[end - 1] ?? null,
    previous: actual[end - 2] ?? null,
    noneSelected: groups.length > 0 && !series.length,
  }
}

export type IncomeHistory = ReturnType<typeof incomeHistory>
