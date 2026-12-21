<script setup lang="ts">
import { tr } from '../../i18n'
import { computed, inject, ref, toRef } from 'vue'
import Dialog from 'primevue/dialog'
import Button from 'primevue/button'
import AssetModal from './AssetModal.vue'
import { inventoryKey, provideInventory, saveAmount } from '../../design/inventory'
import { ApiError, createAsset } from '../../api/client'
import { useDataRefresh } from '../../composables/useDataRefresh'
import { refreshBudget } from '../../composables/useBudgetMonth'
import type { ItemAction } from '../../composables/useActionDialog'
import type { CreateAssetPayload, UpdateAssetPayload } from '../../types'
import type { MonthlyLink } from '../../types/budget'

const props = defineProps<{ action: ItemAction }>()
const emit = defineEmits<{ close: [] }>()
const inventory = inject(inventoryKey, null) ?? provideInventory(toRef(props.action, 'month'))
const { items, people, categories, loading, error } = inventory
const filtered = computed(() => categories.value.filter(c => c.type === props.action.kind))
const label = { asset: 'asset', liability: 'debt', 'cash-inflow': tr('incomeSource') }[props.action.kind]
const { notifyReferenceDataChanged, notifyDataPointsChanged } = useDataRefresh()
const saving = ref(false)
const saveError = ref<string | null>(null)
const partial = ref<{ id: string; month: string; amount: number } | null>(null)

async function save(payload: CreateAssetPayload | UpdateAssetPayload, balance?: { amount: number; month: string }, plan?: MonthlyLink) {
  if (saving.value) return
  saving.value = true
  saveError.value = null
  try {
    const item = await createAsset(payload as CreateAssetPayload, plan)
    if (plan?.initial_value !== undefined) notifyDataPointsChanged()
    if (balance) {
      try {
        await saveAmount(item.id, balance.month, balance.amount)
      } catch {
        partial.value = { ...balance, id: item.id }
      }
    }
    notifyReferenceDataChanged()
    refreshBudget()
    if (!partial.value) emit('close')
  } catch (e) {
    saveError.value = e instanceof ApiError ? e.message : tr('unexpectedError')
  } finally {
    saving.value = false
  }
}

async function retryBalance() {
  if (!partial.value) return
  const { id, month, amount } = partial.value
  saving.value = true
  try {
    await saveAmount(id, month, amount)
    emit('close')
  } catch (e) {
    saveError.value = e instanceof Error ? e.message : tr('couldNotSaveThisAmount')
  } finally {
    saving.value = false
  }
}

</script>

<template>
  <Dialog v-if="partial" visible modal :header="$t('itemSavedWithoutItsAmount')" :closable="false" :style="{ width: '30rem' }">
    <p>{{ $t('weCouldnTSaveTheFirstAmountRetry') }}</p>
    <p v-if="saveError" role="alert">{{ saveError }}</p>
    <template #footer>
      <Button :label="$t('later')" severity="secondary" outlined :disabled="saving" @click="emit('close')" />
      <Button :label="$t('retryAmount')" :loading="saving" @click="retryBalance" />
    </template>
  </Dialog>
  <Dialog v-else-if="error || loading" visible modal :header="$t('add') + ' ' + label" @update:visible="emit('close')">
    <p v-if="error" role="alert">{{ error }}</p>
    <p v-else role="status">{{ $t('loadingHousehold') }}</p>
    <Button v-if="error" :label="$t('retry')" @click="inventory.refresh" />
  </Dialog>
  <AssetModal v-else mode="create" :kind="action.kind" :entity-label="label"
    :preferred-person="action.person" :preferred-category="action.category" :preferred-month="action.month"
    :categories="filtered" :persons="people" :items="items" :all-categories="categories"
    :saving="saving" :save-error="saveError" :on-save="save" :on-cancel="() => emit('close')" />
</template>
