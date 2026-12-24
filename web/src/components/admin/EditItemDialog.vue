<script setup lang="ts">
import { tr } from '../../i18n'
import { computed, inject, ref } from 'vue'
import AssetModal from './AssetModal.vue'
import { ApiError, updateAsset } from '../../api/client'
import { refreshBudget } from '../../composables/useBudgetMonth'
import { useDataRefresh } from '../../composables/useDataRefresh'
import { inventoryKey } from '../../composables/useInventory'
import { owed } from '../../utils/debts'
import type { Asset, CreateAssetPayload, UpdateAssetPayload } from '../../types'

const props = defineProps<{ item: Asset }>()
const emit = defineEmits<{ close: [] }>()
const { items, people, categories, balances } = inject(inventoryKey)!
const { notifyReferenceDataChanged } = useDataRefresh()
const kind = computed(() => categories.value.find(category => category.id === props.item.category_id)!.type as 'asset' | 'liability' | 'cash-inflow')
const span = balances.value.get(props.item.id)?.span
const start = span?.months.length ? { month: span.months[0], amount: owed(span.values[0])! } : undefined
const saving = ref(false)
const problem = ref<string | null>(null)

async function save(payload: CreateAssetPayload | UpdateAssetPayload) {
  if (saving.value) return
  saving.value = true
  problem.value = null
  try {
    await updateAsset(props.item.id, payload as UpdateAssetPayload)
    notifyReferenceDataChanged()
    refreshBudget()
    emit('close')
  } catch (e) {
    problem.value = e instanceof ApiError ? e.message : tr('unexpectedError')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <AssetModal mode="edit" :item="item" :kind="kind" :start="start" :categories="categories.filter(category => category.type === kind)" :persons="people"
    :items="items" :all-categories="categories" :saving="saving" :save-error="problem" :on-save="save" :on-cancel="() => emit('close')" />
</template>
