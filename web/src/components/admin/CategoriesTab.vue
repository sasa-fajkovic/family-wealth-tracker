<script setup lang="ts">
import { ref, computed, inject } from 'vue'
import { Pencil, Plus, Search, Trash2 } from '@lucide/vue'
import { inventoryKey } from '../../design/inventory'
import { createCategory, updateCategory, ApiError } from '../../api/client'
import type { Asset, Category, CreateCategoryPayload, UpdateCategoryPayload } from '../../types/index'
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
const items = inventory.items
const query = ref('')
const views = { asset: 'assets', liability: 'debts', 'cash-inflow': 'income' }
const kinds = { asset: 'Asset', liability: 'Debt', 'cash-inflow': 'Income' }
const byCategory = computed(() => {
  const groups = new Map<string, Asset[]>()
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
    saveError.value = e instanceof ApiError ? e.message : 'Unexpected error'
  } finally {
    saving.value = false
  }
}

const TYPE_FILTER_OPTIONS = [
  { label: 'All Types', value: '' },
  { label: 'Asset', value: 'asset' },
  { label: 'Income', value: 'cash-inflow' },
  { label: 'Liability', value: 'liability' },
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
      <label class="house-search"><Search /><input v-model="query" type="search" placeholder="Search" aria-label="Find a category or item" /></label>
      <Select
        v-model="typeFilter"
        aria-label="Filter by type"
        :options="TYPE_FILTER_OPTIONS"
        option-label="label"
        option-value="value"
        placeholder="All types"
        show-clear
        class="w-40"
      />
    </div>

    <div v-if="error" class="mb-4">
      <Message severity="error" class="w-full">Could not load data: {{ error }}</Message>
      <div class="mt-2">
        <Button label="Retry" text size="small" @click="inventory.refresh()" />
      </div>
    </div>

    <Skeleton v-if="loading" height="8rem" border-radius="8px" />

    <EmptyState v-else-if="!error && rows.length === 0" icon="pi pi-tags" title="No categories yet">
      Click <strong>+ Add Category</strong> to get started.
    </EmptyState>

    <div v-else-if="!error" class="house-members house-categories">
      <article v-for="row in filteredRows" :key="row.id" class="wt-card member-card" :style="{ '--tint': row.color }">
        <header>
          <Glyph :name="row.name" :type="row.type === 'cash-inflow' ? 'income' : row.type" :icon="row.icon" :color="row.color" />
          <div>
            <h2>{{ row.name }}</h2>
            <p>{{ kinds[row.type] }}<template v-if="row.type !== 'cash-inflow'"> · {{ +(row.projected_yearly_growth * 100).toFixed(2) }}% annual projection</template></p>
          </div>
          <button type="button" title="Edit category" :aria-label="'Edit category ' + row.name" @click="saveError = null; modal = { mode: 'edit', item: row }"><Pencil /></button>
          <button type="button" title="Delete category" :aria-label="'Delete category ' + row.name" class="remove" @click="removing = row"><Trash2 /></button>
        </header>
        <div class="member-list">
          <template v-for="item in byCategory.get(row.id)?.slice(0,4)" :key="item.id">
            <RouterLink :to="{path:'/data-points',query:{asset:item.id}}" :title="'History for ' + item.name">
              <i aria-hidden="true"></i>{{ item.name }}
            </RouterLink>
          </template>
          <span v-if="(byCategory.get(row.id)?.length ?? 0) > 4">+{{ byCategory.get(row.id)!.length - 4 }}</span>
          <p v-if="!byCategory.has(row.id)">No items yet</p>
        </div>
        <footer>
          <RouterLink :to="{path:'/admin',query:{ view:views[row.type], category:row.id, add:'1' }}" :aria-label="'Add item to ' + row.name"><Plus />Add item</RouterLink>
          <RouterLink v-if="byCategory.has(row.id)" :to="{path:'/admin',query:{ view:views[row.type], category:row.id }}">View items ({{ byCategory.get(row.id)?.length }})</RouterLink>
        </footer>
      </article>
      <p v-if="!filteredRows.length">No matching categories. <button class="copy-amount" type="button" @click="query = ''; typeFilter = null">Clear filters</button></p>
    </div>


    <DeleteReference v-if="removing" :target="removing" @close="removing = undefined" />

    <CategoryModal
      v-if="modal"
      :mode="modal.mode"
      :item="modal.mode === 'edit' ? modal.item : undefined"
      :preferred-kind="typeFilter"
      :existing-colors="rows.map(r => r.color)"
      :existing-ids="rows.map(r => r.id)"
      :saving="saving"
      :save-error="saveError"
      :on-save="handleSave"
      :on-cancel="() => { modal = null; saveError = null; }"
    />
  </div>
</template>
