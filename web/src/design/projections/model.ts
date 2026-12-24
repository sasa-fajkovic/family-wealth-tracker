import { locale, tr } from '../../i18n.ts'
import type { ProjectionComparison } from '../../types'
import { formatEur as amount, formatMonth } from '../../utils/format.ts'
import { rateFmt } from '../../utils/formatters.ts'

const factor = new Intl.NumberFormat(locale)
export const scenarios = ([
  { id: 'conservative', multiplier: 0.5 },
  { id: 'base', multiplier: 1 },
  { id: 'aggressive', multiplier: 1.5 },
] as const).map(scenario => ({ ...scenario, name: tr('timesRates', { factor: factor.format(scenario.multiplier) }) }))
export type Amount = number | null

export function total(values: Amount[]): Amount {
  return values.reduce<Amount>((sum, value) => value === null ? sum : (sum ?? 0) + value, null)
}

export function difference(end: Amount, start: Amount): Amount {
  return end === null || start === null ? null : Math.round((end - start) * 100) / 100 || 0
}

export { amount }

export function growthNote({ expected_end }: Pick<ProjectionComparison['assets'][number], 'expected_end'>, rate: number, asOf: string) {
  return expected_end && expected_end > asOf ? tr('until', { month: formatMonth(expected_end, 'short') }) : rateFmt.format(rate) + ' ' + tr('perYear')
}
