<script setup lang="ts">
import { tr } from '../../i18n'
import { ref, computed, inject } from 'vue'
import { useRoute } from 'vue-router'
import { inventoryKey } from '../../composables/useInventory'
import Inventory from '../../design/Inventory.vue'
import { setIncomeArchived, countDataPoints, deleteAsset, ApiError } from '../../api/client'
import type { Asset, Category } from '../../types/index'
import CreateItemDialog from './CreateItemDialog.vue'
import { refreshBudget } from '../../composables/useBudgetMonth'
import EditItemDialog from './EditItemDialog.vue'
import Button from 'primevue/button'
import Message from 'primevue/message'
import Skeleton from 'primevue/skeleton'
import { useDangerConfirm } from '../../composables/useDangerConfirm'
import { useDataRefresh } from '../../composables/useDataRefresh'

type Kind = Exclude<Category['type'], 'expense'>
type Row = Asset & { kind: Kind }
const props = defineProps<{ income?: boolean }>()

const route = useRoute()
const inventory = inject(inventoryKey)!
const rows = inventory.items
const categories = inventory.categories
const persons = inventory.people
const { loading, error } = inventory
const creating = ref<Kind>()
const editing = ref<Asset>()
const archiveError = ref('')
const archiving = ref(false)
const deleteError = ref('')
const confirmDanger = useDangerConfirm()
const deleting = ref(false)
const { notifyReferenceDataChanged, notifyDataPointsChanged } = useDataRefresh()

const categoryMap = computed(() => Object.fromEntries(categories.value.map(c => [c.id, c])))
const personMap = computed(() => Object.fromEntries(persons.value.map(p => [p.id, p])))

const kinds = computed<string[]>(() => props.income ? ['cash-inflow'] : ['asset', 'liability'])
const filteredCategories = computed(() => categories.value.filter(({ type }) => kinds.value.includes(type)))
const kindOf = computed(() => new Map(filteredCategories.value.map(({ id, type }) => [id, type as Kind])))

const displayRows = computed(() =>
  rows.value
    .filter(asset => kindOf.value.has(asset.category_id))
    .map(asset => ({
      ...asset,
      kind: kindOf.value.get(asset.category_id)!,
      categoryName: categoryMap.value[asset.category_id]?.name ?? asset.category_id,
      personName: personMap.value[asset.person_id ?? '']?.name ?? '—',
    }))
)

async function toggleArchive(item: Asset) {
  if (archiving.value) return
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

async function handleDeleteClick(row: Row) {
  if (deleting.value) return
  deleting.value = true
  deleteError.value = ''
  try {
    const total = await countDataPoints(row.id)
    const noun = tr(({ asset: 'assetNoun', liability: 'debtNoun', 'cash-inflow': 'incomeSource' } as const)[row.kind])
    const history = total === 1 ? tr('1RecordedEntry') : tr('historyEntries', { total })
    const alternative = props.income && !row.archived ? ' ' + tr('youCanArchiveItToKeepItsHistory') : ''
    if (!await confirmDanger({
      title: tr('deleteNamed', { name: row.name }),
      review: tr('reviewHistory', { noun, history, alternative }),
      message: total ? tr('deleteWithHistory', { noun, history }) : tr('deleteReferenceMessage', { noun, move: '' }),
      action: tr('deletePermanently'),
    })) return
    if (!await deleteAsset(row.id, total)) {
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
  creating.value = props.income ? 'cash-inflow' : route.query.view === 'debts' ? 'liability' : 'asset'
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
      :income="income"
      :people="persons"
      :categories="filteredCategories"
      @create="creating = $event"
      @edit="editing = $event"
      :archiving="archiving"
      @archive="toggleArchive"
      @remove="handleDeleteClick"
    />

    <CreateItemDialog v-if="creating"
      :action="{ kind: creating, month: inventory.month.value, category: String(route.query.category ?? ''), person: String(route.query.person ?? '') }"
      @close="creating = undefined" />
    <EditItemDialog v-if="editing" :item="editing" @close="editing = undefined" />
  </div>
</template>
