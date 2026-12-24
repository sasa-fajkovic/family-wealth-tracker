import { tr } from '../i18n'
import { budgetVersion } from '../composables/useBudgetMonth'
import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue'
import { ApiError, getPersons, getSummary } from '../api/client'
import type { Person, SummaryResponse } from '../types'
import { useDataRefresh } from './useDataRefresh'
import { useSharedFilters } from './useSharedFilters'
import { useShowPlanned } from './useShowPlanned'

type View = 'wealth' | 'income'
const { range, person } = useSharedFilters()
const { showPlanned } = useShowPlanned()

export function getInsights(view: View) {
  return getSummary({
    range: view === 'wealth' ? 'max' : range.value, person: person.value ?? undefined, tracking: view === 'income', planned: showPlanned.value,
  })
}

export function useInsights(view: View) {
  const period = computed(() => view === 'wealth' ? 'max' : range.value)
  const { referenceDataVersion, dataPointsVersion } = useDataRefresh()
  const people = shallowRef<Person[]>([])
  const peopleError = ref<string | null>(null)
  const peopleLoading = ref(false)
  const snapshot = shallowRef<{ owner: string | null; summary: SummaryResponse } | null>(null)
  const current = computed(() => snapshot.value?.owner === person.value ? snapshot.value : null)
  const summary = computed(() => current.value?.summary ?? null)
  const loading = ref(true)
  const error = ref<string | null>(null)
  let peopleRequest = 0
  let summaryRequest = 0

  async function loadPeople() {
    const id = ++peopleRequest
    peopleLoading.value = true
    try {
      await getPersons().show(list => {
        if (id !== peopleRequest) return
        people.value = list
        peopleError.value = null
        if (person.value && !list.some(p => p.id === person.value)) person.value = null
      })
    } catch (err) {
      if (id === peopleRequest) peopleError.value = err instanceof ApiError ? err.message : tr('couldNotLoadPeople')
    } finally {
      if (id === peopleRequest) peopleLoading.value = false
    }
  }

  async function reload() {
    const id = ++summaryRequest
    const owner = person.value
    loading.value = true
    try {
      await getInsights(view).show(summary => {
        if (id !== summaryRequest) return
        snapshot.value = { owner, summary }
        error.value = null
        loading.value = false
      })
    } catch (err) {
      if (id !== summaryRequest) return
      snapshot.value = null
      error.value = err instanceof ApiError ? err.message : tr('couldNotLoadTheSelectedPeriod')
    } finally {
      if (id === summaryRequest) loading.value = false
    }
  }

  watch(referenceDataVersion, loadPeople, { immediate: true })
  watch([period, person, showPlanned, referenceDataVersion, dataPointsVersion, budgetVersion], reload, { immediate: true })
  onScopeDispose(() => {
    peopleRequest++
    summaryRequest++
  })

  return {
    person, people, peopleError, peopleLoading, loadPeople, showPlanned,
    summary, loading, error, reload,
  }
}
