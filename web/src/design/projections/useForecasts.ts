import { computed, ref, shallowRef, watch } from 'vue'
import { getProjectionComparison } from '../../api/client'
import { useDataRefresh } from '../../composables/useDataRefresh'
import { tr } from '../../i18n'
import type { ProjectionComparison, ProjectionScenario } from '../../types'
import { scenarios } from './model'

export function useForecasts() {
  const { referenceDataVersion, dataPointsVersion } = useDataRefresh()
  const years = ref(10)
  const scenario = ref<ProjectionScenario>('base')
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
      const comparison = await getProjectionComparison(horizon)
      if (obsolete) return
      if (scenario.value !== 'base' && 'error' in comparison.alternatives[scenario.value]) scenario.value = 'base'
      answer.value = comparison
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
