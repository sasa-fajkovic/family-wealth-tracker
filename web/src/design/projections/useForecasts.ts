import { tr } from '../../i18n'
import { computed, ref, shallowRef, watch } from 'vue'
import { useDataRefresh } from '../../composables/useDataRefresh'
import { getProjectionComparison } from '../../api/client'
import type { ProjectionComparison, ProjectionScenario } from '../../types'
import { paths, scenarios, snapshot, type Forecasts, type Household } from './model'

interface ForecastData extends Household {
  forecasts: Forecasts
  issues: string[]
  alternatives: ProjectionComparison['alternatives']
}

export function useForecasts(show: () => boolean) {
  const { referenceDataVersion, dataPointsVersion } = useDataRefresh()
  const years = ref(10)
  const scenario = ref<ProjectionScenario>('base')
  const hidden = ref(new Set<string>())
  const data = shallowRef<ForecastData>()
  const loading = ref(true)
  const error = ref('')
  const retry = ref(0)
  const horizon = computed<number | undefined>(previous => show() ? years.value : previous)
  watch([horizon, referenceDataVersion, dataPointsVersion, retry], async ([period], _, onCleanup) => {
    if (!period) return
    let obsolete = false
    onCleanup(() => { obsolete = true })
    loading.value = true
    error.value = ''
    try {
      const { historical, projection, alternatives, categories, assets } = await getProjectionComparison(period)
      if (obsolete) return
      const forecasts: Forecasts = { base: { historical, projection } }
      const issues: string[] = []
      for (const id of ['conservative', 'aggressive'] as const) {
        const alternative = alternatives[id]
        if ('error' in alternative) issues.push(tr('ratesUnavailable', { rates: scenarios.find(s => s.id === id)!.name }) + ' ' + alternative.error)
        else forecasts[id] = { historical, projection: alternative }
      }
      if (!forecasts[scenario.value]) scenario.value = 'base'
      data.value = { forecasts, categories, assets, issues, alternatives }
      hidden.value = new Set([...hidden.value].filter(id => categories.some(c => c.id === id)))
    } catch (e) {
      if (!obsolete) error.value = e instanceof Error ? e.message : tr('unableToLoadProjections')
    } finally {
      if (!obsolete) loading.value = false
    }
  }, { immediate: true })

  const options = computed(() => data.value
    ? snapshot(data.value.forecasts.base, data.value, new Set()).series
    : [])
  const forecasts = computed(() => data.value
    ? paths(data.value.forecasts, data.value, hidden.value)
    : [])
  const selected = computed(() => forecasts.value.find(s => s.id === scenario.value))
  const debts = computed(() => options.value.filter(c => c.debt))
  const debtIncluded = computed(() => debts.value.some(c => !hidden.value.has(c.id)))
  function toggle(id: string) {
    if (hidden.value.has(id)) hidden.value.delete(id)
    else hidden.value.add(id)
  }
  function toggleDebt() {
    const hide = debtIncluded.value
    debts.value.forEach(c => hide ? hidden.value.add(c.id) : hidden.value.delete(c.id))
  }
  return { years, scenario, hidden, data, loading, error, retry, options, forecasts, selected, debts, debtIncluded, toggle, toggleDebt }
}
