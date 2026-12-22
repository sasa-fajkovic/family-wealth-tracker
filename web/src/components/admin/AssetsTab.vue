<script setup lang="ts">
import { tr } from '../../i18n'
import { ref, computed, inject } from 'vue'
import { currentMonth, linkedCutoff, monthName, shiftMonth } from '../../utils/budget'
import { householdMonth } from '../../design/month'
import { useRoute } from 'vue-router'
import { inventoryKey } from '../../design/inventory'
import Inventory from '../../design/Inventory.vue'
import { updateAsset, getBudgetState, setIncomeArchived, getDataPointsPage, deleteAsset, ApiError } from '../../api/client'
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

async function reviewBudgetEnd(item: Asset, closingMonth?: string) {
  const { budget, revision } = await getBudgetState()
  const through = closingMonth ?? currentMonth()
  const end = shiftMonth(through, 1)
  const affected = budget.rules.some(rule => rule.asset_id === item.id && linkedCutoff(rule, end))
  if (!affected) return
  const stop = closingMonth ? tr('close') : tr('archive')
  const accepted = await confirmDanger({
    title: `${stop} “${item.name}”?`,
    review: tr('endBudgetDetails', { month: monthName(through) }),
    message: tr('laterPaymentsWillStopYouLlNeedTo'),
    action: stop + ' ' + tr('andEndSchedule'),
  })
  return accepted ? revision : false
}

async function handleSave(payload: CreateAssetPayload | UpdateAssetPayload) {
  if (saving.value) return
  saving.value = true
  saveError.value = null
  try {
    if (modal.value?.mode === 'edit') {
      const item = modal.value.item
      const update = payload as UpdateAssetPayload
      const revision = props.categoryType !== 'asset' && update.closed_at && update.closed_at !== item.closed_at
        ? await reviewBudgetEnd(item, update.closed_at) : undefined
      if (revision === false) return
      await updateAsset(item.id, update, revision)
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
    const revision = item.archived ? undefined : await reviewBudgetEnd(item)
    if (revision === false) return
    await setIncomeArchived(item.id, !item.archived, revision)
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
    const [{ total }, budget] = await Promise.all([
      getDataPointsPage({ asset_id: row.id, limit: 1 }),
      props.categoryType === 'asset' ? undefined : getBudgetState(),
    ])
    const linked = budget?.budget.rules.filter(rule => rule.asset_id === row.id).length ?? 0
    const rules = linked ? ' ' + tr(linked === 1 ? 'linkedRule' : 'linkedRules', { count: linked }) : ''
    const noun = props.categoryType === 'cash-inflow' ? tr('incomeSource') : props.categoryType === 'liability' ? tr('debtNoun') : tr('assetNoun')
    const history = total === 1 ? tr('1RecordedEntry') : tr('historyEntries', { total })
    const alternative = props.categoryType === 'cash-inflow' && !row.archived ? ' ' + tr('youCanArchiveItToKeepItsHistory') : ''
    if (!await confirmDanger({
      title: tr('deleteNamed', { name: row.name }),
      review: tr('reviewHistory', { noun, history, rules, alternative }),
      message: total || linked ? tr('deleteWithHistory', { noun, history, rules }) : tr('deleteReferenceMessage', { noun, move: '' }),
      action: tr('deletePermanently'),
    })) return
    const result = await deleteAsset(row.id, total, linked ? budget?.revision : undefined)
    if (!result.ok) {
      deleteError.value = tr('theRecordedEntriesOrLinkedBudgetChangedReview')
      inventory.refresh()
      return
    }
    notifyReferenceDataChanged()
    if (total) notifyDataPointsChanged()
    if (linked) refreshBudget()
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
      :entity-label="(categoryType === 'liability' ? 'debt' : categoryType === 'cash-inflow' ? $t('incomeSource') : 'asset')"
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
