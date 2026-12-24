import { computed } from 'vue'
import { useSharedFilters } from '../../composables/useSharedFilters'
import type { RangeKey } from '../../types'

export const spans = { '1y': 12, '3y': 36, '5y': 60, max: Infinity }
export type Span = keyof typeof spans
const nearest: Partial<Record<RangeKey, Span>> = { ytd: '1y', '6m': '1y', '2y': '3y', '10y': 'max' }

export function useRange() {
  const { range } = useSharedFilters()
  const span = computed({
    get: (): Span => nearest[range.value] ?? range.value as Span,
    set: value => { range.value = value },
  })
  return { span, months: computed(() => spans[span.value]) }
}
