<script setup lang="ts">
import { locale, tr } from '../../i18n'
import { categoryNames, categoryOptions, sectionOfType } from './householdCategories'
import ActionLink from '../ui/ActionLink.vue'
import { ref, computed, inject } from 'vue'
import { ArrowRight, Pencil, Plus, Search, Trash2 } from '@lucide/vue'
import { inventoryKey } from '../../composables/useInventory'
import { createCategory, updateCategory, ApiError } from '../../api/client'
import type { Asset, Category, CreateCategoryPayload, UpdateCategoryPayload } from '../../types/index'
import CategoryModal from './CategoryModal.vue'
import Glyph from '../../design/Glyph.vue'
import Button from 'primevue/button'
import Message from 'primevue/message'
import Skeleton from 'primevue/skeleton'
import DeleteReference from './DeleteReference.vue'
import Select from 'primevue/select'
import { useMonthLink } from '../../composables/chosenMonth'
import { useMonthPlan } from '../../composables/useBudgetMonth'
import { useDataRefresh } from '../../composables/useDataRefresh'
import { formatMonth } from '../../utils/format'
import { isActiveItem } from '../../utils/household'

type ModalState = { mode: 'create' } | { mode: 'edit'; item: Category }

const inventory = inject(inventoryKey)!
const rows = inventory.categories
const { month } = inventory
const monthLink = useMonthLink()
const { plan } = useMonthPlan(month)
const query = ref('')
const views = { asset: 'assets', liability: 'debts', 'cash-inflow': 'income' }
const byCategory = computed(() => {
  const groups = new Map<string, Pick<Asset, 'id' | 'name' | 'category_id' | 'archived' | 'closed_at'>[]>()
  for (const item of [...inventory.items.value, ...plan.value?.costs ?? []]) {
    const group = groups.get(item.category_id) ?? []
    group.push(item)
    groups.set(item.category_id, group)
  }
  return groups
})
function itemRows(id: string) {
  const items = byCategory.value.get(id) ?? []
  const active = items.filter(item => isActiveItem(item, month.value))
  return [{ closed: false, items: active }, { closed: true, items: items.filter(item => !active.includes(item)) }].filter(({ items }) => items.length)
}
const { loading, error } = inventory
function groupLink(row: Category) {
  return row.type === 'expense'
    ? { path: '/budget', query: { month: month.value, focus: row.id } }
    : { path: '/admin', query: { view: views[row.type], category: row.id } }
}
function addLink(row: Category) {
  return row.type === 'expense'
    ? monthLink({ path: '/budget', query: { add: 'cost', category: row.id } })
    : { path: '/admin', query: { view: views[row.type], category: row.id, add: '1' } }
}
function itemLink(row: Category, id: string) {
  return row.type === 'expense'
    ? { path: '/budget', query: { month: month.value, item: 'cost:' + id } }
    : { path: '/data-points', query: { asset: id } }
}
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
      await createCategory(payload)
    } else if (modal.value?.mode === 'edit') {
      await updateCategory((modal.value as { mode: 'edit'; item: Category }).item.id, payload)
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
    <div v-if="rows.length" class="house-tools">
      <label class="house-search"><Search /><input v-model="query" type="search" @keydown.esc="query = ''; ($event.target as HTMLElement).blur()" :placeholder="$t('search')" :aria-label="$t('findACategoryOrItem')" /></label>
      <Select
        v-model="typeFilter"
        :aria-label="$t('filterByType')"
        :options="TYPE_FILTER_OPTIONS"
        option-label="label"
        option-value="value"
        :placeholder="$t('allTypes')"
        show-clear
      />
    </div>

    <div v-if="error" class="mb-4">
      <Message severity="error" class="w-full">{{ $t('couldNotLoadData') }} {{ error }}</Message>
      <div class="mt-2">
        <Button :label="$t('retry')" text size="small" @click="inventory.refresh()" />
      </div>
    </div>

    <Skeleton v-if="loading" height="8rem" border-radius="8px" />

    <div v-else-if="!error && !rows.length" class="wt-card inventory-empty">
      <Glyph type="category" name="" />
      <h2>{{ $t('firstCategory') }}</h2>
      <Button :label="$t('addCategoryLabel')" icon="pi pi-plus" @click="openCreate" />
    </div>

    <div v-else-if="!error" class="house-members house-categories">
      <article v-for="row in filteredRows" :key="row.id" class="wt-card member-card" :style="{ '--tint': row.color }">
        <header>
          <Glyph :name="row.name" :type="sectionOfType(row.type)" :icon="row.icon" :color="row.color" />
          <div>
            <h2>{{ row.name }}</h2>
            <p>{{ categoryNames[row.type] }}<template v-if="row.type === 'asset' || row.type === 'liability'"> · {{ (row.projected_yearly_growth * 100).toLocaleString(locale, { maximumFractionDigits: 2 }) }}{{ $t('annualProjection') }}</template></p>
          </div>
          <button type="button" :title="$t('editCategory')" :aria-label="$t('editCategory') + ' ' + row.name" @click="saveError = null; modal = { mode: 'edit', item: row }"><Pencil /></button>
          <button type="button" :title="$t('deleteCategory')" :aria-label="$t('deleteCategory') + ' ' + row.name" class="remove" @click="removing = row"><Trash2 /></button>
        </header>
        <div class="member-rows">
          <div v-for="{ closed, items } in itemRows(row.id)" :key="String(closed)" class="member-list" :class="{ 'is-closed': closed }" :role="closed ? 'group' : undefined" :aria-label="closed ? $t('closed') : undefined">
            <ActionLink v-for="item in items.slice(0,4)" :key="item.id" :to="itemLink(row, item.id)">
              <i aria-hidden="true"></i>{{ item.name }}
            </ActionLink>
            <span v-if="items.length > 4">+{{ items.length - 4 }}</span>
          </div>
          <p v-if="!byCategory.has(row.id)">{{ row.type === 'expense' ? $t('noCostsInMonth', { month: formatMonth(month) }) : $t('noItemsYet') }}</p>
        </div>
        <footer>
          <ActionLink :to="addLink(row)" :aria-label="$t('addItemTo') + ' ' + row.name"><Plus />{{ $t('addItem') }}</ActionLink>
          <RouterLink v-if="byCategory.has(row.id)" :to="groupLink(row)">{{ $t('viewItems') }}{{ byCategory.get(row.id)?.length }}) <ArrowRight /></RouterLink>
        </footer>
      </article>
      <p v-if="!filteredRows.length">{{ $t('noMatchingCategories') }} <button class="copy-amount" type="button" @click="query = ''; typeFilter = null">{{ $t('clearFilters') }}</button></p>
    </div>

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
