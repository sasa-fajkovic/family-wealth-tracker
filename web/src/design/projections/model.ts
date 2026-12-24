import { scenarioRates } from '../../../../server/src/shared/scenarios.ts'
import { locale, tr } from '../../i18n.ts'
import type { ProjectionComparison } from '../../types'
import { formatMonth } from '../../utils/format.ts'
import { rateFmt } from '../../utils/formatters.ts'

const factor = new Intl.NumberFormat(locale)
export const scenarios = (['conservative', 'base', 'aggressive'] as const).map(id => (
  { id, multiplier: scenarioRates[id], name: tr('timesRates', { factor: factor.format(scenarioRates[id]) }) }))
export type Amount = number | null

export function total(values: Amount[]): Amount {
  return values.reduce<Amount>((sum, value) => value === null ? sum : (sum ?? 0) + value, null)
}

export function difference(end: Amount, start: Amount): Amount {
  return end === null || start === null ? null : Math.round((end - start) * 100) / 100 || 0
}

export function growthNote({ expected_end }: Pick<ProjectionComparison['assets'][number], 'expected_end'>, rate: number, asOf: string) {
  return expected_end && expected_end > asOf ? tr('until', { month: formatMonth(expected_end, 'short') }) : rateFmt.format(rate) + ' ' + tr('perYear')
}
