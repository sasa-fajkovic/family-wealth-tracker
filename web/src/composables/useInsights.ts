import { tr } from '../i18n'
import { budgetVersion } from '../composables/useBudgetMonth'
import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue'
import { ApiError, getPersons, getSummary } from '../api/client'
import type { Person, SummaryResponse } from '../types'
import { recordedSummary } from '../utils/observations'
import { useDataRefresh } from './useDataRefresh'
import { useSharedFilters } from './useSharedFilters'
import { useShowPlanned } from './useShowPlanned'

interface Snapshot {
  owner: string | null
  summary: SummaryResponse
  income: SummaryResponse | null
}

export function useInsights(view: 'wealth' | 'income') {
  const { range, person } = useSharedFilters()
  const { showPlanned } = useShowPlanned()
  const { referenceDataVersion, dataPointsVersion } = useDataRefresh()
  const people = shallowRef<Person[]>([])
  const peopleError = ref<string | null>(null)
  const peopleLoading = ref(false)
  const snapshot = shallowRef<Snapshot | null>(null)
  const current = computed(() => snapshot.value?.owner === person.value ? snapshot.value : null)
  const timeline = computed(() => current.value?.summary ?? null)
  const recorded = computed(() => timeline.value ? recordedSummary(timeline.value) : null)
  const income = computed(() => current.value?.income ?? null)
  const loading = ref(true)
  const error = ref<string | null>(null)
  let peopleRequest = 0
  let summaryRequest = 0

  async function loadPeople() {
    const id = ++peopleRequest
    peopleLoading.value = true
    try {
      const list = await getPersons()
      if (id !== peopleRequest) return
      people.value = list
      peopleError.value = null
      if (person.value && !list.some(p => p.id === person.value)) person.value = null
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
      const options = { range: range.value, person: owner ?? undefined }
      const [summary, cash] = await Promise.all([
        getSummary({ ...options, tracking: view === 'income', planned: showPlanned.value }),
        view === 'wealth' ? getSummary({ ...options, tracking: true }) : null,
      ])
      if (id !== summaryRequest) return
      snapshot.value = { owner, summary, income: cash }
      error.value = null
    } catch (err) {
      if (id !== summaryRequest) return
      snapshot.value = null
      error.value = err instanceof ApiError ? err.message : tr('couldNotLoadTheSelectedPeriod')
    } finally {
      if (id === summaryRequest) loading.value = false
    }
  }

  watch(referenceDataVersion, loadPeople, { immediate: true })
  watch([range, person, showPlanned, referenceDataVersion, dataPointsVersion, budgetVersion], reload, { immediate: true })
  onScopeDispose(() => {
    peopleRequest++
    summaryRequest++
  })

  return {
    person, people, peopleError, peopleLoading, loadPeople, showPlanned,
    timeline, recorded, income, loading, error, reload,
  }
}
