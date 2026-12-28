import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue'
import { ApiError, getSummary } from '../api/client'
import { budgetVersion } from '../composables/useBudgetMonth'
import { tr } from '../i18n'
import type { SummaryResponse } from '../types'
import { useDataRefresh } from './useDataRefresh'
import { useSharedFilters } from './useSharedFilters'

const { person } = useSharedFilters()

export function getWealth() {
  return getSummary({ range: 'max', person: person.value ?? undefined, planned: true })
}

export function useWealth() {
  const { referenceDataVersion, dataPointsVersion } = useDataRefresh()
  const snapshot = shallowRef<{ owner: string | null; summary: SummaryResponse }>()
  const summary = computed(() => snapshot.value?.owner === person.value ? snapshot.value.summary : undefined)
  const loading = ref(true)
  const error = ref('')
  let request = 0

  async function reload() {
    const id = ++request
    const owner = person.value
    loading.value = true
    try {
      await getWealth().show(summary => {
        if (id !== request) return
        snapshot.value = { owner, summary }
        error.value = ''
        loading.value = false
      })
    } catch (err) {
      if (id === request) error.value = err instanceof ApiError ? err.message : tr('couldNotLoadTheSelectedPeriod')
    } finally {
      if (id === request) loading.value = false
    }
  }

  watch([person, referenceDataVersion, dataPointsVersion, budgetVersion], reload, { immediate: true })
  onScopeDispose(() => { request++ })

  return { summary, loading, error, reload }
}
