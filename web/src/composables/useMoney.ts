import { computed, ref, shallowRef, watch } from 'vue'
import { ApiError, getBudgetState, getSummary } from '../api/client'
import { costEntries, incomeEntries, pocketEntries, wealthEntries } from '../design/insights/money'
import { tr } from '../i18n'
import type { SummaryResponse } from '../types'
import type { Budget } from '../types/budget'
import { currentMonth } from '../utils/budget'
import { budgetVersion } from './useBudgetMonth'
import { useDataRefresh } from './useDataRefresh'
import { provideInventory } from './useInventory'

export const getIncome = () => getSummary({ range: 'max', tracking: true, planned: true })

export function useMoney() {
  const household = provideInventory(ref(currentMonth()))
  const { referenceDataVersion, dataPointsVersion } = useDataRefresh()
  const summary = shallowRef<SummaryResponse>()
  const budget = shallowRef<Budget>()
  const failed = ref('')
  const reading = ref(false)
  const retry = ref(0)
  watch([referenceDataVersion, dataPointsVersion, budgetVersion, retry], async (_, __, onCleanup) => {
    let stale = false
    onCleanup(() => { stale = true })
    reading.value = true
    try {
      await Promise.all([
        getIncome().show(answer => { if (!stale) summary.value = answer }),
        getBudgetState().show(answer => { if (!stale) budget.value = answer.budget }),
      ])
      if (!stale) failed.value = ''
    } catch (cause) {
      if (!stale) failed.value = cause instanceof ApiError ? cause.message : tr('couldNotLoadTheSelectedPeriod')
    } finally {
      if (!stale) reading.value = false
    }
  }, { immediate: true })

  const now = computed(() => summary.value?.current_month ?? currentMonth())
  const ready = computed(() => !!summary.value && !!budget.value && !household.loading.value)
  return {
    now,
    error: computed(() => failed.value || household.error.value),
    reading: computed(() => reading.value || household.reading.value),
    entries: computed(() => !ready.value ? undefined : {
      income: incomeEntries(summary.value!, household.people.value, household.items.value, now.value),
      costs: costEntries(budget.value!.months, household.categories.value, household.items.value, household.people.value),
      pockets: pocketEntries(budget.value!.months, budget.value!.pockets),
      wealth: wealthEntries(budget.value!.months, household.items.value, household.people.value),
    }),
    reload() {
      retry.value++
      household.refresh()
    },
  }
}
