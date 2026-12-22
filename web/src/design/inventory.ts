import { tr } from '../i18n'
import { budgetVersion } from '../composables/useBudgetMonth'
import { computed, provide, shallowRef, ref, watch, type InjectionKey, type Ref } from 'vue'
import { ApiError, batchUpsertDataPoints, getHouseholdMonth } from '../api/client'
import { useDataRefresh } from '../composables/useDataRefresh'
import type { HouseholdMonth } from '../types'

export const inventoryKey: InjectionKey<ReturnType<typeof provideInventory>> = Symbol('inventory')

export function provideInventory(month: Readonly<Ref<string>>) {
  const { referenceDataVersion, dataPointsVersion } = useDataRefresh()
  const snapshot = shallowRef<HouseholdMonth>()
  const error = ref('')
  const retry = ref(0)
  const reading = ref(false)
  const refresh = () => { retry.value++ }
  watch([month, referenceDataVersion, dataPointsVersion, retry, budgetVersion], async ([key], _, onCleanup) => {
    let stale = false
    onCleanup(() => { stale = true })
    reading.value = true
    try {
      const result = await getHouseholdMonth(key)
      if (stale) return
      snapshot.value = result
      error.value = ''
    } catch (e) {
      if (!stale) error.value = e instanceof ApiError ? e.message : tr('couldNotLoadHouseholdData')
    } finally {
      if (!stale) reading.value = false
    }
  }, { immediate: true })

  const current = computed(() => snapshot.value?.month === month.value ? snapshot.value : undefined)
  const inventory = {
    month, error, reading, refresh,
    loading: computed(() => !snapshot.value && reading.value),
    expenses: computed(() => current.value?.expenses ?? []),
    propertyExpenses: computed(() => current.value?.property_expenses ?? []),
    items: computed(() => snapshot.value?.assets ?? []),
    categories: computed(() => snapshot.value?.categories ?? []),
    people: computed(() => snapshot.value?.persons ?? []),
    balances: computed(() => new Map(current.value?.balances.map(balance => [balance.asset_id, balance]))),
    months: computed(() => current.value ? [...current.value.history_months, current.value.month] : []),
  }
  provide(inventoryKey, inventory)
  return inventory
}

export async function saveAmount(assetId: string, month: string, value: number) {
  const result = await batchUpsertDataPoints({ items: [{ asset_id: assetId, year_month: month, value }] })
  if (result.failed) throw new Error(result.errors[0]?.error || tr('couldNotSaveThisAmount'))
  useDataRefresh().notifyDataPointsChanged()
}
