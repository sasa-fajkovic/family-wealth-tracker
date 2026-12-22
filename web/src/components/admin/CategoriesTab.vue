<script setup lang="ts">
import { tr } from '../../i18n'
import { categoryNames, categoryOptions } from './householdCategories'
import ActionLink from '../ui/ActionLink.vue'
import { ref, computed, inject } from 'vue'
import { Pencil, Plus, Search, Trash2 } from '@lucide/vue'
import { inventoryKey } from '../../design/inventory'
import { createCategory, updateCategory, ApiError } from '../../api/client'
import type { Expense, Category, CreateCategoryPayload, UpdateCategoryPayload } from '../../types/index'
import ExpenseDialog from './ExpenseDialog.vue'
import CategoryModal from './CategoryModal.vue'
import Glyph from '../../design/Glyph.vue'
import Button from 'primevue/button'
import Message from 'primevue/message'
import Skeleton from 'primevue/skeleton'
import DeleteReference from './DeleteReference.vue'
import Select from 'primevue/select'
import { useDataRefresh } from '../../composables/useDataRefresh'
import EmptyState from '../ui/EmptyState.vue'

type ModalState = { mode: 'create' } | { mode: 'edit'; item: Category }

const inventory = inject(inventoryKey)!
const rows = inventory.categories
const items = computed(() => [...inventory.items.value, ...inventory.expenses.value])
const query = ref('')
const views = { expense: 'expenses', asset: 'assets', liability: 'debts', 'cash-inflow': 'income' }
const byCategory = computed(() => {
  const groups = new Map<string, Expense[]>()
  for (const item of items.value) {
    const group = groups.get(item.category_id) ?? []
    group.push(item)
    groups.set(item.category_id, group)
  }
  return groups
})
const { loading, error } = inventory
const modal = ref<ModalState | null>(null)
const saving = ref(false)
const saveError = ref<string | null>(null)
const expenseCategory = ref<string>()
const removing = ref<Category>()
const { notifyReferenceDataChanged } = useDataRefresh()

async function handleSave(payload: CreateCategoryPayload | UpdateCategoryPayload) {
  saving.value = true
  saveError.value = null
  try {
    if (modal.value?.mode === 'create') {
      await createCategory(payload as CreateCategoryPayload)
    } else if (modal.value?.mode === 'edit') {
      await updateCategory((modal.value as { mode: 'edit'; item: Category }).item.id, payload as UpdateCategoryPayload)
    }
    modal.value = null
    notifyReferenceDataChanged()
  } catch (e) {
    saveError.value = e instanceof ApiError ? e.message : tr('unexpectedError')
  } finally {
    saving.value = false
  }
}

const TYPE_FILTER_OPTIONS = [
  { label: tr('allTypes'), value: '' },
  ...categoryOptions,
]

const typeFilter = ref<string | null>(null)

const filteredRows = computed(() => {
  const term = query.value.toLocaleLowerCase().trim()
  return rows.value.filter(c => (!typeFilter.value || c.type === typeFilter.value) &&
    (!term || c.name.toLocaleLowerCase().includes(term) || byCategory.value.get(c.id)?.some(item => item.name.toLocaleLowerCase().includes(term))))
})

function openCreate() {
  saveError.value = null
  modal.value = { mode: 'create' }
}

defineExpose({ openCreate })
</script>

<template>
  <div>
    <div class="house-tools">
      <label class="house-search"><Search /><input v-model="query" type="search" :placeholder="$t('search')" :aria-label="$t('findACategoryOrItem')" /></label>
      <Select
        v-model="typeFilter"
        :aria-label="$t('filterByType')"
        :options="TYPE_FILTER_OPTIONS"
        option-label="label"
        option-value="value"
        :placeholder="$t('allTypes')"
        show-clear
        class="w-40"
      />
    </div>

    <div v-if="error" class="mb-4">
      <Message severity="error" class="w-full">{{ $t('couldNotLoadData') }} {{ error }}</Message>
      <div class="mt-2">
        <Button :label="$t('retry')" text size="small" @click="inventory.refresh()" />
      </div>
    </div>

    <Skeleton v-if="loading" height="8rem" border-radius="8px" />

    <EmptyState v-else-if="!error && rows.length === 0" icon="pi pi-tags" :title="$t('noCategoriesYet')">
      {{ $t('click') }} <strong>{{ $t('addCategory') }}</strong> {{ $t('toGetStarted') }}
    </EmptyState>

    <div v-else-if="!error" class="house-members house-categories">
      <article v-for="row in filteredRows" :key="row.id" class="wt-card member-card" :style="{ '--tint': row.color }">
        <header>
          <Glyph :name="row.name" :type="row.type === 'cash-inflow' ? 'income' : row.type === 'expense' ? 'costs' : row.type" :icon="row.icon" :color="row.color" />
          <div>
            <h2>{{ row.name }}</h2>
            <p>{{ categoryNames[row.type] }}<template v-if="row.type === 'asset' || row.type === 'liability'"> · {{ +(row.projected_yearly_growth * 100).toFixed(2) }}{{ $t('annualProjection') }}</template></p>
          </div>
          <button type="button" :title="$t('editCategory')" :aria-label="$t('editCategory') + ' ' + row.name" @click="saveError = null; modal = { mode: 'edit', item: row }"><Pencil /></button>
          <button type="button" :title="$t('deleteCategory')" :aria-label="$t('deleteCategory') + ' ' + row.name" class="remove" @click="removing = row"><Trash2 /></button>
        </header>
        <div class="member-list">
          <template v-for="item in byCategory.get(row.id)?.slice(0,4)" :key="item.id">
            <RouterLink v-if="row.type === 'expense'" :to="{path:'/admin',query:{view:'expenses', month:inventory.month.value, category:row.id}}">
              <i aria-hidden="true"></i>{{ item.name }}
            </RouterLink>
            <RouterLink v-else :to="{path:'/data-points',query:{asset:item.id}}" :title="$t('historyFor') + ' ' + item.name">
              <i aria-hidden="true"></i>{{ item.name }}
            </RouterLink>
          </template>
          <span v-if="(byCategory.get(row.id)?.length ?? 0) > 4">+{{ byCategory.get(row.id)!.length - 4 }}</span>
          <p v-if="!byCategory.has(row.id)">{{ $t('noItemsYet') }}</p>
        </div>
        <footer>
          <button v-if="row.type === 'expense'" type="button" class="inline-new" :aria-label="$t('addItemTo') + ' ' + row.name" @click="expenseCategory = row.id"><Plus />{{ $t('addItem') }}</button>
          <ActionLink v-else :to="{path:'/admin',query:{ view:views[row.type], month:inventory.month.value, category:row.id, add:'1' }}" :aria-label="$t('addItemTo') + ' ' + row.name"><Plus />{{ $t('addItem') }}</ActionLink>
          <RouterLink v-if="byCategory.has(row.id)" :to="{path:'/admin',query:{ view:views[row.type], month:inventory.month.value, category:row.id }}">{{ $t('viewItems') }}{{ byCategory.get(row.id)?.length }})</RouterLink>
        </footer>
      </article>
      <p v-if="!filteredRows.length">{{ $t('noMatchingCategories') }} <button class="copy-amount" type="button" @click="query = ''; typeFilter = null">{{ $t('clearFilters') }}</button></p>
    </div>


    <ExpenseDialog v-if="expenseCategory" :category="expenseCategory" @close="expenseCategory = undefined" />
    <DeleteReference v-if="removing" :target="removing" @close="removing = undefined" />

    <CategoryModal
      v-if="modal"
      :mode="modal.mode"
      :item="modal.mode === 'edit' ? modal.item : undefined"
      :preferred-kind="typeFilter"
      :existing-colors="rows.map(r => r.color)"
      :existing-categories="rows"
      :saving="saving"
      :save-error="saveError"
      :on-save="handleSave"
      :on-cancel="() => { modal = null; saveError = null; }"
    />
  </div>
</template>
