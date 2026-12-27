import { computed, ref, shallowRef, watch } from 'vue'
import { getProjectionComparison } from '../api/client'
import { useDataRefresh } from './useDataRefresh'
import { useQuery } from './useQuery'
import { tr } from '../i18n'
import type { ProjectionComparison, ProjectionScenario } from '../types'
import { scenarios } from '../design/projections/model'

export const firstYears = 10
export const horizons = Array.from({ length: 30 }, (_, i) => i + 1)

export function useForecasts() {
  const { referenceDataVersion, dataPointsVersion } = useDataRefresh()
  const query = useQuery()
  const [ahead, rates] = [query('years'), query('rates')]
  const years = computed({
    get: () => horizons.find(years => String(years) === ahead.value) ?? firstYears,
    set: next => { ahead.value = next === firstYears ? null : String(next) },
  })
  const scenario = computed<ProjectionScenario>({
    get: () => scenarios.find(({ id }) => id === rates.value)?.id ?? 'base',
    set: next => { rates.value = next === 'base' ? null : next },
  })
  const answer = shallowRef<ProjectionComparison>()
  const loading = ref(true)
  const error = ref('')
  const retry = ref(0)
  watch([years, referenceDataVersion, dataPointsVersion, retry], async ([horizon], _, onCleanup) => {
    let obsolete = false
    onCleanup(() => { obsolete = true })
    loading.value = true
    error.value = ''
    try {
      await getProjectionComparison(horizon).show(comparison => {
        if (obsolete) return
        if (scenario.value !== 'base' && 'error' in comparison.alternatives[scenario.value]) scenario.value = 'base'
        answer.value = comparison
        loading.value = false
      })
    } catch (e) {
      if (!obsolete) error.value = e instanceof Error ? e.message : tr('unableToLoadProjections')
    } finally {
      if (!obsolete) loading.value = false
    }
  }, { immediate: true })

  const forecast = computed(() => {
    if (!answer.value) return
    const { historical, projection, alternatives } = answer.value
    const other = scenario.value === 'base' ? projection : alternatives[scenario.value]
    return { historical, projection: 'error' in other ? projection : other }
  })
  const issues = computed(() => (['conservative', 'aggressive'] as const).flatMap(id => {
    const alternative = answer.value?.alternatives[id]
    return alternative && 'error' in alternative
      ? [tr('ratesUnavailable', { rates: scenarios.find(one => one.id === id)!.name }) + ' ' + alternative.error]
      : []
  }))
  return { years, scenario, answer, forecast, issues, loading, error, retry }
}
