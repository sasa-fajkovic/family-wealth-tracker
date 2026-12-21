<script setup lang="ts">
import { ref, computed, inject } from 'vue'
import { householdMonth } from '../../design/month'
import { useRoute } from 'vue-router'
import { inventoryKey, saveAmount } from '../../design/inventory'
import Inventory from '../../design/Inventory.vue'
import { createAsset, updateAsset, setIncomeArchived, getDataPointsPage, deleteAsset, ApiError } from '../../api/client'
import type { Asset, CreateAssetPayload, UpdateAssetPayload } from '../../types/index'
import AssetModal from './AssetModal.vue'
import Button from 'primevue/button'
import Message from 'primevue/message'
import Skeleton from 'primevue/skeleton'
import Dialog from 'primevue/dialog'
import { useDangerConfirm } from '../../composables/useDangerConfirm'
import { useDataRefresh } from '../../composables/useDataRefresh'

type ModalState = { mode: 'create' } | { mode: 'edit'; item: Asset }

const props = defineProps<{
  categoryType: 'asset' | 'cash-inflow' | 'liability'
}>()

const route = useRoute()
const inventory = inject(inventoryKey)!
const rows = inventory.items
const categories = inventory.categories
const persons = inventory.people
const { loading, error } = inventory
const modal = ref<ModalState | null>(null)
const saving = ref(false)
const saveError = ref<string | null>(null)
const archiveError = ref('')
const archiving = ref(false)
const deleteError = ref('')
const partial = ref<{ id: string; month: string; amount: number } | null>(null)
const confirmDanger = useDangerConfirm()
const deleting = ref(false)
const { notifyReferenceDataChanged, notifyDataPointsChanged } = useDataRefresh()

const categoryMap = computed(() => Object.fromEntries(categories.value.map(c => [c.id, c])))
const personMap = computed(() => Object.fromEntries(persons.value.map(p => [p.id, p])))

// Only categories matching the current tab type
const filteredCategories = computed(() =>
  categories.value.filter(c => c.type === props.categoryType),
)
const filteredCategoryIds = computed(() => new Set(filteredCategories.value.map(c => c.id)))

const displayRows = computed(() =>
  rows.value
    .filter(asset => filteredCategoryIds.value.has(asset.category_id))
    .map(asset => ({
      ...asset,
      categoryName: categoryMap.value[asset.category_id]?.name ?? asset.category_id,
      personName: personMap.value[asset.person_id ?? '']?.name ?? '—',
    }))
)

async function handleSave(payload: CreateAssetPayload | UpdateAssetPayload, balance?: { amount: number; month: string }) {
  if (saving.value) return
  saving.value = true
  saveError.value = null
  try {
    if (modal.value?.mode === 'create') {
      const item = await createAsset(payload as CreateAssetPayload)
      if (balance) {
        try {
          await saveAmount(item.id, balance.month, balance.amount)
        } catch {
          partial.value = { ...balance, id: item.id }
        }
      }
    } else if (modal.value?.mode === 'edit') {
      await updateAsset((modal.value as { mode: 'edit'; item: Asset }).item.id, payload as UpdateAssetPayload)
    }
    modal.value = null
    notifyReferenceDataChanged()
  } catch (e) {
    saveError.value = e instanceof ApiError ? e.message : 'Unexpected error'
  } finally {
    saving.value = false
  }
}

const editItem = computed(() =>
  modal.value?.mode === 'edit' ? (modal.value as { mode: 'edit'; item: Asset }).item : undefined
)

async function toggleArchive(item: Asset) {
  if (archiving.value || props.categoryType !== 'cash-inflow') return
  archiveError.value = ''
  archiving.value = true
  try {
    await setIncomeArchived(item.id, !item.archived)
    notifyReferenceDataChanged()
  } catch (e) {
    archiveError.value = e instanceof ApiError ? e.message : 'Could not change the income source. Try again.'
  } finally {
    archiving.value = false
  }
}

async function handleDeleteClick(row: Asset) {
  if (deleting.value) return
  deleting.value = true
  deleteError.value = ''
  try {
    const { total } = await getDataPointsPage({ asset_id: row.id, limit: 1 })
    const noun = props.categoryType === 'cash-inflow' ? 'income source' : props.categoryType === 'liability' ? 'debt' : 'asset'
    const history = total === 1 ? '1 recorded entry' : `${total} recorded entries`
    const alternative = props.categoryType === 'cash-inflow' && !row.archived ? ' You can archive it to keep its history.' : ''
    if (!await confirmDanger({
      title: `Delete “${row.name}”?`,
      review: `This ${noun} has ${history}.${alternative}`,
      message: total ? `This will permanently delete the ${noun} and ${history} across all months. You can’t undo this.` : `This will permanently delete the ${noun}. You can’t undo this.`,
      action: 'Delete permanently',
    })) return
    const result = await deleteAsset(row.id, total)
    if (!result.ok) {
      deleteError.value = 'The recorded entries changed. Review the item again before deleting it.'
      inventory.refresh()
      return
    }
    notifyReferenceDataChanged()
    if (total) notifyDataPointsChanged()
  } catch (e) {
    deleteError.value = e instanceof ApiError ? e.message : 'Could not remove this item.'
  } finally {
    deleting.value = false
  }
}

async function retryBalance() {
  if (!partial.value) return
  const { id, month, amount } = partial.value
  saving.value = true
  try {
    await saveAmount(id, month, amount)
    partial.value = null
  } catch (e) {
    saveError.value = e instanceof Error ? e.message : 'Could not save this amount.'
  } finally {
    saving.value = false
  }
}

function openCreate() {
  saveError.value = null
  modal.value = { mode: 'create' }
}

defineExpose({ openCreate })
</script>

<template>
  <div>
    <div v-if="error" class="mb-4">
      <Message severity="error" class="w-full">Could not load data: {{ error }}</Message>
      <div class="mt-2">
        <Button label="Retry" text size="small" @click="inventory.refresh()" />
      </div>
    </div>

    <Message v-if="deleteError" severity="error" class="mb-4">{{ deleteError }}</Message>
    <Message v-if="archiveError" severity="error" class="mb-4">{{ archiveError }}</Message>
    <Skeleton v-if="loading" height="8rem" border-radius="8px" />

    <Inventory
      v-else-if="!error"
      :rows="displayRows"
      :kind="categoryType"
      :people="persons"
      :categories="filteredCategories"
      @create="openCreate"
      @edit="item => { saveError = null; modal = { mode: 'edit', item } }"
      :archiving="archiving"
      @archive="toggleArchive"
      @remove="handleDeleteClick"
    />

    <Dialog v-if="partial" visible modal header="Item saved without its amount" :closable="false" :style="{ width: '30rem' }">
      <p>We couldn’t save the first amount. Retry now or add it later in Balances.</p>
      <p v-if="saveError" role="alert">{{ saveError }}</p>
      <template #footer>
        <Button label="Later" severity="secondary" outlined :disabled="saving" @click="partial = null" />
        <Button label="Retry amount" :loading="saving" @click="retryBalance" />
      </template>
    </Dialog>

    <AssetModal
      v-if="modal"
      :mode="modal.mode"
      :item="editItem"
      :entity-label="(categoryType === 'liability' ? 'debt' : categoryType === 'cash-inflow' ? 'income source' : 'asset')"
      :kind="categoryType"
      :preferred-person="String(route.query.person ?? '')"
      :preferred-category="String(route.query.category ?? '')"
      :preferred-month="householdMonth(route.query.month)"
      :categories="filteredCategories"
      :persons="persons"
      :existing-ids="rows.map(a => a.id)"
      :saving="saving"
      :save-error="saveError"
      :on-save="handleSave"
      :on-cancel="() => { modal = null; saveError = null; }"
    />
  </div>
</template>
