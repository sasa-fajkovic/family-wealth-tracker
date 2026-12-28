import { computed, ref, shallowRef, watch } from 'vue'
import { getDataPoints } from '../api/client'
import { historyItems } from '../design/history/history'
import { tr } from '../i18n'
import type { DataPoint } from '../types'
import { currentMonth } from '../utils/budget'
import { useDataRefresh } from './useDataRefresh'
import { provideInventory } from './useInventory'

export function useRecords() {
  const inventory = provideInventory(ref(currentMonth()))
  const { categories, people } = inventory
  const { dataPointsVersion } = useDataRefresh()
  const points = shallowRef<DataPoint[]>()
  const problem = ref('')
  let sequence = 0

  async function load() {
    const id = ++sequence
    try {
      await getDataPoints().show(result => { if (id === sequence) points.value = result })
      if (id === sequence) problem.value = ''
    } catch (e) {
      if (id === sequence) problem.value = e instanceof Error ? e.message : tr('unexpectedError')
    }
  }
  watch(dataPointsVersion, load, { immediate: true })

  return {
    categories, people,
    items: computed(() => historyItems(inventory.items.value, categories.value, people.value)),
    points: computed(() => inventory.loading.value ? undefined : points.value),
    error: computed(() => inventory.error.value || problem.value),
    retry() {
      void load()
      inventory.refresh()
    },
  }
}
