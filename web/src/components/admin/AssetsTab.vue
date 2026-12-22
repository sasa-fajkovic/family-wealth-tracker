<script setup lang="ts">
import { tr } from '../../i18n'
import { ref, computed, inject } from 'vue'
import { householdMonth } from '../../design/month'
import { useRoute } from 'vue-router'
import { inventoryKey } from '../../design/inventory'
import Inventory from '../../design/Inventory.vue'
import { updateAsset, setIncomeArchived, countDataPoints, deleteAsset, ApiError } from '../../api/client'
import type { Asset, CreateAssetPayload, UpdateAssetPayload } from '../../types/index'
import CreateItemDialog from './CreateItemDialog.vue'
import { refreshBudget } from '../../composables/useBudgetMonth'
import AssetModal from './AssetModal.vue'
import Button from 'primevue/button'
import Message from 'primevue/message'
import Skeleton from 'primevue/skeleton'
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

async function handleSave(payload: CreateAssetPayload | UpdateAssetPayload) {
  if (saving.value) return
  saving.value = true
  saveError.value = null
  try {
    if (modal.value?.mode === 'edit') {
      await updateAsset(modal.value.item.id, payload as UpdateAssetPayload)
    }
    modal.value = null
    notifyReferenceDataChanged()
    refreshBudget()
  } catch (e) {
    saveError.value = e instanceof ApiError ? e.message : tr('unexpectedError')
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
    refreshBudget()
    notifyReferenceDataChanged()
  } catch (e) {
    archiveError.value = e instanceof ApiError ? e.message : tr('couldNotChangeTheIncomeSourceTryAgain')
  } finally {
    archiving.value = false
  }
}

async function handleDeleteClick(row: Asset) {
  if (deleting.value) return
  deleting.value = true
  deleteError.value = ''
  try {
    const total = await countDataPoints(row.id)
    const noun = props.categoryType === 'cash-inflow' ? tr('incomeSource') : props.categoryType === 'liability' ? tr('debtNoun') : tr('assetNoun')
    const history = total === 1 ? tr('1RecordedEntry') : tr('historyEntries', { total })
    const alternative = props.categoryType === 'cash-inflow' && !row.archived ? ' ' + tr('youCanArchiveItToKeepItsHistory') : ''
    if (!await confirmDanger({
      title: tr('deleteNamed', { name: row.name }),
      review: tr('reviewHistory', { noun, history, alternative }),
      message: total ? tr('deleteWithHistory', { noun, history }) : tr('deleteReferenceMessage', { noun, move: '' }),
      action: tr('deletePermanently'),
    })) return
    const result = await deleteAsset(row.id, total)
    if (!result.ok) {
      deleteError.value = tr('theRecordedEntriesChangedReview')
      inventory.refresh()
      return
    }
    notifyReferenceDataChanged()
    if (total) notifyDataPointsChanged()
    refreshBudget()
  } catch (e) {
    deleteError.value = e instanceof ApiError ? e.message : tr('couldNotRemoveThisItem')
  } finally {
    deleting.value = false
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
      <Message severity="error" class="w-full">{{ $t('couldNotLoadData') }} {{ error }}</Message>
      <div class="mt-2">
        <Button :label="$t('retry')" text size="small" @click="inventory.refresh()" />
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

    <CreateItemDialog v-if="modal?.mode === 'create'"
      :action="{ kind: categoryType, month: inventory.month.value, category: String(route.query.category ?? ''), person: String(route.query.person ?? '') }"
      @close="modal = null" />
    <AssetModal
      v-else-if="modal"
      :mode="modal.mode"
      :item="editItem"
      :kind="categoryType"
      :preferred-month="householdMonth(route.query.month)"
      :categories="filteredCategories"
      :persons="persons"
      :items="rows" :all-categories="categories"
      :saving="saving"
      :save-error="saveError"
      :on-save="handleSave"
      :on-cancel="() => { modal = null; saveError = null; }"
    />
  </div>
</template>
